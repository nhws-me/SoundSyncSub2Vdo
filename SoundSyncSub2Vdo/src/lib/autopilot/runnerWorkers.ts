import { fileStem } from "../ambient/types";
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
import type {
  AutopilotItem,
  AutopilotItemStatus,
  AutopilotState,
} from "./types";
import {
  buildAutopilotCoverExportRequest,
  buildAutopilotExpectedOutputPaths,
  buildAutopilotRenderRequest,
  resolveAutopilotDescription,
  resolveAutopilotInVideoTitle,
  updateAutopilotItemInState,
  type AutopilotRunnerCallbacks,
  type AutopilotRunnerDeps,
  type AutopilotVideoStoreState,
} from "./runnerHelpers";

export interface ReadyUploadEntry {
  relPath: string;
  outputAbsPath: string;
  cachedSrtContent?: string;
}

export interface AutopilotWorkerContext {
  deps: AutopilotRunnerDeps;
  folderPath: string;
  outputDir?: string;
  pythonPath: string;
  videoState: AutopilotVideoStoreState;
  callbacks?: AutopilotRunnerCallbacks;
  maxBuffer: number;
  queueRelPaths: string[];
  readyToUpload: ReadyUploadEntry[];
  getState: () => AutopilotState;
  emitState: (next: AutopilotState) => void;
  persistState: (snapshot: AutopilotState) => Promise<void>;
  findItem: (relPath: string) => AutopilotItem | undefined;
  isImmediateAbort: () => boolean;
  isGracefulStop: () => boolean;
  isQuotaStopped: () => boolean;
  setQuotaStopped: (msg: string) => void;
  isRenderDone: () => boolean;
  setRenderDone: (done: boolean) => void;
  getActiveRenderRelPath: () => string | null;
  setActiveRenderRelPath: (relPath: string | null) => void;
  setActiveUploadRelPath: (relPath: string | null) => void;
  emitLanes: () => void;
  waitSignal: () => Promise<void>;
  wakeAll: () => void;
  incProcessed: () => void;
  incSucceeded: () => void;
  incFailed: () => void;
  incSkippedRender: () => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Producer lane: renders eligible episodes and pushes ready `.mp4` entries into `readyToUpload`. */
export async function runRenderWorker(ctx: AutopilotWorkerContext): Promise<void> {
  const {
    deps,
    folderPath,
    outputDir,
    pythonPath,
    videoState,
    callbacks,
    maxBuffer,
    queueRelPaths,
    readyToUpload,
  } = ctx;
  let prevPhotoOrder: string[] = [];

  try {
    for (let idx = 0; idx < queueRelPaths.length; idx++) {
      while (
        readyToUpload.length >= maxBuffer &&
        !ctx.isImmediateAbort() &&
        !ctx.isGracefulStop() &&
        !ctx.isQuotaStopped()
      ) {
        await ctx.waitSignal();
      }
      if (ctx.isImmediateAbort() || ctx.isGracefulStop() || ctx.isQuotaStopped()) {
        break;
      }

      const relPath = queueRelPaths[idx];
      let current = ctx.findItem(relPath);
      if (!current) continue;

      ctx.incProcessed();
      callbacks?.onItemStart?.(current, idx, queueRelPaths.length);

      let cachedSrtContent: string | undefined;
      let outputAbsPath = current.outputRelPath
        ? joinRootAndRelPath(folderPath, current.outputRelPath)
        : "";

      const hasExistingMp4 =
        Boolean(outputAbsPath) &&
        (await deps.fileOps.exists(outputAbsPath).catch(() => false));

      if (hasExistingMp4) {
        ctx.incSkippedRender();
        callbacks?.onLog?.(
          `[Autopilot] Skip render (existing MP4): ${current.outputRelPath}`,
          "info",
        );
        if (current.status !== "rendered" || current.error) {
          const updated = updateAutopilotItemInState(
            ctx.getState(),
            relPath,
            { status: "rendered", error: undefined },
            deps.now().toISOString(),
          );
          ctx.emitState(updated.state);
          current = updated.item;
          await ctx.persistState(ctx.getState());
        }
        callbacks?.onItemStage?.(current, "rendered");
        if (ctx.isImmediateAbort() || ctx.isQuotaStopped() || ctx.isGracefulStop()) {
          break;
        }
        readyToUpload.push({ relPath, outputAbsPath, cachedSrtContent });
        ctx.emitLanes();
        ctx.wakeAll();
        continue;
      }

      const prevStatus: AutopilotItemStatus =
        current.status === "rendering" ? "pending" : current.status;
      const startRender = updateAutopilotItemInState(
        ctx.getState(),
        relPath,
        { status: "rendering", error: undefined },
        deps.now().toISOString(),
      );
      ctx.emitState(startRender.state);
      current = startRender.item;
      await ctx.persistState(ctx.getState());
      callbacks?.onItemStage?.(current, "rendering");

      ctx.setActiveRenderRelPath(relPath);
      ctx.emitLanes();

      const missingOutputPathsBeforeRender: string[] = [];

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
            outputDir,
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
        ctx.setActiveRenderRelPath(null);
        ctx.emitLanes();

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
          ctx.getState(),
          relPath,
          { status: "rendered", outputRelPath, error: undefined },
          deps.now().toISOString(),
        );
        ctx.emitState(afterRender.state);
        current = afterRender.item;
        await ctx.persistState(ctx.getState());
        callbacks?.onItemStage?.(current, "rendered");

        if (
          videoState.videoBatchSaveCovers &&
          !ctx.isImmediateAbort() &&
          !ctx.isQuotaStopped()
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

        if (ctx.isImmediateAbort() || ctx.isQuotaStopped() || ctx.isGracefulStop()) {
          break;
        }
        readyToUpload.push({ relPath, outputAbsPath, cachedSrtContent });
        ctx.emitLanes();
        ctx.wakeAll();
      } catch (err) {
        ctx.setActiveRenderRelPath(null);
        ctx.emitLanes();

        if (ctx.isImmediateAbort() || ctx.isQuotaStopped()) {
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
            ctx.getState(),
            relPath,
            {
              status: prevStatus,
              ...(shouldClearOutputPath ? { outputRelPath: undefined } : {}),
            },
            deps.now().toISOString(),
          );
          ctx.emitState(reverted.state);
          await ctx.persistState(ctx.getState());
          break;
        }

        const msg = errorMessage(err);
        ctx.incFailed();
        const failedUpdate = updateAutopilotItemInState(
          ctx.getState(),
          relPath,
          { status: "failed", error: msg },
          deps.now().toISOString(),
        );
        ctx.emitState(failedUpdate.state);
        current = failedUpdate.item;
        await ctx.persistState(ctx.getState());
        callbacks?.onItemError?.(current, msg);
        callbacks?.onLog?.(
          `[Autopilot] Render failed (${relPath}): ${msg}`,
          "err",
        );
      }
    }
  } finally {
    ctx.setRenderDone(true);
    ctx.setActiveRenderRelPath(null);
    ctx.emitLanes();
    ctx.wakeAll();
  }
}

