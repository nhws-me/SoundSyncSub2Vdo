import { create, type StoreApi } from "zustand";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  findAutopilotProfile,
  loadActiveAutopilotProfileId,
  loadAutopilotProfiles,
  type AutopilotJobProfile,
} from "../lib/autopilot/profiles";
import type {
  AutopilotActiveLanes,
  AutopilotStopReason,
} from "../lib/autopilot/runner";
import {
  formatLocalDateInput,
  moveAutopilotItem,
  setSubfolderIncluded,
} from "../lib/autopilot/scan";
import {
  assignPublishSchedule,
  normalizeScheduleTimes,
} from "../lib/autopilot/schedule";
import {
  markItemsUpToRowAsDone,
  markSubfolderAsDone,
  resetDoneItemForReupload,
  type AutopilotReuploadMode,
} from "../lib/autopilot/state";
import {
  applyAutopilotDefaults,
  getOrCreateLocalHostId,
  loadAutopilotDefaults,
  loadAutopilotOutputDir,
  loadLastAutopilotFolder,
  saveAutopilotDefaults,
  saveAutopilotOutputDir,
  saveAutopilotState,
} from "../lib/autopilot/storage";
import {
  createEmptyAutopilotState,
  type AutopilotState,
  type AutopilotYouTubeConfig,
} from "../lib/autopilot/types";
import { translate, type TKey } from "../lib/i18n";
import type { YouTubePlaylist } from "../lib/youtube/client";
import {
  applyProfileVideoToAppStore,
  createAutopilotProfileActions,
} from "./autopilotProfileActions";
import { createAutopilotRunActions } from "./autopilotRunActions";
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

const localHostId = getOrCreateLocalHostId();

function tr(key: TKey, vars?: Record<string, string | number>): string {
  return translate(useAppStore.getState().settings.uiLanguage, key, vars);
}

function makeInitialAutopilotState(): AutopilotState {
  const empty = createEmptyAutopilotState();
  empty.schedule.startDate = formatLocalDateInput(1);
  return applyAutopilotDefaults(empty, loadAutopilotDefaults());
}

const initialProfiles = loadAutopilotProfiles();
const initialActiveProfileId =
  findAutopilotProfile(initialProfiles, loadActiveAutopilotProfileId())?.id ??
  null;

export interface AutopilotStoreState {
  hostId: string;
  floatHeight: number;
  floatDismissed: boolean;
  initialized: boolean;
  profiles: AutopilotJobProfile[];
  activeProfileId: string | null;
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

  openTab: (initialFolder?: string) => void;
  ensureInitialized: (initialFolder?: string) => void;
  syncActiveProfileSnapshot: () => void;
  createProfile: (name: string) => void;
  switchProfile: (profileId: string) => Promise<void>;
  renameProfile: (profileId: string, newName: string) => void;
  deleteProfile: (profileId: string) => void;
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
  reuploadDoneItem: (relPath: string, mode: AutopilotReuploadMode) => void;
  saveStateNow: () => Promise<void>;
  startRun: (opts?: {
    retryFailed?: boolean;
    onlyRelPaths?: readonly string[];
    forceTakeOverLock?: boolean;
  }) => Promise<void>;
  stopAfterCurrent: () => void;
  stopImmediate: () => void;
}

export type AutopilotStoreSet = StoreApi<AutopilotStoreState>["setState"];
export type AutopilotStoreGet = StoreApi<AutopilotStoreState>["getState"];

