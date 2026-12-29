import { invoke } from "@tauri-apps/api/core";
import { pathExists, readTextFile, saveTextFile } from "../audio/tauri";
import type { StorageLike } from "../storage/migrate";
import { joinRootAndRelPath, normalizeScheduleTimes } from "./schedule";
import { parseAutopilotState } from "./state";
import {
  AUTOPILOT_HOST_ID_STORAGE_KEY,
  AUTOPILOT_STATE_FILENAME,
  DEFAULT_AUTOPILOT_SCHEDULE,
  DEFAULT_AUTOPILOT_YOUTUBE_CONFIG,
  type AutopilotScheduleConfig,
  type AutopilotState,
  type AutopilotYouTubeConfig,
} from "./types";

export const AUTOPILOT_LAST_FOLDER_KEY =
  "soundsyncsub2vdo.autopilot-last-folder";

export const AUTOPILOT_OUTPUT_DIR_KEY =
  "soundsyncsub2vdo.autopilot-output-dir";

export const AUTOPILOT_DEFAULTS_KEY =
  "soundsyncsub2vdo.autopilot-defaults";

/**
 * Cross-project Autopilot defaults remembered in `localStorage` (T-168).
 * Applied only when opening a **new** folder that has no `autopilot-state.json`.
 */
export interface AutopilotRememberedDefaults {
  youtube: Pick<
    AutopilotYouTubeConfig,
    | "descriptionPrefix"
    | "tags"
    | "playlistId"
    | "privacyStatus"
    | "autoThumbnail"
  >;
  schedule: Pick<
    AutopilotScheduleConfig,
    "times" | "intervalDays" | "timezoneOffset"
  >;
  deleteMp4AfterUpload: boolean;
}

export interface AutopilotFileOps {
  exists: (path: string) => Promise<boolean>;
  readText: (path: string) => Promise<string>;
  writeText: (path: string, contents: string) => Promise<void>;
  deleteFile: (path: string) => Promise<boolean>;
}

export const defaultAutopilotFileOps: AutopilotFileOps = {
  exists: pathExists,
  readText: readTextFile,
  writeText: saveTextFile,
  deleteFile: (path: string) => invoke<boolean>("delete_file_if_exists", { path }),
};

/** Resolve `<folderPath>/autopilot-state.json` preserving platform separators. */
export function getAutopilotStatePath(folderPath: string): string {
  return joinRootAndRelPath(folderPath, AUTOPILOT_STATE_FILENAME);
}

/**
 * Load and validate `autopilot-state.json` from a project folder.
 * Returns `null` if the file does not exist or cannot be parsed.
 */
export async function loadAutopilotState(
  folderPath: string,
  ops: AutopilotFileOps = defaultAutopilotFileOps,
): Promise<AutopilotState | null> {
  const statePath = getAutopilotStatePath(folderPath);
  const exists = await ops.exists(statePath);
  if (!exists) return null;
  const raw = await ops.readText(statePath);
  return parseAutopilotState(raw);
}

/**
 * Persist `autopilot-state.json` safely using existing Tauri file commands.
 *
 * Rust currently exposes `save_text_file`/`read_text_file`/`delete_file_if_exists`
 * (without an OS-level `rename` command). To guard against partial writes without
 * modifying Rust, we stage to a temporary sibling file, read it back to verify
 * valid JSON, write the final file, and remove the temp file.
 */
export async function saveAutopilotState(
  folderPath: string,
  state: AutopilotState,
  ops: AutopilotFileOps = defaultAutopilotFileOps,
): Promise<string> {
  const statePath = getAutopilotStatePath(folderPath);
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpPath = `${statePath}.tmp.${nonce}`;
  const payload = JSON.stringify(
    {
      ...state,
      updatedAt: new Date().toISOString(),
    },
    null,
    2,
  );

  await ops.writeText(tmpPath, payload);
  try {
    const verification = await ops.readText(tmpPath);
    JSON.parse(verification);
    await ops.writeText(statePath, verification);
  } finally {
    await ops.deleteFile(tmpPath).catch(() => false);
  }

  return statePath;
}

