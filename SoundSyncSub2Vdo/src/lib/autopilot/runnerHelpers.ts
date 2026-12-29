import { buildAspectJobFromState } from "../../components/video/videoJobBuilder";
import type { useAppStore } from "../../state/store";
import { resolveBatchEpisodeMeta } from "../ambient/batch";
import type { AspectRatioKey } from "../ambient/layouts";
import { parseSrt } from "../srt/parse";
import type {
  YouTubeUploadOptions,
  YouTubeUploadResult,
} from "../youtube/client";
import type { YouTubePrivacyStatus } from "../youtube/prefs";
import { buildTranscriptDescription } from "../youtube/templates";
import { joinRootAndRelPath, normalizePosixRelPath } from "./schedule";
import { getSubfolderKey } from "./state";
import { defaultAutopilotFileOps, type AutopilotFileOps } from "./storage";
import type {
  AutopilotItem,
  AutopilotLockCheck,
  AutopilotState,
} from "./types";

export type AutopilotVideoStoreState = ReturnType<typeof useAppStore.getState>;

export type AutopilotStopReason =
  | "completed"
  | "aborted"
  | "quota-exceeded"
  | "locked-by-other";

export interface AutopilotRenderRequest {
  pythonPath: string;
  mediaPath: string;
  photoPath: string;
  srtContent: string;
  outDir: string;
  outName: string;
  jobs: ReturnType<typeof buildAspectJobFromState>[];
  fontFamily: string;
  title: string;
  speaker: string;
  fps: number;
  cycleSecs: number;
  encoder: string;
  introCard: boolean;
  introCue: number;
  prevPhotoOrder: string[];
}

export interface AutopilotRenderResponse {
  files: string[];
  lastPhotoOrder?: string[];
}

export interface AutopilotUploadRequest {
  pythonPath: string;
  videoPath: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: YouTubePrivacyStatus;
  options: YouTubeUploadOptions;
}

export interface AutopilotRunnerDeps {
  fileOps: AutopilotFileOps;
  renderAmbientVideo: (
    req: AutopilotRenderRequest,
  ) => Promise<AutopilotRenderResponse>;
  uploadYouTubeVideo: (
    req: AutopilotUploadRequest,
  ) => Promise<YouTubeUploadResult>;
  saveState: (
    folderPath: string,
    state: AutopilotState,
    ops: AutopilotFileOps,
  ) => Promise<string>;
  now: () => Date;
  setIntervalFn: typeof globalThis.setInterval;
  clearIntervalFn: typeof globalThis.clearInterval;
}

export interface AutopilotRunnerCallbacks {
  onStateChange?: (state: AutopilotState) => void;
  onItemStart?: (item: AutopilotItem, index: number, total: number) => void;
  onItemStage?: (
    item: AutopilotItem,
    stage: "rendering" | "rendered" | "uploading" | "done",
  ) => void;
  onItemError?: (item: AutopilotItem, error: string) => void;
  onQuotaPaused?: (item: AutopilotItem, error: string) => void;
  onLog?: (message: string, level?: "info" | "ok" | "err" | "run") => void;
}

export interface AutopilotRunOptions {
  folderPath: string;
  initialState: AutopilotState;
  /** Snapshot of VideoTab design settings from `useAppStore.getState()`. */
  videoState: AutopilotVideoStoreState;
  /** Optional override for Python executable path. */
  pythonPath?: string;
  /** Stable host identifier for cross-PC lock/heartbeat. */
  hostId?: string;
  /** Unique session ID for this run (auto-generated if omitted). */
  sessionId?: string;
  /** Heartbeat refresh interval in ms (default 30s). */
  heartbeatIntervalMs?: number;
  /** Stale lock threshold in ms (default 2m). */
  lockStaleMs?: number;
  /** Allow taking over an active lock held by another host/session. */
  forceTakeOverLock?: boolean;
  /** Include items currently in `failed` status (default `false`). */
  retryFailed?: boolean;
  /** Restrict execution to specific POSIX relative paths (e.g. single-item retry). */
  onlyRelPaths?: readonly string[];
  /** Custom output directory; defaults to each episode's folder inside `folderPath`. */
  outputDir?: string;
  /** AbortSignal to pause/stop gracefully between or during steps. */
  signal?: AbortSignal;
  callbacks?: AutopilotRunnerCallbacks;
  deps?: Partial<AutopilotRunnerDeps>;
}

export interface AutopilotRunResult {
  state: AutopilotState;
  stopReason: AutopilotStopReason;
  processed: number;
  succeeded: number;
  failed: number;
  skippedRender: number;
  quotaError?: string;
  lockConflict?: AutopilotLockCheck;
}

function resolveEffectivePhotos(videoState: AutopilotVideoStoreState): string[] {
  if (videoState.videoPhotoPaths && videoState.videoPhotoPaths.length > 0) {
    return videoState.videoPhotoPaths;
  }
  return videoState.videoPhotoPath ? [videoState.videoPhotoPath] : [];
}

function getEnabledAspectRatios(
  videoState: AutopilotVideoStoreState,
): AspectRatioKey[] {
  const ratios: AspectRatioKey[] = [];
  if (videoState.videoUse16x9) ratios.push("16:9");
  if (videoState.videoUse1x1) ratios.push("1:1");
  if (videoState.videoUse9x16) ratios.push("9:16");
  return ratios;
}