export const useAutopilotStore = create<AutopilotStoreState>((set, get) => ({
  hostId: localHostId,
  floatHeight: 0,
  floatDismissed: false,
  initialized: false,
  profiles: initialProfiles,
  activeProfileId: initialActiveProfileId,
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

  ensureInitialized: (initialFolder) => {
    void get().loadYouTubeMeta();
    const s = get();
    if (s.running) return;

    if (!s.initialized) {
      const active = findAutopilotProfile(s.profiles, s.activeProfileId);
      if (active) {
        applyProfileVideoToAppStore(active);
        saveAutopilotOutputDir(active.outputDir);
        set({ outputDir: active.outputDir });
      }
      const target =
        initialFolder?.trim() ||
        active?.folderPath ||
        s.folder ||
        loadLastAutopilotFolder();
      if (target) {
        void get().scanFolderAndMerge(target, true, { loadExisting: true });
      } else {
        set({ initialized: true });
      }
      return;
    }

    // Already initialized: sync any recent VideoTab visual edits into the active profile
    get().syncActiveProfileSnapshot();
    const override = initialFolder?.trim();
    if (override && override !== s.folder) {
      void get().scanFolderAndMerge(override, true, { loadExisting: true });
    }
  },

  openTab: (initialFolder) => {
    useAppStore.getState().setWorkspaceTab("autopilot");
    set({ floatDismissed: false });
    get().ensureInitialized(initialFolder);
  },

  ...createAutopilotProfileActions(set, get, makeInitialAutopilotState),
  ...createAutopilotRunActions(set, get, localHostId, makeInitialAutopilotState),

  setFloatHeight: (height) => {
    if (get().floatHeight !== height) {
      set({ floatHeight: height });
    }
  },

  dismissFloat: () => {
    set({ floatDismissed: true, lastRunSummary: null });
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
    get().syncActiveProfileSnapshot();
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
    get().syncActiveProfileSnapshot();
  },

  clearOutputDir: () => {
    saveAutopilotOutputDir("");
    set({ outputDir: "" });
    get().syncActiveProfileSnapshot();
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
      const nextState = { ...s.state, schedule, items };
      saveAutopilotDefaults(nextState);
      return { state: nextState };
    });
  },

  applyScheduleToQueue: () => {
    set((s) => {
      const nextState = {
        ...s.state,
        schedule: {
          ...s.state.schedule,
          times: normalizeScheduleTimes(s.state.schedule.times),
        },
        items: assignPublishSchedule(s.state.items, s.state.schedule, {
          preserveExisting: false,
        }),
      };
      saveAutopilotDefaults(nextState);
      return { state: nextState };
    });
  },

  updateYouTube: (patch) => {
    set((s) => {
      const nextState = {
        ...s.state,
        youtube: { ...s.state.youtube, ...patch },
      };
      saveAutopilotDefaults(nextState);
      return { state: nextState };
    });
  },

  setDeleteMp4AfterUpload: (checked) => {
    set((s) => {
      const nextState = { ...s.state, deleteMp4AfterUpload: checked };
      saveAutopilotDefaults(nextState);
      return { state: nextState };
    });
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

  reuploadDoneItem: (relPath, mode) => {
    set((s) => {
      const nextItems = resetDoneItemForReupload(s.state.items, relPath, mode);
      const changed = nextItems.some((it, i) => it !== s.state.items[i]);
      if (!changed) return s;
      const nextState: AutopilotState = {
        ...s.state,
        updatedAt: new Date().toISOString(),
        items: nextItems,
      };
      if (s.folder && s.hasSavedFile) {
        void saveAutopilotState(s.folder, nextState).catch(() => {});
      }
      toast.ok(
        tr(
          mode === "upload-only"
            ? "autopilot.reuploadUploadOnlyToast"
            : "autopilot.reuploadRerenderToast",
        ),
      );
      return { state: nextState };
    });
  },

  saveStateNow: async () => {
    const { folder, state } = get();
    if (!folder) return;
    try {
      saveAutopilotDefaults(state);
      get().syncActiveProfileSnapshot();
      await saveAutopilotState(folder, state);
      set({ hasSavedFile: true });
      toast.ok(tr("autopilot.savedToast"));
    } catch (err) {
      toast.err(err instanceof Error ? err.message : String(err));
    }
  },
}));
