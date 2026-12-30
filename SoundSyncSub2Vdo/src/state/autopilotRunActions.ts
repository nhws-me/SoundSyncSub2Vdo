import { listen } from "@tauri-apps/api/event";
import { parseAmbientProgressLine } from "../lib/align/progress";
import { scanVideoFolder } from "../lib/ambient/batch";
import { humanizeAmbientLog } from "../lib/ambient/log";
import {
  runAutopilotQueue,
  type AutopilotActiveLanes,
} from "../lib/autopilot/runner";
import {
  formatThaiDateTime,
  scannedMediaToAutopilotItems,
} from "../lib/autopilot/scan";
import { assignPublishSchedule } from "../lib/autopilot/schedule";
import {
  evaluateLockStatus,
  mergeScannedItems,
  recoverStaleAutopilotState,
} from "../lib/autopilot/state";
import {
  defaultAutopilotFileOps,
  loadAutopilotState,
  saveAutopilotState,
  saveLastAutopilotFolder,
} from "../lib/autopilot/storage";
import type { AutopilotState } from "../lib/autopilot/types";
import { translate, type TKey } from "../lib/i18n";
import {
  youtubeAuthStatus,
  youtubeListPlaylists,
  type YouTubeUploadProgress,
} from "../lib/youtube/client";
import { useAppStore } from "./store";
import { toast } from "./toasts";
import type {
  AutopilotStoreGet,
  AutopilotStoreSet,
  AutopilotStoreState,
} from "./autopilotStore";

const EMPTY_LANES: AutopilotActiveLanes = {
  renderingRelPath: null,
  uploadingRelPath: null,
  bufferedCount: 0,
};

let immediateAbortController: AbortController | null = null;
let gracefulAbortController: AbortController | null = null;

function tr(key: TKey, vars?: Record<string, string | number>): string {
  return translate(useAppStore.getState().settings.uiLanguage, key, vars);
}

