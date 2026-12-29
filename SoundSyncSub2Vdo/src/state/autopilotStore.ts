import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { parseAmbientProgressLine } from "../lib/align/progress";
import { scanVideoFolder } from "../lib/ambient/batch";
import { humanizeAmbientLog } from "../lib/ambient/log";
import {
  runAutopilotQueue,
  type AutopilotActiveLanes,
  type AutopilotStopReason,
} from "../lib/autopilot/runner";
import {
  formatLocalDateInput,
  moveAutopilotItem,
  scannedMediaToAutopilotItems,
  setSubfolderIncluded,
} from "../lib/autopilot/scan";
import {
  assignPublishSchedule,
  normalizeScheduleTimes,
} from "../lib/autopilot/schedule";
import {
  evaluateLockStatus,
  markItemsUpToRowAsDone,
  markSubfolderAsDone,
  mergeScannedItems,
  recoverStaleAutopilotState,
} from "../lib/autopilot/state";
import {
  defaultAutopilotFileOps,
  getOrCreateLocalHostId,
  loadAutopilotOutputDir,
  loadAutopilotState,
  loadLastAutopilotFolder,
  saveAutopilotOutputDir,
  saveAutopilotState,
  saveLastAutopilotFolder,
} from "../lib/autopilot/storage";
import {
  createEmptyAutopilotState,
  type AutopilotState,
  type AutopilotYouTubeConfig,
} from "../lib/autopilot/types";
import { translate, type TKey } from "../lib/i18n";
import {
  youtubeAuthStatus,
  youtubeListPlaylists,
  type YouTubePlaylist,
  type YouTubeUploadProgress,
} from "../lib/youtube/client";
import { useAppStore } from "./store";
import { toast } from "./toasts";

export interface AutopilotLogEntry {
  message: string;
  level: "info" | "ok" | "err" | "run";
}

export type AutopilotStopMode = "none" | "after-current" | "immediate";

export interface AutopilotLaneProgress {
  pct: number;
  label: string;
}

export interface AutopilotLastRunSummary {
  stopReason: AutopilotStopReason;
  succeeded: number;
  failed: number;
}

const EMPTY_LANES: AutopilotActiveLanes = {
  renderingRelPath: null,
  uploadingRelPath: null,
  bufferedCount: 0,
};

let immediateAbortController: AbortController | null = null;
let gracefulAbortController: AbortController | null = null;
const localHostId = getOrCreateLocalHostId();

function tr(key: TKey, vars?: Record<string, string | number>): string {
  return translate(useAppStore.getState().settings.uiLanguage, key, vars);
}

function makeInitialAutopilotState(): AutopilotState {
  const empty = createEmptyAutopilotState();
  empty.schedule.startDate = formatLocalDateInput(1);
  return empty;
}

interface AutopilotStoreState {
  hostId: string;
  modalOpen: boolean;
  floatHeight: number;
  floatDismissed: boolean;
  initialized: boolean;
  folder: string;
  /** Per-PC local output folder override (localStorage only; never written to autopilot-state.json). */
  outputDir: string;
  state: AutopilotState;
  hasSavedFile: boolean;
  scanning: boolean;
  running: boolean;
  stopMode: AutopilotStopMode;
  activeLanes: AutopilotActiveLanes;
  renderProgress: AutopilotLaneProgress | null;
  uploadProgress: AutopilotLaneProgress | null;
  ytChannel: string | null;
  ytPlaylists: YouTubePlaylist[];
  lastLog: AutopilotLogEntry | null;
  quotaPausedMsg: string | null;
  lastRunSummary: AutopilotLastRunSummary | null;

