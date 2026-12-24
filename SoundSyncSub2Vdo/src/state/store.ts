import { create } from "zustand";
import { LEGACY_STORAGE_KEYS } from "../lib/storage/migrate";
import type { SubtitleBlock } from "../lib/blocks/types";
import { emptyHistory } from "../lib/history/stack";
import type { BatchItem } from "../lib/batch/queue";
import type { BatchAlignItem } from "../lib/align/batch";
import type { TKey } from "../lib/i18n";
import { getSetting, setSetting } from "../lib/db/projects";
import {
  createInitialUpdateState,
  type UpdateState,
} from "../lib/updater/version";
import type {
  FfmpegDownloadProgress,
  FfmpegStatus,
} from "../lib/audio/tauri";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  mergeSettings,
  type Layout,
  type Settings,
} from "./settings";
import { INITIAL_VIDEO_STATE, type VideoSliceState } from "./videoDefaults";
import { saveIntroCoverPrefs } from "../lib/ambient/coverIntro";
import {
  createBlockActions,
  type BlockHistory,
  type BlockSliceActions,
  type BlockSliceState,
} from "./blockActions";
import {
  createSettingsActions,
  type SettingsSliceActions,
  type SettingsSliceState,
} from "./settingsActions";

export { DEFAULT_SETTINGS, mergeSettings, type Layout, type Settings };
export type { BlockHistory };

export type LogStatus = "info" | "run" | "ok" | "err";

export interface LogEntry {
  id: number;
  time: string;
  message: string;
  status: LogStatus;
}

export type MediaKind = "video" | "audio";

/** Which view fills the workspace zone: 1. Subtitles, 2. Audio Clips, 3. Video. */
export type WorkspaceTab = "blocks" | "video";

interface AppState
  extends BlockSliceState,
    BlockSliceActions,
    SettingsSliceState,
    SettingsSliceActions,
    VideoSliceState {
  mediaPath: string | null;
  mediaUrl: string | null;
  mediaKind: MediaKind;
  log: LogEntry[];
  generating: boolean;
  progress: { done: number; total: number } | null;
  alignTranscript: string;
  alignTxtPath: string | null;
  alignRunning: boolean;
  alignProgress: { pct: number; label: string } | null;
  subtitlePath: string | null;
  batchItems: BatchItem[];
  batchRunning: boolean;
  batchStopping: boolean;
  batchStartRequested: boolean;
  batchAlignItems: BatchAlignItem[];
  batchAlignMode: "txt2srt" | "mediaApi";
  batchAlignDelaySec: number;
  batchAlignRunning: boolean;
  batchAlignStopping: boolean;
  translating: boolean;
  translateProgress: { done: number; total: number } | null;
  workspaceTab: WorkspaceTab;
  exporting: boolean;
  /** Seconds done / total while ffmpeg burns captions. */
  exportProgress: { done: number; total: number } | null;
  /** Polled by the run between requests; see `requestStopTranslation`. */
  translateStopRequested: boolean;
  currentTime: number;
  /** Row id of the open project, or null when nothing has been saved yet. */
  projectId: number | null;
  projectName: string;
  /** What the boot checks found, so About can report it without re-probing. */
  env: { ffmpeg: string | null; dbSchema: number | null };
  /** Auto-updater state (silent boot check + manual About check + download). */
  updateState: UpdateState;
  updateModalOpen: boolean;
  /** First-run Windows FFmpeg sidecar detection and download state. */
  ffmpegStatus: FfmpegStatus | null;
  ffmpegSetupOpen: boolean;
  ffmpegDownloading: boolean;
  ffmpegDownloadProgress: FfmpegDownloadProgress | null;
  ffmpegDownloadError: string | null;

  setMedia: (path: string, url: string, kind: MediaKind) => void;
  clearMedia: () => void;
  clearSubtitles: () => void;
  clearTranscript: () => void;
  appendLog: (message: string, status?: LogStatus) => void;
  setGenerating: (v: boolean) => void;
  setProgress: (p: { done: number; total: number } | null) => void;
  setAlignTranscript: (text: string) => void;
  setAlignTxtPath: (path: string | null) => void;
  setAlignRunning: (v: boolean) => void;
  setAlignProgress: (p: { pct: number; label: string } | null) => void;
  setSubtitlePath: (path: string | null) => void;
  setBatchField: (
    patch: Partial<
      Pick<
        AppState,
        | "batchItems"
        | "batchRunning"
        | "batchStopping"
        | "batchStartRequested"
        | "batchAlignItems"
        | "batchAlignMode"
        | "batchAlignDelaySec"
        | "batchAlignRunning"
        | "batchAlignStopping"
      >
    >,
  ) => void;
  setVideoField: (patch: Partial<VideoSliceState>) => void;
  setTranslating: (v: boolean) => void;
  setTranslateProgress: (p: { done: number; total: number } | null) => void;
  setWorkspaceTab: (tab: WorkspaceTab) => void;
  setExporting: (v: boolean) => void;
  setExportProgress: (p: { done: number; total: number } | null) => void;
  requestStopTranslation: () => void;
  setCurrentTime: (t: number) => void;
  setProject: (id: number | null, name: string) => void;
  setEnv: (env: Partial<AppState["env"]>) => void;
  setUpdateModalOpen: (open: boolean) => void;
  setFfmpegStatus: (status: FfmpegStatus | null) => void;
  setFfmpegSetupOpen: (open: boolean) => void;
  setFfmpegDownloadState: (patch: {
    downloading?: boolean;
    progress?: FfmpegDownloadProgress | null;
    error?: string | null;
  }) => void;
  closeWorkspace: () => void;
}

