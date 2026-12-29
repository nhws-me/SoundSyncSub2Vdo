import { buildAspectJobFromState } from "../../components/video/videoJobBuilder";
import type { useAppStore } from "../../state/store";
import type { AspectRatioKey } from "../ambient/layouts";
import {
  formatEpisodeTitle,
  sanitizeOutputBaseName,
  type TitleRuleMode,
} from "../ambient/title";
import { fileStem } from "../ambient/types";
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
  | "stopped-gracefully"
  | "quota-exceeded"
  | "locked-by-other";

export const DEFAULT_MAX_RENDERED_BUFFER = 2;

export interface AutopilotActiveLanes {
  renderingRelPath: string | null;
  uploadingRelPath: string | null;
  bufferedCount: number;
}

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

export interface AutopilotCoverExportRequest {
  pythonPath: string;
  photoPath: string;
  outDir: string;
  outName: string;
  jobs: ReturnType<typeof buildAspectJobFromState>[];
  fontFamily: string;
  title: string;
  speaker: string;
  cycleSecs: number;
  introCard: boolean;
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
  exportAmbientCover: (req: AutopilotCoverExportRequest) => Promise<string[]>;
  cancelAmbientVideo: () => Promise<void>;
  uploadYouTubeVideo: (
    req: AutopilotUploadRequest,
  ) => Promise<YouTubeUploadResult>;
  cancelYouTubeUpload: () => Promise<void>;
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
  onActiveLanesChange?: (lanes: AutopilotActiveLanes) => void;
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
  /** Maximum rendered clips waiting in buffer for upload (default `2`). */
  maxRenderedBuffer?: number;
  /** AbortSignal for immediate stop (cancels in-flight render & upload). */
  signal?: AbortSignal;
  /** AbortSignal for graceful stop ("หยุดหลังจบตอนนี้": lets in-flight jobs finish, picks no new items). */
  stopAfterCurrentSignal?: AbortSignal;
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
 * Resolve the unified episode display title (used for in-video cover/title AND
 * YouTube upload title) by always applying VideoTab's active
 * `videoTitleMode` / `videoTitleDelimiter` to the episode title (or file stem),
 * while keeping the underlying source/output file names intact.
 */
export function resolveAutopilotInVideoTitle(
  itemTitle: string,
  mediaPath: string,
  titleMode: TitleRuleMode,
  titleDelimiter: string,
): string {
  const stem = fileStem(mediaPath);
  const raw = itemTitle.trim() || stem;
  return formatEpisodeTitle(raw, titleMode, titleDelimiter) || raw;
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
  const stem = fileStem(mediaPath);
  const batchTitle = resolveAutopilotInVideoTitle(
    item.title,
    mediaPath,
    videoState.videoTitleMode,
    videoState.videoTitleDelimiter,
  );
  const batchOutName = sanitizeOutputBaseName(stem) || "output";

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
    videoState.videoOutDir?.trim() ||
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

/**
 * Build the expected `.mp4` output path(s) for a `render_ambient_video` request,
 * matching `scripts/make_video.py`'s aspect suffix naming (`16x9`, `1x1`, `9x16`).
 */
export function buildAutopilotExpectedOutputPaths(
  renderReq: Pick<AutopilotRenderRequest, "outDir" | "outName" | "jobs">,
): string[] {
  const outDir = renderReq.outDir.trim();
  const outName = renderReq.outName.trim();
  if (!outDir || !outName) return [];

  const sep = outDir.includes("\\") ? "\\" : "/";
  const baseDir = outDir.replace(/[\\/]+$/, "");
  const suffixByMode: Record<string, string[]> = {
    long: ["16x9"],
    short: ["1x1"],
    vertical: ["9x16"],
    both: ["16x9", "1x1"],
  };

  const results: string[] = [];
  for (const job of renderReq.jobs) {
    const aspects = suffixByMode[job.mode] ?? [];
    for (const aspect of aspects) {
      const candidate = `${baseDir}${sep}${outName}_${aspect}.mp4`;
      if (!results.includes(candidate)) {
        results.push(candidate);
      }
    }
  }
  return results;
}

/**
 * Build an `export_ambient_cover` payload matching a freshly rendered
 * Autopilot episode (same output folder, sanitized filename stem, aspect jobs,
 * and formatted cover title, using the first photo as the cover base photo).
 */
export function buildAutopilotCoverExportRequest(
  renderReq: AutopilotRenderRequest,
): AutopilotCoverExportRequest {
  const firstPhoto = renderReq.photoPath.split("|")[0] ?? "";
  return {
    pythonPath: renderReq.pythonPath,
    photoPath: firstPhoto,
    outDir: renderReq.outDir,
    outName: renderReq.outName,
    jobs: renderReq.jobs,
    fontFamily: renderReq.fontFamily,
    title: renderReq.title,
    speaker: renderReq.speaker,
    cycleSecs: renderReq.cycleSecs,
    introCard: renderReq.introCard,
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