/**
 * Build a `render_ambient_video` payload for a single Autopilot episode using
 * the current VideoTab design settings (aspect ratios, layouts, themes, fonts,
 * subtitle mode, and cover photo config) via `buildAspectJobFromState`.
 */
export function buildAutopilotRenderRequest(
  videoState: AutopilotVideoStoreState,
  item: AutopilotItem,
  folderPath: string,
  srtContent: string,
  options?: {
    pythonPath?: string;
    outputDir?: string;
    prevPhotoOrder?: string[];
  },
): AutopilotRenderRequest {
  const effectivePhotos = resolveEffectivePhotos(videoState);
  if (effectivePhotos.length === 0) {
    throw new Error("No background/cover photos configured in VideoTab");
  }

  const ratios = getEnabledAspectRatios(videoState);
  if (ratios.length === 0) {
    throw new Error("No aspect ratio enabled in VideoTab");
  }

  const mediaPath = joinRootAndRelPath(folderPath, item.relPath);
  const { batchTitle, batchOutName } = resolveBatchEpisodeMeta(
    { path: mediaPath, customTitle: item.title },
    videoState.videoTitleMode,
    videoState.videoTitleDelimiter,
  );

  const jobs = ratios.map((ratio) =>
    buildAspectJobFromState(
      videoState,
      ratio,
      effectivePhotos,
      batchTitle,
      false,
      batchTitle,
    ),
  );

  const subfolder = getSubfolderKey(item.relPath);
  const outDir =
    options?.outputDir?.trim() ||
    (subfolder ? joinRootAndRelPath(folderPath, subfolder) : folderPath);

  return {
    pythonPath:
      options?.pythonPath ?? videoState.settings?.alignment?.pythonPath ?? "",
    mediaPath,
    photoPath: effectivePhotos.join("|"),
    srtContent,
    outDir,
    outName: batchOutName,
    jobs,
    fontFamily: videoState.videoFont,
    title: batchTitle,
    speaker: videoState.videoSpeaker,
    fps: videoState.videoFps,
    cycleSecs: videoState.videoCycleSecs,
    encoder: videoState.videoEncoder,
    introCard: videoState.videoIntroCard,
    introCue: videoState.videoIntroCue,
    prevPhotoOrder: options?.prevPhotoOrder ?? [],
  };
}

function deriveSiblingTxtRelPath(audioRelPath: string): string {
  const norm = normalizePosixRelPath(audioRelPath);
  const lastDot = norm.lastIndexOf(".");
  const lastSlash = norm.lastIndexOf("/");
  if (lastDot > lastSlash) {
    return `${norm.slice(0, lastDot)}.txt`;
  }
  return `${norm}.txt`;
}

/**
 * Resolve the base YouTube description for an Autopilot episode by preferring
 * a sibling `.txt` transcript file, falling back to parsed `.srt` cue text,
 * and applying `descriptionPrefix` + 5,000-char truncation via `templates.ts`.
 */
export async function resolveAutopilotDescription(
  folderPath: string,
  item: AutopilotItem,
  descriptionPrefix: string,
  fileOps: AutopilotFileOps = defaultAutopilotFileOps,
  cachedSrtContent?: string,
): Promise<string> {
  let txtContent = "";
  const txtCandidateRel = item.txtRelPath || deriveSiblingTxtRelPath(item.relPath);
  if (txtCandidateRel) {
    const txtAbs = joinRootAndRelPath(folderPath, txtCandidateRel);
    if (await fileOps.exists(txtAbs).catch(() => false)) {
      txtContent = (await fileOps.readText(txtAbs).catch(() => "")).trim();
    }
  }

  let srtBlockTexts: string[] = [];
  if (!txtContent) {
    let srtRaw = cachedSrtContent ?? "";
    if (!srtRaw && item.srtRelPath) {
      const srtAbs = joinRootAndRelPath(folderPath, item.srtRelPath);
      if (await fileOps.exists(srtAbs).catch(() => false)) {
        srtRaw = await fileOps.readText(srtAbs).catch(() => "");
      }
    }
    if (srtRaw) {
      srtBlockTexts = parseSrt(srtRaw).map((b) => b.text);
    }
  }

  return buildTranscriptDescription(txtContent, srtBlockTexts, descriptionPrefix);
}

export function isEligibleAutopilotItem(
  item: AutopilotItem,
  retryFailed: boolean,
  onlySet: Set<string> | null,
): boolean {
  if (!item.included) return false;
  if (onlySet && !onlySet.has(normalizePosixRelPath(item.relPath))) {
    return false;
  }
  if (item.status === "done" || item.status === "skipped") return false;
  if (item.status === "failed" && !retryFailed) return false;
  return true;
}

export function updateAutopilotItemInState(
  state: AutopilotState,
  relPath: string,
  patch: Partial<AutopilotItem>,
  nowIso: string,
): { state: AutopilotState; item: AutopilotItem } {
  const normTarget = normalizePosixRelPath(relPath);
  let updatedItem: AutopilotItem | null = null;
  const items = state.items.map((it) => {
    if (normalizePosixRelPath(it.relPath) !== normTarget) return it;
    updatedItem = {
      ...it,
      ...patch,
      updatedAt: nowIso,
    };
    return updatedItem;
  });
  return {
    state: {
      ...state,
      updatedAt: nowIso,
      items,
    },
    item: updatedItem!,
  };
}
