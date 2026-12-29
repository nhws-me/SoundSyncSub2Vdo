import { invoke } from "@tauri-apps/api/core";
import { fileStem } from "../ambient/types";
import { youtubeCancelUpload, youtubeUploadVideo } from "../youtube/client";
import type { YouTubePrivacyStatus } from "../youtube/prefs";
import {
  buildYouTubeTemplate,
  resolveYouTubeUploadTitle,
} from "../youtube/templates";
import {
  advanceScheduleStartDate,
  isYouTubeQuotaError,
  joinRootAndRelPath,
  normalizePosixRelPath,
  toRelativePosixPath,
} from "./schedule";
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
  type AutopilotItemStatus,
  type AutopilotState,
} from "./types";
import {
  buildAutopilotCoverExportRequest,
  buildAutopilotExpectedOutputPaths,
  buildAutopilotRenderRequest,
  DEFAULT_MAX_RENDERED_BUFFER,
  isEligibleAutopilotItem,
  resolveAutopilotDescription,
  resolveAutopilotInVideoTitle,
  updateAutopilotItemInState,
  type AutopilotRenderResponse,
  type AutopilotRunOptions,
  type AutopilotRunResult,
  type AutopilotRunnerDeps,
  type AutopilotStopReason,
} from "./runnerHelpers";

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

interface ReadyUploadEntry {
  relPath: string;
  outputAbsPath: string;
  cachedSrtContent?: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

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
  let prevPhotoOrder: string[] = [];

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

