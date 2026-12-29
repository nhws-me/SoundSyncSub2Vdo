import { formatEpisodeTitle, type TitleRuleMode } from "../ambient/title";
import { fileStem } from "../ambient/types";
import type { ScannedMedia } from "../batch/queue";
import { normalizePosixRelPath, toRelativePosixPath } from "./schedule";
import { getSubfolderKey } from "./state";
import type { AutopilotItem } from "./types";

export interface ScannedMediaToItemsOptions {
  folderPath: string;
  titleMode?: TitleRuleMode;
  titleDelimiter?: string;
  nowIso?: string;
}

/**
 * Convert `scan_video_folder` results into portable `AutopilotItem[]` using
 * POSIX relative paths. Only media files that have a matching sibling `.srt`
 * are included (matching the Autopilot pipeline requirement).
 */
export function scannedMediaToAutopilotItems(
  media: readonly ScannedMedia[],
  options: ScannedMediaToItemsOptions,
): AutopilotItem[] {
  const {
    folderPath,
    titleMode = "full",
    titleDelimiter = "",
    nowIso = new Date().toISOString(),
  } = options;

  const items: AutopilotItem[] = [];
  for (const m of media) {
    if (!m.hasSrt || !m.srtPath) continue;
    const relPath = toRelativePosixPath(folderPath, m.path);
    const srtRelPath = toRelativePosixPath(folderPath, m.srtPath);
    if (!relPath || !srtRelPath) continue;

    const txtRelPath =
      m.hasTxt && m.txtPath
        ? toRelativePosixPath(folderPath, m.txtPath)
        : undefined;
    const stem = fileStem(m.path);
    const title = formatEpisodeTitle(stem, titleMode, titleDelimiter) || stem;

    items.push({
      relPath,
      srtRelPath,
      txtRelPath: txtRelPath || undefined,
      title,
      included: true,
      status: "pending",
      updatedAt: nowIso,
      sizeBytes: m.sizeBytes,
      isCloudOnly: m.isCloudOnly,
    });
  }
  return items;
}

/**
 * Reorder an item one step up (`-1`) or down (`+1`) inside the queue list.
 * Returns a new array; unchanged when already at the edge or not found.
 */
export function moveAutopilotItem(
  items: readonly AutopilotItem[],
  relPath: string,
  direction: -1 | 1,
): AutopilotItem[] {
  const norm = normalizePosixRelPath(relPath);
  const idx = items.findIndex((it) => normalizePosixRelPath(it.relPath) === norm);
  if (idx === -1) return [...items];
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}

/** Toggle `included` for every item inside a subfolder (including nested). */
export function setSubfolderIncluded(
  items: readonly AutopilotItem[],
  subfolderKey: string,
  included: boolean,
): AutopilotItem[] {
  const normFolder = normalizePosixRelPath(subfolderKey);
  return items.map((item) => {
    const key = getSubfolderKey(item.relPath);
    const match =
      normFolder === ""
        ? key === ""
        : key === normFolder || key.startsWith(`${normFolder}/`);
    if (!match || item.included === included) return item;
    return { ...item, included };
  });
}

export interface AutopilotSubfolderGroup {
  key: string;
  total: number;
  included: number;
  done: number;
  pending: number;
  failed: number;
}

/** Compute per-subfolder summaries for filter/bulk-action chips. */
export function groupSubfolders(
  items: readonly AutopilotItem[],
): AutopilotSubfolderGroup[] {
  const map = new Map<string, AutopilotSubfolderGroup>();
  for (const item of items) {
    const key = getSubfolderKey(item.relPath);
    let group = map.get(key);
    if (!group) {
      group = { key, total: 0, included: 0, done: 0, pending: 0, failed: 0 };
      map.set(key, group);
    }
    group.total++;
    if (item.included) group.included++;
    if (item.status === "done") group.done++;
    else if (item.status === "failed") group.failed++;
    else if (item.status !== "skipped") group.pending++;
  }
  return [...map.values()];
}

/** Return the count of included items that still need processing. */
export function countUnfinishedIncluded(
  items: readonly AutopilotItem[],
): number {
  let count = 0;
  for (const item of items) {
    if (!item.included) continue;
    if (item.status !== "done" && item.status !== "skipped") count++;
  }
  return count;
}

/**
 * Format an ISO-8601 `publishAt` timestamp into a short readable local string
 * (`YYYY-MM-DD HH:mm`). Returns `""` when missing or invalid.
 */
export function formatPublishAtLocal(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Return today's (or +N days) local date formatted as `YYYY-MM-DD`. */
export function formatLocalDateInput(offsetDays = 1, base = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
