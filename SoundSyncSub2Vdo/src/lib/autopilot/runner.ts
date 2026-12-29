import { invoke } from "@tauri-apps/api/core";
import { fileStem } from "../ambient/types";
import { youtubeUploadVideo } from "../youtube/client";
import type { YouTubePrivacyStatus } from "../youtube/prefs";
import {
  buildYouTubeTemplate,
  resolveYouTubeUploadTitle,
} from "../youtube/templates";
import {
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
  buildAutopilotRenderRequest,
  isEligibleAutopilotItem,
  resolveAutopilotDescription,
  updateAutopilotItemInState,
  type AutopilotRenderResponse,
  type AutopilotRunOptions,
  type AutopilotRunResult,
  type AutopilotRunnerDeps,
  type AutopilotStopReason,
} from "./runnerHelpers";

export {
  buildAutopilotRenderRequest,
  resolveAutopilotDescription,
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
  saveState: saveAutopilotState,
  now: () => new Date(),
  setIntervalFn: (...args) => globalThis.setInterval(...args),
  clearIntervalFn: (id) => globalThis.clearInterval(id),
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Run the Autopilot queue sequentially (Render → Scheduled YouTube Upload)
 * with per-step JSON checkpointing, cross-PC lock/heartbeat management,
 * skip-if-rendered resume, automatic pause on YouTube `quotaExceeded`,
 * per-episode error isolation, and optional post-upload `.mp4` cleanup.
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
    retryFailed = false,
    forceTakeOverLock = false,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
    lockStaleMs = DEFAULT_LOCK_STALE_MS,
  } = options;

  const pythonPath =
    options.pythonPath ?? videoState.settings?.alignment?.pythonPath ?? "";
  const hostId = options.hostId?.trim() || getOrCreateLocalHostId();
  const sessionId =
    options.sessionId?.trim() ||
    `run-${deps.now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;

  let state: AutopilotState = {
    ...options.initialState,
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

  // Serialize state writes so heartbeat ticks never race with step checkpoints.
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

  let stopReason: AutopilotStopReason = "completed";
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let skippedRender = 0;
  let quotaError: string | undefined;
  let prevPhotoOrder: string[] = [];

  try {
    for (let idx = 0; idx < queueRelPaths.length; idx++) {
      if (signal?.aborted) {
        stopReason = "aborted";
        break;
      }

      const relPath = queueRelPaths[idx];
      let current = state.items.find(
        (it) => normalizePosixRelPath(it.relPath) === normalizePosixRelPath(relPath),
      );
      if (!current) continue;

      processed++;
      callbacks?.onItemStart?.(current, idx, queueRelPaths.length);

      let cachedSrtContent: string | undefined;
      let outputAbsPath = current.outputRelPath
        ? joinRootAndRelPath(folderPath, current.outputRelPath)
        : "";

      // Step 1: Render (skip if already rendered .mp4 exists on disk)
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
      } else {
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
          const renderRes = await deps.renderAmbientVideo(renderReq);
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
        } catch (err) {
          if (signal?.aborted) {
            const reverted = updateAutopilotItemInState(
              state,
              relPath,
              { status: prevStatus },
              deps.now().toISOString(),
            );
            emitState(reverted.state);
            await persistState(state);
            stopReason = "aborted";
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
          callbacks?.onLog?.(`[Autopilot] Render failed (${relPath}): ${msg}`, "err");
          continue;
        }
      }

      if (signal?.aborted) {
        stopReason = "aborted";
        break;
      }

      // Step 2: Build YouTube metadata & upload with publishAt
      const uploadingUpdate = updateAutopilotItemInState(
        state,
        relPath,
        { status: "uploading", error: undefined },
        deps.now().toISOString(),
      );
      emitState(uploadingUpdate.state);
      current = uploadingUpdate.item;
      await persistState(state);
      callbacks?.onItemStage?.(current, "uploading");

      try {
        const baseDesc = await resolveAutopilotDescription(
          folderPath,
          current,
          state.youtube.descriptionPrefix,
          deps.fileOps,
          cachedSrtContent,
        );
        const audioAbsPath = joinRootAndRelPath(folderPath, current.relPath);
        const uploadTitle =
          current.title.trim() ||
          resolveYouTubeUploadTitle({
            filePath: outputAbsPath,
            origStem: fileStem(audioAbsPath),
            isBatchFile: true,
          });
        const tpl = buildYouTubeTemplate(
          outputAbsPath,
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
          videoPath: outputAbsPath,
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

        const doneUpdate = updateAutopilotItemInState(
          state,
          relPath,
          {
            status: "done",
            videoId: uploadRes.videoId,
            youtubeUrl: uploadRes.url,
            error: undefined,
          },
          deps.now().toISOString(),
        );
        emitState(doneUpdate.state);
        current = doneUpdate.item;
        await persistState(state);
        succeeded++;
        callbacks?.onItemStage?.(current, "done");
        callbacks?.onLog?.(
          `[Autopilot] Uploaded (${relPath}) -> ${uploadRes.url}`,
          "ok",
        );

        // Optional cleanup (default OFF to keep .mp4 for Spotify Podcast)
        if (state.deleteMp4AfterUpload && outputAbsPath) {
          await deps.fileOps.deleteFile(outputAbsPath).catch(() => false);
        }
      } catch (err) {
        if (signal?.aborted) {
          const reverted = updateAutopilotItemInState(
            state,
            relPath,
            { status: "rendered" },
            deps.now().toISOString(),
          );
          emitState(reverted.state);
          await persistState(state);
          stopReason = "aborted";
          break;
        }

        const msg = errorMessage(err);
        if (isYouTubeQuotaError(msg)) {
          const pausedUpdate = updateAutopilotItemInState(
            state,
            relPath,
            { status: "rendered", error: msg },
            deps.now().toISOString(),
          );
          emitState(pausedUpdate.state);
          current = pausedUpdate.item;
          await persistState(state);
          stopReason = "quota-exceeded";
          quotaError = msg;
          callbacks?.onQuotaPaused?.(current, msg);
          callbacks?.onLog?.(
            `[Autopilot] Paused on YouTube quota limit (${relPath}): ${msg}`,
            "err",
          );
          break;
        }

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
        callbacks?.onLog?.(`[Autopilot] Upload failed (${relPath}): ${msg}`, "err");
      }
    }
  } finally {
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