  const renderWorker = async () => {
    try {
      for (let idx = 0; idx < queueRelPaths.length; idx++) {
        while (
          readyToUpload.length >= maxBuffer &&
          !isImmediateAbort() &&
          !isGracefulStop() &&
          !quotaStopped
        ) {
          await waitSignal();
        }
        if (isImmediateAbort() || isGracefulStop() || quotaStopped) break;

        const relPath = queueRelPaths[idx];
        let current = findItem(relPath);
        if (!current) continue;

        processed++;
        callbacks?.onItemStart?.(current, idx, queueRelPaths.length);

        let cachedSrtContent: string | undefined;
        let outputAbsPath = current.outputRelPath
          ? joinRootAndRelPath(folderPath, current.outputRelPath)
          : "";

        const hasExistingMp4 =
          Boolean(outputAbsPath) &&
          (await deps.fileOps.exists(outputAbsPath).catch(() => false));

        if (hasExistingMp4) {
          skippedRender++;
          callbacks?.onLog?.(
            `[Autopilot] Skip render (existing MP4): ${current.outputRelPath}`,
            "info",
          );
          if (current.status !== "rendered" || current.error) {
            const updated = updateAutopilotItemInState(
              state,
              relPath,
              { status: "rendered", error: undefined },
              deps.now().toISOString(),
            );
            emitState(updated.state);
            current = updated.item;
            await persistState(state);
          }
          callbacks?.onItemStage?.(current, "rendered");
          if (isImmediateAbort() || quotaStopped || isGracefulStop()) break;
          readyToUpload.push({ relPath, outputAbsPath, cachedSrtContent });
          emitLanes();
          wakeAll();
          continue;
        }

        const prevStatus: AutopilotItemStatus =
          current.status === "rendering" ? "pending" : current.status;
        const startRender = updateAutopilotItemInState(
          state,
          relPath,
          { status: "rendering", error: undefined },
          deps.now().toISOString(),
        );
        emitState(startRender.state);
        current = startRender.item;
        await persistState(state);
        callbacks?.onItemStage?.(current, "rendering");

        activeRenderRelPath = relPath;
        emitLanes();

        let missingOutputPathsBeforeRender: string[] = [];

        try {
          const srtAbs = joinRootAndRelPath(folderPath, current.srtRelPath);
          cachedSrtContent = await deps.fileOps.readText(srtAbs);
          const renderReq = buildAutopilotRenderRequest(
            videoState,
            current,
            folderPath,
            cachedSrtContent,
            {
              pythonPath,
              outputDir: options.outputDir,
              prevPhotoOrder,
            },
          );
          const candidateOutputPaths = buildAutopilotExpectedOutputPaths(renderReq);
          if (outputAbsPath && !candidateOutputPaths.includes(outputAbsPath)) {
            candidateOutputPaths.push(outputAbsPath);
          }
          for (const candidate of candidateOutputPaths) {
            const existedBefore = await deps.fileOps
              .exists(candidate)
              .catch(() => false);
            if (!existedBefore) {
              missingOutputPathsBeforeRender.push(candidate);
            }
          }
          const renderRes = await deps.renderAmbientVideo(renderReq);
          activeRenderRelPath = null;
          emitLanes();

          if (renderRes.lastPhotoOrder && renderRes.lastPhotoOrder.length > 0) {
            prevPhotoOrder = renderRes.lastPhotoOrder;
          }
          const primaryFile = renderRes.files[0];
          if (!primaryFile) {
            throw new Error("Render finished without producing an MP4 file");
          }
          outputAbsPath = primaryFile;
          const outputRelPath = toRelativePosixPath(folderPath, primaryFile);
          const afterRender = updateAutopilotItemInState(
            state,
            relPath,
            { status: "rendered", outputRelPath, error: undefined },
            deps.now().toISOString(),
          );
          emitState(afterRender.state);
          current = afterRender.item;
          await persistState(state);
          callbacks?.onItemStage?.(current, "rendered");

          if (
            videoState.videoBatchSaveCovers &&
            !isImmediateAbort() &&
            !quotaStopped
          ) {
            try {
              const coverReq = buildAutopilotCoverExportRequest(renderReq);
              const coverFiles = await deps.exportAmbientCover(coverReq);
              if (coverFiles.length > 0) {
                callbacks?.onLog?.(
                  `[Autopilot] Saved ${coverFiles.length} cover image(s) (${relPath})`,
                  "ok",
                );
              }
            } catch (coverErr) {
              const coverMsg = errorMessage(coverErr);
              callbacks?.onLog?.(
                `[Autopilot] Cover export warning (${relPath}): ${coverMsg}`,
                "err",
              );
            }
          }

          if (isImmediateAbort() || quotaStopped || isGracefulStop()) break;
          readyToUpload.push({ relPath, outputAbsPath, cachedSrtContent });
          emitLanes();
          wakeAll();
        } catch (err) {
          activeRenderRelPath = null;
          emitLanes();

          if (isImmediateAbort() || quotaStopped) {
            for (const candidate of missingOutputPathsBeforeRender) {
              const existsNow = await deps.fileOps
                .exists(candidate)
                .catch(() => false);
              if (existsNow) {
                await deps.fileOps.deleteFile(candidate).catch(() => false);
              }
            }
            const shouldClearOutputPath =
              prevStatus !== "rendered" && prevStatus !== "done";
            const reverted = updateAutopilotItemInState(
              state,
              relPath,
              {
                status: prevStatus,
                ...(shouldClearOutputPath ? { outputRelPath: undefined } : {}),
              },
              deps.now().toISOString(),
            );
            emitState(reverted.state);
            await persistState(state);
            break;
          }

          const msg = errorMessage(err);
          failed++;
          const failedUpdate = updateAutopilotItemInState(
            state,
            relPath,
            { status: "failed", error: msg },
            deps.now().toISOString(),
          );
          emitState(failedUpdate.state);
          current = failedUpdate.item;
          await persistState(state);
          callbacks?.onItemError?.(current, msg);
          callbacks?.onLog?.(
            `[Autopilot] Render failed (${relPath}): ${msg}`,
            "err",
          );
        }
      }
    } finally {
      renderDone = true;
      activeRenderRelPath = null;
      emitLanes();
      wakeAll();
    }
  };