let logId = 0;

export const useAppStore = create<AppState>((set) => ({
  mediaPath: null,
  mediaUrl: null,
  mediaKind: "video",
  blocks: [],
  selectedBlockIds: [],
  log: [],
  generating: false,
  progress: null,
  alignTranscript: "",
  alignTxtPath: null,
  alignRunning: false,
  alignProgress: null,
  subtitlePath: null,
  batchItems: [],
  batchRunning: false,
  batchStopping: false,
  batchStartRequested: false,
  batchAlignItems: [],
  batchAlignMode: "txt2srt",
  batchAlignDelaySec: 45,
  batchAlignRunning: false,
  batchAlignStopping: false,
  ...INITIAL_VIDEO_STATE,
  translating: false,
  translateProgress: null,
  workspaceTab: "blocks",
  captionSelectedLayer: null,
  exporting: false,
  exportProgress: null,
  translateStopRequested: false,
  currentTime: 0,
  history: emptyHistory<SubtitleBlock[], TKey>(),
  settings: loadSettings(),
  projectId: null,
  projectName: "Untitled project",
  env: { ffmpeg: null, dbSchema: null },
  updateState: createInitialUpdateState(),
  updateModalOpen: false,
  ffmpegStatus: null,
  ffmpegSetupOpen: false,
  ffmpegDownloading: false,
  ffmpegDownloadProgress: null,
  ffmpegDownloadError: null,

  ...createBlockActions(set),
  ...createSettingsActions(set),

  setMedia: (path, url, kind) =>
    set({
      mediaPath: path,
      mediaUrl: url,
      mediaKind: kind,
      blocks: [],
      subtitlePath: null,
      history: emptyHistory<SubtitleBlock[], TKey>(),
    }),
  clearMedia: () =>
    set({
      mediaPath: null,
      mediaUrl: null,
      currentTime: 0,
    }),
  clearSubtitles: () =>
    set({
      blocks: [],
      subtitlePath: null,
      selectedBlockIds: [],
      history: emptyHistory<SubtitleBlock[], TKey>(),
    }),
  clearTranscript: () =>
    set({
      alignTranscript: "",
      alignTxtPath: null,
    }),
  appendLog: (message, status = "info") =>
    set((s) => ({
      log: [
        ...s.log,
        {
          id: ++logId,
          time: new Date().toLocaleTimeString(),
          message,
          status,
        },
      ],
    })),
  setGenerating: (generating) => set({ generating }),
  setProgress: (progress) => set({ progress }),
  setAlignTranscript: (alignTranscript) => set({ alignTranscript }),
  setAlignTxtPath: (alignTxtPath) => set({ alignTxtPath }),
  setAlignRunning: (alignRunning) => set({ alignRunning }),
  setAlignProgress: (alignProgress) => set({ alignProgress }),
  setSubtitlePath: (subtitlePath) => set({ subtitlePath }),
  setBatchField: (patch) => set(patch),
  setVideoField: (patch) =>
    set((s) => {
      if (
        patch.videoIntroCoverMode !== undefined ||
        patch.videoIntroTitlePos !== undefined ||
        patch.videoIntroScrim !== undefined ||
        patch.videoIntroHideTitle !== undefined
      ) {
        saveIntroCoverPrefs({
          coverMode: patch.videoIntroCoverMode ?? s.videoIntroCoverMode,
          titlePos: patch.videoIntroTitlePos ?? s.videoIntroTitlePos,
          scrim: patch.videoIntroScrim ?? s.videoIntroScrim,
          hideTitle: patch.videoIntroHideTitle ?? s.videoIntroHideTitle,
        });
      }
      return patch;
    }),
  // Starting a run clears any stop left over from the previous one.
  setTranslating: (translating) =>
    set(
      translating
        ? { translating, translateStopRequested: false }
        : { translating },
    ),
  setTranslateProgress: (translateProgress) => set({ translateProgress }),
  setWorkspaceTab: (workspaceTab) => set({ workspaceTab }),
  setExporting: (exporting) => set({ exporting }),
  setExportProgress: (exportProgress) => set({ exportProgress }),
  requestStopTranslation: () => set({ translateStopRequested: true }),
  setCurrentTime: (currentTime) => set({ currentTime }),
  setProject: (projectId, projectName) => set({ projectId, projectName }),
  setEnv: (env) => set((s) => ({ env: { ...s.env, ...env } })),
  setUpdateModalOpen: (updateModalOpen) => set({ updateModalOpen }),
  setFfmpegStatus: (ffmpegStatus) => set({ ffmpegStatus }),
  setFfmpegSetupOpen: (ffmpegSetupOpen) => set({ ffmpegSetupOpen }),
  setFfmpegDownloadState: (patch) =>
    set((s) => ({
      ffmpegDownloading:
        patch.downloading !== undefined ? patch.downloading : s.ffmpegDownloading,
      ffmpegDownloadProgress:
        patch.progress !== undefined
          ? patch.progress
          : s.ffmpegDownloadProgress,
      ffmpegDownloadError:
        patch.error !== undefined ? patch.error : s.ffmpegDownloadError,
    })),
  // Settings and the process log survive: they describe the app, not the work.
  closeWorkspace: () =>
    set({
      mediaPath: null,
      mediaUrl: null,
      mediaKind: "video",
      blocks: [],
      history: emptyHistory<SubtitleBlock[], TKey>(),
      currentTime: 0,
      progress: null,
      translateProgress: null,
      exportProgress: null,
      workspaceTab: "blocks",
      subtitlePath: null,
      projectId: null,
      projectName: "Untitled project",
    }),
}));

/** Replace the bootstrap settings with the durable SQLite copy, if there is one. */
export async function hydrateSettings(): Promise<void> {
  let raw = await getSetting(SETTINGS_KEY);
  if (!raw) {
    const legacyRaw = await getSetting(LEGACY_STORAGE_KEYS.SETTINGS);
    if (!legacyRaw) return;
    raw = legacyRaw;
    void setSetting(SETTINGS_KEY, legacyRaw).catch(() => {});
  }
  const stored = JSON.parse(raw) as Partial<Settings>;
  useAppStore.setState((s) => ({ settings: mergeSettings(s.settings, stored) }));
}

// Dev-only handle so tooling/agents can drive the store from the console.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__store = useAppStore;
}
