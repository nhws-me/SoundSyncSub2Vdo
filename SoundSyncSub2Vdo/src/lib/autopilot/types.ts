import type { YouTubePrivacyStatus } from "../youtube/prefs";

export const AUTOPILOT_STATE_VERSION = 1 as const;
export const AUTOPILOT_STATE_FILENAME = "autopilot-state.json";
export const AUTOPILOT_HOST_ID_STORAGE_KEY = "soundsyncsub2vdo.autopilot-host-id";

/** Heartbeat refresh interval while Autopilot is actively running (30s). */
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30 * 1000;

/** A lock whose heartbeat is older than this is treated as stale (2m). */
export const DEFAULT_LOCK_STALE_MS = 2 * 60 * 1000;

export type AutopilotItemStatus =
  | "pending"
  | "rendering"
  | "rendered"
  | "uploading"
  | "done"
  | "failed"
  | "skipped";

export interface AutopilotScheduleConfig {
  /** Local start date in `YYYY-MM-DD` format (e.g. `"2027-01-03"`). */
  startDate: string;
  /** Daily publish times in `HH:mm` format (default `["19:00"]`). */
  times: string[];
  /** Number of days between publish batches (`1` = every day, `2` = every 2 days). */
  intervalDays: number;
  /** Optional explicit UTC offset like `"+07:00"` or `"Z"`. Uses local machine offset when omitted. */
  timezoneOffset?: string;
}

export interface AutopilotYouTubeConfig {
  privacyStatus: YouTubePrivacyStatus;
  categoryId: string;
  playlistId: string;
  tags: string;
  descriptionPrefix: string;
  autoThumbnail: boolean;
  defaultLanguage: string;
  madeForKids: boolean;
}

export interface AutopilotHostLock {
  /** Stable identifier of the PC currently running Autopilot. */
  activeHost: string;
  /** Unique run session ID to distinguish concurrent tabs/windows on the same PC. */
  sessionId: string;
  /** ISO-8601 UTC timestamp when this run acquired the lock. */
  startedAt: string;
  /** ISO-8601 UTC timestamp of the most recent heartbeat update. */
  heartbeatAt: string;
}

export interface AutopilotItem {
  /** POSIX-normalized relative path from project root (e.g. `"001-100/EP.001 title.mp3"`). */
  relPath: string;
  /** POSIX-normalized relative path to sibling `.srt` file. */
  srtRelPath: string;
  /** Optional POSIX-normalized relative path to sibling `.txt` description file. */
  txtRelPath?: string;
  /** Optional POSIX-normalized relative path to rendered `.mp4` file. */
  outputRelPath?: string;
  /** Display / YouTube title for this episode. */
  title: string;
  /** Whether this item is selected to be processed by Autopilot. */
  included: boolean;
  status: AutopilotItemStatus;
  /** ISO-8601 UTC scheduled publish timestamp for YouTube. */
  publishAt?: string;
  videoId?: string;
  youtubeUrl?: string;
  error?: string;
  /** ISO-8601 UTC timestamp of the last state transition for this item. */
  updatedAt: string;
  sizeBytes?: number;
  isCloudOnly?: boolean;
}

export interface AutopilotState {
  version: typeof AUTOPILOT_STATE_VERSION;
  updatedAt: string;
  recursive: boolean;
  /** Default false so rendered `.mp4` files are kept (e.g. for Spotify Podcast). */
  deleteMp4AfterUpload: boolean;
  schedule: AutopilotScheduleConfig;
  youtube: AutopilotYouTubeConfig;
  lock: AutopilotHostLock | null;
  items: AutopilotItem[];
}

export interface AutopilotSummary {
  total: number;
  included: number;
  pending: number;
  rendering: number;
  rendered: number;
  uploading: number;
  done: number;
  failed: number;
  skipped: number;
}

export type AutopilotLockState = "unlocked" | "owned" | "other-active" | "stale";

export interface AutopilotLockCheck {
  state: AutopilotLockState;
  /** True when another host/session holds a fresh (non-stale) heartbeat lock. */
  isLockedByOther: boolean;
  isStale: boolean;
  lock: AutopilotHostLock | null;
  ageMs: number;
}

export const DEFAULT_AUTOPILOT_SCHEDULE: AutopilotScheduleConfig = {
  startDate: "",
  times: ["19:00"],
  intervalDays: 1,
};

export const DEFAULT_AUTOPILOT_YOUTUBE_CONFIG: AutopilotYouTubeConfig = {
  privacyStatus: "private",
  categoryId: "22",
  playlistId: "",
  tags: "ธรรมะ, เคสสตั๊ดดี้",
  descriptionPrefix: "",
  autoThumbnail: true,
  defaultLanguage: "th",
  madeForKids: false,
};

export function createEmptyAutopilotState(
  nowIso: string = new Date().toISOString(),
): AutopilotState {
  return {
    version: AUTOPILOT_STATE_VERSION,
    updatedAt: nowIso,
    recursive: true,
    deleteMp4AfterUpload: false,
    schedule: {
      ...DEFAULT_AUTOPILOT_SCHEDULE,
      times: [...DEFAULT_AUTOPILOT_SCHEDULE.times],
    },
    youtube: { ...DEFAULT_AUTOPILOT_YOUTUBE_CONFIG },
    lock: null,
    items: [],
  };
}