  const uploadWorker = async () => {
    try {
      while (true) {
        while (
          readyToUpload.length === 0 &&
          !renderDone &&
          !isImmediateAbort() &&
          !isGracefulStop() &&
          !quotaStopped
        ) {
          await waitSignal();
        }
        if (isImmediateAbort() || isGracefulStop() || quotaStopped) break;
        if (readyToUpload.length === 0) {
          if (renderDone) break;
          continue;
        }

        const entry = readyToUpload.shift()!;
        emitLanes();
        wakeAll();

        let current = findItem(entry.relPath);
        if (!current) continue;

        const uploadingUpdate = updateAutopilotItemInState(
          state,
          entry.relPath,
          { status: "uploading", error: undefined },
          deps.now().toISOString(),
        );
        emitState(uploadingUpdate.state);
        current = uploadingUpdate.item;
        await persistState(state);
        callbacks?.onItemStage?.(current, "uploading");

        activeUploadRelPath = entry.relPath;
        emitLanes();

        try {
          const baseDesc = await resolveAutopilotDescription(
            folderPath,
            current,
            state.youtube.descriptionPrefix,
            deps.fileOps,
            entry.cachedSrtContent,
          );
          const audioAbsPath = joinRootAndRelPath(folderPath, current.relPath);
          const formattedTitle = resolveAutopilotInVideoTitle(
            current.title,
            audioAbsPath,
            videoState.videoTitleMode,
            videoState.videoTitleDelimiter,
          );
          const uploadTitle =
            formattedTitle ||
            resolveYouTubeUploadTitle({
              filePath: entry.outputAbsPath,
              origStem: fileStem(audioAbsPath),
              isBatchFile: true,
            });
          const tpl = buildYouTubeTemplate(
            entry.outputAbsPath,
            uploadTitle,
            baseDesc,
            state.youtube.tags,
          );
          const tags = tpl.tags
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          // YouTube API requires privacyStatus="private" when publishAt is set.
          const effectivePrivacy: YouTubePrivacyStatus = current.publishAt
            ? "private"
            : state.youtube.privacyStatus;

          const uploadRes = await deps.uploadYouTubeVideo({
            pythonPath,
            videoPath: entry.outputAbsPath,
            title: uploadTitle,
            description: tpl.description,
            tags,
            privacyStatus: effectivePrivacy,
            options: {
              categoryId: state.youtube.categoryId,
              defaultLanguage: state.youtube.defaultLanguage,
              madeForKids: state.youtube.madeForKids,
              autoThumbnail: state.youtube.autoThumbnail,
              playlistId: state.youtube.playlistId || undefined,
              publishAt: current.publishAt || undefined,
            },
          });

          activeUploadRelPath = null;
          emitLanes();

          const doneUpdate = updateAutopilotItemInState(
            state,
            entry.relPath,
            {
              status: "done",
              videoId: uploadRes.videoId,
              youtubeUrl: uploadRes.url,
              error: undefined,
            },
            deps.now().toISOString(),
          );
          const nextSchedule = advanceScheduleStartDate(
            doneUpdate.state.schedule,
            current.publishAt,
            doneUpdate.state.items,
          );
          emitState({
            ...doneUpdate.state,
            schedule: nextSchedule,
          });
          current = doneUpdate.item;
          await persistState(state);
          succeeded++;
          callbacks?.onItemStage?.(current, "done");
          callbacks?.onLog?.(
            `[Autopilot] Uploaded (${entry.relPath}) -> ${uploadRes.url}`,
            "ok",
          );

          // Optional cleanup (default OFF to keep .mp4 for Spotify Podcast)
          if (state.deleteMp4AfterUpload && entry.outputAbsPath) {
            await deps.fileOps.deleteFile(entry.outputAbsPath).catch(() => false);
          }
        } catch (err) {
          activeUploadRelPath = null;
          emitLanes();

          if (isImmediateAbort()) {
            const reverted = updateAutopilotItemInState(
              state,
              entry.relPath,
              { status: "rendered" },
              deps.now().toISOString(),
            );
            emitState(reverted.state);
            await persistState(state);
            break;
          }

          const msg = errorMessage(err);
          if (isYouTubeQuotaError(msg)) {
            quotaStopped = true;
            quotaError = msg;
            const pausedUpdate = updateAutopilotItemInState(
              state,
              entry.relPath,
              { status: "rendered", error: msg },
              deps.now().toISOString(),
            );
            emitState(pausedUpdate.state);
            current = pausedUpdate.item;
            await persistState(state);
            if (activeRenderRelPath) {
              void deps.cancelAmbientVideo().catch(() => {});
            }
            wakeAll();
            callbacks?.onQuotaPaused?.(current, msg);
            callbacks?.onLog?.(
              `[Autopilot] Paused on YouTube quota limit (${entry.relPath}): ${msg}`,
              "err",
            );
            break;
          }

          failed++;
          const failedUpdate = updateAutopilotItemInState(
            state,
            entry.relPath,
            { status: "failed", error: msg },
            deps.now().toISOString(),
          );
          emitState(failedUpdate.state);
          current = failedUpdate.item;
          await persistState(state);
          callbacks?.onItemError?.(current, msg);
          callbacks?.onLog?.(
            `[Autopilot] Upload failed (${entry.relPath}): ${msg}`,
            "err",
          );
        }
      }
    } finally {
      activeUploadRelPath = null;
      emitLanes();
      wakeAll();
    }
  };

  try {
    await Promise.all([renderWorker(), uploadWorker()]);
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