export function createAutopilotRunActions(
  set: AutopilotStoreSet,
  get: AutopilotStoreGet,
  localHostId: string,
  makeInitialAutopilotState: () => AutopilotState,
) {
  return {
    loadYouTubeMeta: async () => {
      const pythonPath = useAppStore.getState().settings.alignment.pythonPath;
      try {
        const status = await youtubeAuthStatus();
        if (status.connected) {
          set({ ytChannel: status.channelTitle || "YouTube" });
          try {
            const pls = await youtubeListPlaylists(pythonPath);
            set({ ytPlaylists: pls });
          } catch {
            // playlists optional
          }
        } else {
          set({ ytChannel: "", ytPlaylists: [] });
        }
      } catch {
        set({ ytChannel: "", ytPlaylists: [] });
      }
    },

    scanFolderAndMerge: async (
      dir: string,
      recursive: boolean,
      options?: { loadExisting?: boolean },
    ) => {
      if (!dir.trim()) return;
      set({ scanning: true });
      try {
        const appState = useAppStore.getState();
        let baseState = get().state;
        let hasSaved = get().hasSavedFile;

        if (options?.loadExisting) {
          const loaded = await loadAutopilotState(dir);
          if (loaded) {
            hasSaved = true;
            recursive = loaded.recursive;
            // Auto-recover orphaned rendering/uploading states when no runner is active
            const lockCheck = evaluateLockStatus(loaded.lock, localHostId);
            if (!get().running && !lockCheck.isLockedByOther) {
              const recovered = await recoverStaleAutopilotState(
                loaded,
                dir,
                defaultAutopilotFileOps.exists,
              );
              baseState = recovered.state;
              if (recovered.recoveredCount > 0) {
                void saveAutopilotState(dir, recovered.state).catch(() => {});
                toast.info(
                  tr("autopilot.recoveredStaleToast", {
                    count: recovered.recoveredCount,
                    rendered: recovered.recoveredToRendered,
                    pending: recovered.recoveredToPending,
                  }),
                );
              }
            } else {
              baseState = loaded;
            }
          } else {
            baseState = makeInitialAutopilotState();
            baseState.recursive = recursive;
            hasSaved = false;
          }
        }

        const scan = await scanVideoFolder(dir, recursive);
        const scannedItems = scannedMediaToAutopilotItems(scan.media, {
          folderPath: dir,
          titleMode: appState.videoTitleMode,
          titleDelimiter: appState.videoTitleDelimiter,
        });
        const merged = mergeScannedItems(baseState.items, scannedItems, {
          sort: true,
        });
        const scheduled = baseState.schedule.startDate
          ? assignPublishSchedule(merged, baseState.schedule, {
              preserveExisting: true,
            })
          : merged;

        const nextState: AutopilotState = {
          ...baseState,
          recursive,
          items: scheduled,
          updatedAt: new Date().toISOString(),
        };

        saveLastAutopilotFolder(dir);
        set({
          folder: dir,
          state: nextState,
          hasSavedFile: hasSaved,
          initialized: true,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.err(tr("autopilot.scanErrToast", { error: msg }));
      } finally {
        set({ scanning: false });
      }
    },

    startRun: async (opts?: {
      retryFailed?: boolean;
      onlyRelPaths?: readonly string[];
      forceTakeOverLock?: boolean;
    }) => {
      const { folder, running } = get();
      if (!folder || running) return;
      get().syncActiveProfileSnapshot();

      const videoState = useAppStore.getState();
      const hasPhotos =
        videoState.videoPhotoPaths.length > 0 || Boolean(videoState.videoPhotoPath);
      if (!hasPhotos) {
        toast.err(tr("autopilot.needPhotosToast"));
        return;
      }
      if (
        !videoState.videoUse16x9 &&
        !videoState.videoUse1x1 &&
        !videoState.videoUse9x16
      ) {
        toast.err(tr("autopilot.needRatioToast"));
        return;
      }

      const effectiveOutputDir =
        get().outputDir.trim() || videoState.videoOutDir.trim() || undefined;

      immediateAbortController = new AbortController();
      gracefulAbortController = new AbortController();

      set({
        running: true,
        stopMode: "none",
        quotaPausedMsg: null,
        lastRunSummary: null,
        floatDismissed: false,
        activeLanes: { ...EMPTY_LANES },
        renderProgress: null,
        uploadProgress: null,
      });

      const unlistenRender = await listen<string>("ambient-progress", (e) => {
        useAppStore
          .getState()
          .appendLog(`[Autopilot Render] ${humanizeAmbientLog(e.payload)}`, "info");
        const parsed = parseAmbientProgressLine(e.payload);
        if (parsed) {
          set({ renderProgress: { pct: parsed.pct, label: parsed.label } });
        }
      });

      const unlistenUpload = await listen<YouTubeUploadProgress>(
        "youtube-upload-progress",
        (e) => {
          set({
            uploadProgress: {
              pct: e.payload.pct,
              label: e.payload.label,
            },
          });
        },
      );

      try {
        const result = await runAutopilotQueue({
          folderPath: folder,
          initialState: get().state,
          videoState,
          outputDir: effectiveOutputDir,
          hostId: localHostId,
          retryFailed: opts?.retryFailed ?? false,
          onlyRelPaths: opts?.onlyRelPaths,
          forceTakeOverLock: opts?.forceTakeOverLock ?? false,
          signal: immediateAbortController.signal,
          stopAfterCurrentSignal: gracefulAbortController.signal,
          callbacks: {
            onStateChange: (next) => {
              set({ state: next });
            },
            onActiveLanesChange: (lanes) => {
              const prev = get().activeLanes;
              const patch: Partial<AutopilotStoreState> = { activeLanes: lanes };
              if (lanes.renderingRelPath !== prev.renderingRelPath) {
                patch.renderProgress = lanes.renderingRelPath
                  ? { pct: 0, label: "" }
                  : null;
              }
              if (lanes.uploadingRelPath !== prev.uploadingRelPath) {
                patch.uploadProgress = lanes.uploadingRelPath
                  ? { pct: 0, label: "" }
                  : null;
              }
              set(patch);
            },
            onLog: (message, level = "info") => {
              set({ lastLog: { message, level } });
              useAppStore.getState().appendLog(message, level);
            },
            onQuotaPaused: (_item, err) => {
              set({ quotaPausedMsg: err });
              toast.err(tr("autopilot.quotaPausedToast"));
            },
          },
        });

        set({
          hasSavedFile: true,
          state: result.state,
          lastRunSummary: {
            stopReason: result.stopReason,
            succeeded: result.succeeded,
            failed: result.failed,
          },
        });

        if (result.stopReason === "completed") {
          toast.ok(
            tr("autopilot.finishedToast", {
              ok: result.succeeded,
              fail: result.failed,
            }),
          );
        } else if (result.stopReason === "stopped-gracefully") {
          toast.info(tr("autopilot.stoppedGracefullyToast"));
        } else if (result.stopReason === "aborted") {
          toast.info(tr("autopilot.stoppedImmediateToast"));
        } else if (result.stopReason === "locked-by-other") {
          const lockHost = result.lockConflict?.lock?.activeHost ?? "unknown";
          const lockTime = result.lockConflict?.lock?.heartbeatAt
            ? formatThaiDateTime(
                result.lockConflict.lock.heartbeatAt,
                get().state.schedule.timezoneOffset,
              )
            : "-";
          const msg =
            lockHost === localHostId
              ? tr("autopilot.lockSameHostActive", { time: lockTime })
              : tr("autopilot.lockOtherActive", {
                  host: lockHost,
                  time: lockTime,
                });
          set({ lastLog: { message: msg, level: "err" } });
          useAppStore.getState().appendLog(`[Autopilot] ${msg}`, "err");
          toast.err(msg);
        }
      } catch (err) {
        toast.err(err instanceof Error ? err.message : String(err));
      } finally {
        unlistenRender();
        unlistenUpload();
        immediateAbortController = null;
        gracefulAbortController = null;
        set({
          running: false,
          stopMode: "none",
          activeLanes: { ...EMPTY_LANES },
          renderProgress: null,
          uploadProgress: null,
        });
      }
    },

    stopAfterCurrent: () => {
      const { running, stopMode } = get();
      if (!running || stopMode !== "none") return;
      set({ stopMode: "after-current" });
      gracefulAbortController?.abort();
    },

    stopImmediate: () => {
      const { running, stopMode } = get();
      if (!running || stopMode === "immediate") return;
      set({ stopMode: "immediate" });
      immediateAbortController?.abort();
    },
  };
}
