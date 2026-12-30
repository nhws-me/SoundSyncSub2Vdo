import { invoke } from "@tauri-apps/api/core";
import { youtubeCancelUpload, youtubeUploadVideo } from "../youtube/client";
import { normalizePosixRelPath } from "./schedule";
import {
  createHostLock,
  evaluateLockStatus,
  refreshHostLock,
} from "./state";
import {
  defaultAutopilotFileOps,
  getOrCreateLocalHostId,
  saveAutopilotState,
} from "./storage";
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_LOCK_STALE_MS,
  type AutopilotState,
} from "./types";
import {
  DEFAULT_MAX_RENDERED_BUFFER,
  isEligibleAutopilotItem,
  type AutopilotRenderResponse,
  type AutopilotRunOptions,
  type AutopilotRunResult,
  type AutopilotRunnerDeps,
  type AutopilotStopReason,
} from "./runnerHelpers";
import {
  runRenderWorker,
  runUploadWorker,
  type AutopilotWorkerContext,
  type ReadyUploadEntry,
} from "./runnerWorkers";

export {
  buildAutopilotCoverExportRequest,
  buildAutopilotExpectedOutputPaths,
  buildAutopilotRenderRequest,
  DEFAULT_MAX_RENDERED_BUFFER,
  resolveAutopilotDescription,
  resolveAutopilotInVideoTitle,
  type AutopilotActiveLanes,
  type AutopilotCoverExportRequest,
  type AutopilotRenderRequest,
  type AutopilotRenderResponse,
  type AutopilotRunOptions,
  type AutopilotRunResult,
  type AutopilotRunnerCallbacks,
  type AutopilotRunnerDeps,
  type AutopilotStopReason,
  type AutopilotUploadRequest,
  type AutopilotVideoStoreState,
} from "./runnerHelpers";

export const defaultAutopilotRunnerDeps: AutopilotRunnerDeps = {
  fileOps: defaultAutopilotFileOps,
  renderAmbientVideo: (req) =>
    invoke<AutopilotRenderResponse>("render_ambient_video", { ...req }),
  exportAmbientCover: (req) =>
    invoke<string[]>("export_ambient_cover", { ...req }),
  cancelAmbientVideo: () => invoke<void>("cancel_ambient_video"),
  uploadYouTubeVideo: (req) =>
    youtubeUploadVideo(
      req.pythonPath,
      req.videoPath,
      req.title,
      req.description,
      req.tags,
      req.privacyStatus,
      req.options,
    ),
  cancelYouTubeUpload: () => youtubeCancelUpload(),
  saveState: saveAutopilotState,
  now: () => new Date(),
  setIntervalFn: (...args) => globalThis.setInterval(...args),
  clearIntervalFn: (id) => globalThis.clearInterval(id),
};

/**
 * Run the Autopilot queue as a 2-lane producer–consumer pipeline
 * (1 Render worker + 1 YouTube Upload worker running concurrently) with:
 * - bounded rendered buffer (`maxRenderedBuffer`, default 2) for backpressure
 * - serialized `autopilot-state.json` checkpointing & cross-PC heartbeat lock
 * - skip-if-rendered resume & per-episode error isolation
 * - immediate stop of both lanes on YouTube `quotaExceeded`
 * - dual stop modes: graceful `stopAfterCurrentSignal` & immediate `signal`
 * - automatic `schedule.startDate` advancement after each uploaded episode
 */