  openModal: (initialFolder?: string) => void;
  closeModal: () => void;
  setFloatHeight: (height: number) => void;
  dismissFloat: () => void;
  loadYouTubeMeta: () => Promise<void>;
  scanFolderAndMerge: (
    dir: string,
    recursive: boolean,
    options?: { loadExisting?: boolean },
  ) => Promise<void>;
  pickFolder: () => Promise<void>;
  pickOutputDir: () => Promise<void>;
  clearOutputDir: () => void;
  rescan: () => void;
  toggleRecursive: (checked: boolean) => void;
  updateSchedule: (
    patch: Partial<AutopilotState["schedule"]>,
    autoApply?: boolean,
  ) => void;
  applyScheduleToQueue: () => void;
  updateYouTube: (patch: Partial<AutopilotYouTubeConfig>) => void;
  setDeleteMp4AfterUpload: (checked: boolean) => void;
  toggleItemIncluded: (relPath: string, checked: boolean) => void;
  updateItemTitle: (relPath: string, title: string) => void;
  moveItem: (relPath: string, dir: -1 | 1) => void;
  toggleSubfolder: (subfolderKey: string, included: boolean) => void;
  markUpToHereDone: (relPath: string) => void;
  markFolderDone: (subfolderKey: string) => void;
  saveStateNow: () => Promise<void>;
  startRun: (opts?: {
    retryFailed?: boolean;
    onlyRelPaths?: readonly string[];
    forceTakeOverLock?: boolean;
  }) => Promise<void>;
  stopAfterCurrent: () => void;
  stopImmediate: () => void;
}

