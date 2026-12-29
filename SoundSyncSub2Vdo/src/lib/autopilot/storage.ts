import { invoke } from "@tauri-apps/api/core";
import { pathExists, readTextFile, saveTextFile } from "../audio/tauri";
import type { StorageLike } from "../storage/migrate";
import { joinRootAndRelPath } from "./schedule";
import { parseAutopilotState } from "./state";
import {
  AUTOPILOT_HOST_ID_STORAGE_KEY,
  AUTOPILOT_STATE_FILENAME,
  type AutopilotState,
} from "./types";

export const AUTOPILOT_LAST_FOLDER_KEY =
  "soundsyncsub2vdo.autopilot-last-folder";

export const AUTOPILOT_OUTPUT_DIR_KEY =
  "soundsyncsub2vdo.autopilot-output-dir";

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