export async function runAutopilotQueue(
  options: AutopilotRunOptions,
): Promise<AutopilotRunResult> {
  const deps: AutopilotRunnerDeps = {
    ...defaultAutopilotRunnerDeps,
    ...options.deps,
  };
  const {
    folderPath,
    videoState,
    callbacks,
    signal,
    stopAfterCurrentSignal,
    retryFailed = false,
    forceTakeOverLock = false,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
    lockStaleMs = DEFAULT_LOCK_STALE_MS,
  } = options;

  const maxBuffer = Math.max(
    1,
    Math.floor(options.maxRenderedBuffer ?? DEFAULT_MAX_RENDERED_BUFFER),
  );
  const pythonPath =
    options.pythonPath ?? videoState.settings?.alignment?.pythonPath ?? "";
  const hostId = options.hostId?.trim() || getOrCreateLocalHostId();
  const sessionId =
    options.sessionId?.trim() ||
    `run-${deps.now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;

  let state: AutopilotState = {
    ...options.initialState,
    schedule: {
      ...options.initialState.schedule,
      times: [...options.initialState.schedule.times],
    },
    items: options.initialState.items.map((it) => ({ ...it })),
  };

  const lockCheck = evaluateLockStatus(
    state.lock,
    hostId,
    sessionId,
    deps.now().getTime(),
    lockStaleMs,
  );
  if (lockCheck.isLockedByOther && !forceTakeOverLock) {
    return {
      state,
      stopReason: "locked-by-other",
      processed: 0,
      succeeded: 0,
      failed: 0,
      skippedRender: 0,
      lockConflict: lockCheck,
    };
  }

  // Serialize state writes so heartbeat ticks and both lanes never race on disk.
  let persistChain: Promise<void> = Promise.resolve();
  const persistState = (snapshot: AutopilotState): Promise<void> => {
    const run = persistChain.then(async () => {
      await deps.saveState(folderPath, snapshot, deps.fileOps);
    });
    persistChain = run.catch(() => {});
    return run;
  };

  const emitState = (next: AutopilotState) => {
    state = next;
    callbacks?.onStateChange?.(state);
  };

  const acquireIso = deps.now().toISOString();
  emitState({
    ...state,
    updatedAt: acquireIso,
    lock: createHostLock(hostId, sessionId, acquireIso),
  });
  await persistState(state);

  let heartbeatTimer: ReturnType<typeof globalThis.setInterval> | null = null;
  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = deps.setIntervalFn(() => {
      if (!state.lock) return;
      const beatIso = deps.now().toISOString();
      emitState({
        ...state,
        updatedAt: beatIso,
        lock: refreshHostLock(state.lock, beatIso),
      });
      void persistState(state).catch(() => {});
    }, heartbeatIntervalMs);
  }

  const onlySet =
    options.onlyRelPaths && options.onlyRelPaths.length > 0
      ? new Set(options.onlyRelPaths.map(normalizePosixRelPath))
      : null;

  const queueRelPaths = state.items
    .filter((it) => isEligibleAutopilotItem(it, retryFailed, onlySet))
    .map((it) => it.relPath);

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let skippedRender = 0;
  let quotaStopped = false;
  let quotaError: string | undefined;

  const readyToUpload: ReadyUploadEntry[] = [];
  let renderDone = false;
  let activeRenderRelPath: string | null = null;
  let activeUploadRelPath: string | null = null;

  let waiters: Array<() => void> = [];
  const wakeAll = () => {
    const list = waiters;
    waiters = [];
    for (const resolve of list) resolve();
  };
  const waitSignal = () =>
    new Promise<void>((resolve) => {
      waiters.push(resolve);
    });

  const emitLanes = () => {
    callbacks?.onActiveLanesChange?.({
      renderingRelPath: activeRenderRelPath,
      uploadingRelPath: activeUploadRelPath,
      bufferedCount: readyToUpload.length,
    });
  };

  const isImmediateAbort = () => Boolean(signal?.aborted);
  const isGracefulStop = () => Boolean(stopAfterCurrentSignal?.aborted);

  const onImmediateAbort = () => {
    if (activeRenderRelPath) {
      void deps.cancelAmbientVideo().catch(() => {});
    }
    if (activeUploadRelPath) {
      void deps.cancelYouTubeUpload().catch(() => {});
    }
    wakeAll();
  };
  const onGracefulStop = () => {
    wakeAll();
  };

  signal?.addEventListener("abort", onImmediateAbort);
  stopAfterCurrentSignal?.addEventListener("abort", onGracefulStop);

  const findItem = (relPath: string) =>
    state.items.find(
      (it) => normalizePosixRelPath(it.relPath) === normalizePosixRelPath(relPath),
    );

  const workerCtx: AutopilotWorkerContext = {
    deps,
    folderPath,
    outputDir: options.outputDir,
    pythonPath,
    videoState,
    callbacks,
    maxBuffer,
    queueRelPaths,
    readyToUpload,
    getState: () => state,
    emitState,
    persistState,
    findItem,
    isImmediateAbort,
    isGracefulStop,
    isQuotaStopped: () => quotaStopped,
    setQuotaStopped: (msg) => {
      quotaStopped = true;
      quotaError = msg;
    },
    isRenderDone: () => renderDone,
    setRenderDone: (done) => {
      renderDone = done;
    },
    getActiveRenderRelPath: () => activeRenderRelPath,
    setActiveRenderRelPath: (relPath) => {
      activeRenderRelPath = relPath;
    },
    setActiveUploadRelPath: (relPath) => {
      activeUploadRelPath = relPath;
    },
    emitLanes,
    waitSignal,
    wakeAll,
    incProcessed: () => {
      processed++;
    },
    incSucceeded: () => {
      succeeded++;
    },
    incFailed: () => {
      failed++;
    },
    incSkippedRender: () => {
      skippedRender++;
    },
  };

  try {
    await Promise.all([runRenderWorker(workerCtx), runUploadWorker(workerCtx)]);
  } finally {
    signal?.removeEventListener("abort", onImmediateAbort);
    stopAfterCurrentSignal?.removeEventListener("abort", onGracefulStop);
    if (heartbeatTimer !== null) {
      deps.clearIntervalFn(heartbeatTimer);
    }
    const releaseIso = deps.now().toISOString();
    emitState({
      ...state,
      updatedAt: releaseIso,
      lock: null,
    });
    await persistState(state).catch(() => {});
  }

  const stopReason: AutopilotStopReason = quotaStopped
    ? "quota-exceeded"
    : isImmediateAbort()
      ? "aborted"
      : isGracefulStop()
        ? "stopped-gracefully"
        : "completed";

  return {
    state,
    stopReason,
    processed,
    succeeded,
    failed,
    skippedRender,
    quotaError,
  };
}