export const useAutopilotStore = create<AutopilotStoreState>((set, get) => ({
  hostId: localHostId,
  modalOpen: false,
  floatHeight: 0,
  floatDismissed: false,
  initialized: false,
  folder: loadLastAutopilotFolder(),
  outputDir: loadAutopilotOutputDir(),
  state: makeInitialAutopilotState(),
  hasSavedFile: false,
  scanning: false,
  running: false,
  stopMode: "none",
  activeLanes: { ...EMPTY_LANES },
  renderProgress: null,
  uploadProgress: null,
  ytChannel: null,
  ytPlaylists: [],
  lastLog: null,
  quotaPausedMsg: null,
  lastRunSummary: null,

  openModal: (initialFolder) => {
    set({ modalOpen: true, floatDismissed: false });
    void get().loadYouTubeMeta();
    const s = get();
    if (s.running) return;
    const target = initialFolder?.trim() || s.folder || loadLastAutopilotFolder();
    if (!target) return;
    if (!s.initialized || target !== s.folder) {
      void get().scanFolderAndMerge(target, true, { loadExisting: true });
    }
  },

  closeModal: () => {
    set({ modalOpen: false });
  },

  setFloatHeight: (height) => {
    if (get().floatHeight !== height) {
      set({ floatHeight: height });
    }
  },

  dismissFloat: () => {
    set({ floatDismissed: true, lastRunSummary: null });
  },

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

  scanFolderAndMerge: async (dir, recursive, options) => {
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

  pickFolder: async () => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: get().folder || undefined,
    });
    if (typeof picked !== "string" || !picked) return;
    await get().scanFolderAndMerge(picked, get().state.recursive, {
      loadExisting: true,
    });
  },

  pickOutputDir: async () => {
    const fallback =
      get().outputDir || useAppStore.getState().videoOutDir || get().folder || undefined;
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: fallback,
    });
    if (typeof picked !== "string" || !picked) return;
    saveAutopilotOutputDir(picked);
    set({ outputDir: picked });
  },

  clearOutputDir: () => {
    saveAutopilotOutputDir("");
    set({ outputDir: "" });
  },

  rescan: () => {
    const { folder, state, running, scanning } = get();
    if (!folder || running || scanning) return;
    void get().scanFolderAndMerge(folder, state.recursive, {
      loadExisting: false,
    });
  },

  toggleRecursive: (checked) => {
    set((s) => ({ state: { ...s.state, recursive: checked } }));
    const { folder } = get();
    if (folder) {
      void get().scanFolderAndMerge(folder, checked, { loadExisting: false });
    }
  },

  updateSchedule: (patch, autoApply = false) => {
    set((s) => {
      const schedule = { ...s.state.schedule, ...patch };
      const items = autoApply
        ? assignPublishSchedule(s.state.items, schedule, {
            preserveExisting: false,
          })
        : s.state.items;
      return { state: { ...s.state, schedule, items } };
    });
  },

  applyScheduleToQueue: () => {
    set((s) => ({
      state: {
        ...s.state,
        schedule: {
          ...s.state.schedule,
          times: normalizeScheduleTimes(s.state.schedule.times),
        },
        items: assignPublishSchedule(s.state.items, s.state.schedule, {
          preserveExisting: false,
        }),
      },
    }));
  },

  updateYouTube: (patch) => {
    set((s) => ({
      state: {
        ...s.state,
        youtube: { ...s.state.youtube, ...patch },
      },
    }));
  },

  setDeleteMp4AfterUpload: (checked) => {
    set((s) => ({
      state: { ...s.state, deleteMp4AfterUpload: checked },
    }));
  },

  toggleItemIncluded: (relPath, checked) => {
    set((s) => ({
      state: {
        ...s.state,
        items: s.state.items.map((it) =>
          it.relPath === relPath ? { ...it, included: checked } : it,
        ),
      },
    }));
  },

  updateItemTitle: (relPath, title) => {
    set((s) => ({
      state: {
        ...s.state,
        items: s.state.items.map((it) =>
          it.relPath === relPath ? { ...it, title } : it,
        ),
      },
    }));
  },

  moveItem: (relPath, dir) => {
    set((s) => {
      const moved = moveAutopilotItem(s.state.items, relPath, dir);
      const items = s.state.schedule.startDate
        ? assignPublishSchedule(moved, s.state.schedule, {
            preserveExisting: false,
          })
        : moved;
      return { state: { ...s.state, items } };
    });
  },

  toggleSubfolder: (subfolderKey, included) => {
    set((s) => ({
      state: {
        ...s.state,
        items: setSubfolderIncluded(s.state.items, subfolderKey, included),
      },
    }));
  },

  markUpToHereDone: (relPath) => {
    set((s) => {
      const beforeDone = s.state.items.filter((i) => i.status === "done").length;
      const marked = markItemsUpToRowAsDone(s.state.items, relPath);
      const afterDone = marked.filter((i) => i.status === "done").length;
      const changed = afterDone - beforeDone;
      if (changed > 0) {
        toast.ok(tr("autopilot.markedDoneToast", { count: changed }));
      }
      return {
        state: {
          ...s.state,
          items: s.state.schedule.startDate
            ? assignPublishSchedule(marked, s.state.schedule, {
                preserveExisting: false,
              })
            : marked,
        },
      };
    });
  },

  markFolderDone: (subfolderKey) => {
    set((s) => {
      const beforeDone = s.state.items.filter((i) => i.status === "done").length;
      const marked = markSubfolderAsDone(s.state.items, subfolderKey);
      const afterDone = marked.filter((i) => i.status === "done").length;
      const changed = afterDone - beforeDone;
      if (changed > 0) {
        toast.ok(tr("autopilot.markedDoneToast", { count: changed }));
      }
      return {
        state: {
          ...s.state,
          items: s.state.schedule.startDate
            ? assignPublishSchedule(marked, s.state.schedule, {
                preserveExisting: false,
              })
            : marked,
        },
      };
    });
  },

  saveStateNow: async () => {
    const { folder, state } = get();
    if (!folder) return;
    try {
      await saveAutopilotState(folder, state);
      set({ hasSavedFile: true });
      toast.ok(tr("autopilot.savedToast"));
    } catch (err) {
      toast.err(err instanceof Error ? err.message : String(err));
    }
  },

  startRun: async (opts) => {
    const { folder, running } = get();
    if (!folder || running) return;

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
}));