/**
 * Return a stable identifier for this PC stored in `localStorage` for
 * cross-PC OneDrive lock/heartbeat warnings.
 */
export function getOrCreateLocalHostId(
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): string {
  try {
    const existing = storage?.getItem(AUTOPILOT_HOST_ID_STORAGE_KEY)?.trim();
    if (existing) return existing;
  } catch {
    // ignore storage errors
  }

  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const hostId = `PC-${rand}`;
  try {
    storage?.setItem(AUTOPILOT_HOST_ID_STORAGE_KEY, hostId);
  } catch {
    // ignore storage errors
  }
  return hostId;
}

/** Read the last-used Autopilot (OneDrive) folder path from `localStorage`. */
export function loadLastAutopilotFolder(
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): string {
  try {
    return storage?.getItem(AUTOPILOT_LAST_FOLDER_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/** Persist the last-used Autopilot (OneDrive) folder path in `localStorage`. */
export function saveLastAutopilotFolder(
  folderPath: string,
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): void {
  try {
    const clean = folderPath.trim();
    if (clean) storage?.setItem(AUTOPILOT_LAST_FOLDER_KEY, clean);
    else storage?.removeItem(AUTOPILOT_LAST_FOLDER_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Read this PC's custom Autopilot local output folder from `localStorage`.
 * Stored per-machine only — never persisted into OneDrive's `autopilot-state.json`.
 */
export function loadAutopilotOutputDir(
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): string {
  try {
    return storage?.getItem(AUTOPILOT_OUTPUT_DIR_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/**
 * Persist this PC's custom Autopilot local output folder in `localStorage`.
 * Passing an empty string clears the override so Autopilot falls back to VideoTab's `videoOutDir`.
 */
export function saveAutopilotOutputDir(
  outputDir: string,
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): void {
  try {
    const clean = outputDir.trim();
    if (clean) storage?.setItem(AUTOPILOT_OUTPUT_DIR_KEY, clean);
    else storage?.removeItem(AUTOPILOT_OUTPUT_DIR_KEY);
  } catch {
    // ignore storage errors
  }
}

export type AutopilotDefaultsSource =
  | AutopilotRememberedDefaults
  | Pick<AutopilotState, "youtube" | "schedule" | "deleteMp4AfterUpload">;

/** Extract the persistable cross-project defaults slice from an AutopilotState or defaults object. */
export function extractAutopilotDefaults(
  state: AutopilotDefaultsSource,
): AutopilotRememberedDefaults {
  return {
    youtube: {
      descriptionPrefix: state.youtube.descriptionPrefix,
      tags: state.youtube.tags,
      playlistId: state.youtube.playlistId,
      privacyStatus: state.youtube.privacyStatus,
      autoThumbnail: state.youtube.autoThumbnail,
    },
    schedule: {
      times: normalizeScheduleTimes(state.schedule.times),
      intervalDays: Math.max(1, Math.floor(state.schedule.intervalDays || 1)),
      ...(state.schedule.timezoneOffset
        ? { timezoneOffset: state.schedule.timezoneOffset }
        : {}),
    },
    deleteMp4AfterUpload: Boolean(state.deleteMp4AfterUpload),
  };
}

/**
 * Load remembered cross-project Autopilot defaults from `localStorage`.
 * Returns `null` when nothing has been saved yet or the stored payload is invalid.
 */
export function loadAutopilotDefaults(
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): AutopilotRememberedDefaults | null {
  try {
    const raw = storage?.getItem(AUTOPILOT_DEFAULTS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const rawYt = (parsed.youtube ?? {}) as Record<string, unknown>;
    const rawSch = (parsed.schedule ?? {}) as Record<string, unknown>;

    const privacyStatus =
      rawYt.privacyStatus === "private" ||
      rawYt.privacyStatus === "unlisted" ||
      rawYt.privacyStatus === "public"
        ? rawYt.privacyStatus
        : DEFAULT_AUTOPILOT_YOUTUBE_CONFIG.privacyStatus;

    const rawTimes = Array.isArray(rawSch.times)
      ? rawSch.times.filter((t): t is string => typeof t === "string")
      : DEFAULT_AUTOPILOT_SCHEDULE.times;

    const intervalDays =
      typeof rawSch.intervalDays === "number" &&
      Number.isFinite(rawSch.intervalDays) &&
      rawSch.intervalDays >= 1
        ? Math.floor(rawSch.intervalDays)
        : DEFAULT_AUTOPILOT_SCHEDULE.intervalDays;

    const timezoneOffset =
      typeof rawSch.timezoneOffset === "string" && rawSch.timezoneOffset.trim()
        ? rawSch.timezoneOffset.trim()
        : undefined;

    return {
      youtube: {
        descriptionPrefix:
          typeof rawYt.descriptionPrefix === "string"
            ? rawYt.descriptionPrefix
            : DEFAULT_AUTOPILOT_YOUTUBE_CONFIG.descriptionPrefix,
        tags:
          typeof rawYt.tags === "string"
            ? rawYt.tags
            : DEFAULT_AUTOPILOT_YOUTUBE_CONFIG.tags,
        playlistId:
          typeof rawYt.playlistId === "string"
            ? rawYt.playlistId
            : DEFAULT_AUTOPILOT_YOUTUBE_CONFIG.playlistId,
        privacyStatus,
        autoThumbnail:
          typeof rawYt.autoThumbnail === "boolean"
            ? rawYt.autoThumbnail
            : DEFAULT_AUTOPILOT_YOUTUBE_CONFIG.autoThumbnail,
      },
      schedule: {
        times: normalizeScheduleTimes(rawTimes),
        intervalDays,
        ...(timezoneOffset ? { timezoneOffset } : {}),
      },
      deleteMp4AfterUpload:
        typeof parsed.deleteMp4AfterUpload === "boolean"
          ? parsed.deleteMp4AfterUpload
          : false,
    };
  } catch {
    return null;
  }
}

/**
 * Persist cross-project Autopilot defaults to `localStorage`.
 * Accepts either an `AutopilotRememberedDefaults` object or a full/partial `AutopilotState`.
 */
export function saveAutopilotDefaults(
  source:
    | AutopilotRememberedDefaults
    | Pick<AutopilotState, "youtube" | "schedule" | "deleteMp4AfterUpload">,
  storage: StorageLike | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): void {
  try {
    const normalized = extractAutopilotDefaults(source);
    storage?.setItem(AUTOPILOT_DEFAULTS_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

/**
 * Apply remembered cross-project defaults onto a fresh `AutopilotState`
 * (e.g. when opening a new folder without `autopilot-state.json`).
 * Preserves `startDate`, `items`, `lock`, and `recursive` from `state`.
 */
export function applyAutopilotDefaults(
  state: AutopilotState,
  defaults: AutopilotRememberedDefaults | null,
): AutopilotState {
  if (!defaults) return state;
  return {
    ...state,
    deleteMp4AfterUpload: defaults.deleteMp4AfterUpload,
    schedule: {
      ...state.schedule,
      times: [...defaults.schedule.times],
      intervalDays: defaults.schedule.intervalDays,
      ...(defaults.schedule.timezoneOffset !== undefined
        ? { timezoneOffset: defaults.schedule.timezoneOffset }
        : {}),
    },
    youtube: {
      ...state.youtube,
      descriptionPrefix: defaults.youtube.descriptionPrefix,
      tags: defaults.youtube.tags,
      playlistId: defaults.youtube.playlistId,
      privacyStatus: defaults.youtube.privacyStatus,
      autoThumbnail: defaults.youtube.autoThumbnail,
    },
  };
}