/** Consumer lane: uploads rendered episodes to YouTube and advances the schedule. */
export async function runUploadWorker(ctx: AutopilotWorkerContext): Promise<void> {
  const { deps, folderPath, pythonPath, videoState, callbacks, readyToUpload } =
    ctx;

  try {
    while (true) {
      while (
        readyToUpload.length === 0 &&
        !ctx.isRenderDone() &&
        !ctx.isImmediateAbort() &&
        !ctx.isGracefulStop() &&
        !ctx.isQuotaStopped()
      ) {
        await ctx.waitSignal();
      }
      if (ctx.isImmediateAbort() || ctx.isGracefulStop() || ctx.isQuotaStopped()) {
        break;
      }
      if (readyToUpload.length === 0) {
        if (ctx.isRenderDone()) break;
        continue;
      }

      const entry = readyToUpload.shift()!;
      ctx.emitLanes();
      ctx.wakeAll();

      let current = ctx.findItem(entry.relPath);
      if (!current) continue;

      const uploadingUpdate = updateAutopilotItemInState(
        ctx.getState(),
        entry.relPath,
        { status: "uploading", error: undefined },
        deps.now().toISOString(),
      );
      ctx.emitState(uploadingUpdate.state);
      current = uploadingUpdate.item;
      await ctx.persistState(ctx.getState());
      callbacks?.onItemStage?.(current, "uploading");

      ctx.setActiveUploadRelPath(entry.relPath);
      ctx.emitLanes();

      try {
        const curState = ctx.getState();
        const baseDesc = await resolveAutopilotDescription(
          folderPath,
          current,
          curState.youtube.descriptionPrefix,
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
          curState.youtube.tags,
        );
        const tags = tpl.tags
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        // YouTube API requires privacyStatus="private" when publishAt is set.
        const effectivePrivacy: YouTubePrivacyStatus = current.publishAt
          ? "private"
          : curState.youtube.privacyStatus;

        const uploadRes = await deps.uploadYouTubeVideo({
          pythonPath,
          videoPath: entry.outputAbsPath,
          title: uploadTitle,
          description: tpl.description,
          tags,
          privacyStatus: effectivePrivacy,
          options: {
            categoryId: curState.youtube.categoryId,
            defaultLanguage: curState.youtube.defaultLanguage,
            madeForKids: curState.youtube.madeForKids,
            autoThumbnail: curState.youtube.autoThumbnail,
            playlistId: curState.youtube.playlistId || undefined,
            publishAt: current.publishAt || undefined,
          },
        });

        ctx.setActiveUploadRelPath(null);
        ctx.emitLanes();

        const doneUpdate = updateAutopilotItemInState(
          ctx.getState(),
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
        ctx.emitState({
          ...doneUpdate.state,
          schedule: nextSchedule,
        });
        current = doneUpdate.item;
        await ctx.persistState(ctx.getState());
        ctx.incSucceeded();
        callbacks?.onItemStage?.(current, "done");
        callbacks?.onLog?.(
          `[Autopilot] Uploaded (${entry.relPath}) -> ${uploadRes.url}`,
          "ok",
        );

        // Optional cleanup (default OFF to keep .mp4 for Spotify Podcast)
        if (ctx.getState().deleteMp4AfterUpload && entry.outputAbsPath) {
          await deps.fileOps.deleteFile(entry.outputAbsPath).catch(() => false);
        }
      } catch (err) {
        ctx.setActiveUploadRelPath(null);
        ctx.emitLanes();

        if (ctx.isImmediateAbort()) {
          const reverted = updateAutopilotItemInState(
            ctx.getState(),
            entry.relPath,
            { status: "rendered" },
            deps.now().toISOString(),
          );
          ctx.emitState(reverted.state);
          await ctx.persistState(ctx.getState());
          break;
        }

        const msg = errorMessage(err);
        if (isYouTubeQuotaError(msg)) {
          ctx.setQuotaStopped(msg);
          const pausedUpdate = updateAutopilotItemInState(
            ctx.getState(),
            entry.relPath,
            { status: "rendered", error: msg },
            deps.now().toISOString(),
          );
          ctx.emitState(pausedUpdate.state);
          current = pausedUpdate.item;
          await ctx.persistState(ctx.getState());
          if (ctx.getActiveRenderRelPath()) {
            void deps.cancelAmbientVideo().catch(() => {});
          }
          ctx.wakeAll();
          callbacks?.onQuotaPaused?.(current, msg);
          callbacks?.onLog?.(
            `[Autopilot] Paused on YouTube quota limit (${entry.relPath}): ${msg}`,
            "err",
          );
          break;
        }

        ctx.incFailed();
        const failedUpdate = updateAutopilotItemInState(
          ctx.getState(),
          entry.relPath,
          { status: "failed", error: msg },
          deps.now().toISOString(),
        );
        ctx.emitState(failedUpdate.state);
        current = failedUpdate.item;
        await ctx.persistState(ctx.getState());
        callbacks?.onItemError?.(current, msg);
        callbacks?.onLog?.(
          `[Autopilot] Upload failed (${entry.relPath}): ${msg}`,
          "err",
        );
      }
    }
  } finally {
    ctx.setActiveUploadRelPath(null);
    ctx.emitLanes();
    ctx.wakeAll();
  }
}

export { normalizePosixRelPath };
