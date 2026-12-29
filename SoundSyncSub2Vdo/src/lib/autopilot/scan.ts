import { formatEpisodeTitle, type TitleRuleMode } from "../ambient/title";
import { fileStem } from "../ambient/types";
import type { ScannedMedia } from "../batch/queue";
import {
  getScheduleWallClockParts,
  normalizePosixRelPath,
  toRelativePosixPath,
} from "./schedule";
import { getSubfolderKey } from "./state";
import type { AutopilotItem } from "./types";

export const THAI_SHORT_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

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
 *
 * `item.title` applies VideoTab's `titleMode`/`titleDelimiter` so the queue
 * table, YouTube title, cover title, and in-video title all stay consistent
 * while the underlying file path (`relPath`) remains unchanged.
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

export interface ThaiDateParts {
  /** Day of month (1–31). */
  day: number;
  /** Month number (1–12). */
  month: number;
  /** Buddhist Era year (`yearAD + 543`, e.g. `2570` for `2027`). */
  yearBE: number;
}

/** Return the exact number of calendar days in `(yearAD, month 1–12)`. */
export function daysInMonth(yearAD: number, month: number): number {
  const safeMonth = Math.min(12, Math.max(1, Math.floor(month)));
  return new Date(Date.UTC(Math.floor(yearAD), safeMonth, 0)).getUTCDate();
}

/** Parse a `YYYY-MM-DD` date string into Thai Buddhist Era date parts. */
export function parseIsoDateToThaiParts(isoDate: string): ThaiDateParts | null {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const yearAD = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(yearAD, month)) {
    return null;
  }
  return { day, month, yearBE: yearAD + 543 };
}

/**
 * Convert Thai Buddhist Era date parts into a valid `YYYY-MM-DD` string,
 * clamping `day` to the target month's length (e.g. Feb 28/29).
 */
export function thaiPartsToIsoDate(parts: ThaiDateParts): string {
  const yearAD = Math.floor(parts.yearBE) - 543;
  const month = Math.min(12, Math.max(1, Math.floor(parts.month)));
  const maxDay = daysInMonth(yearAD, month);
  const day = Math.min(maxDay, Math.max(1, Math.floor(parts.day)));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${yearAD}-${pad(month)}-${pad(day)}`;
}

/**
 * Format a `YYYY-MM-DD` date, ISO timestamp, or `Date` as Thai Buddhist Era
 * short-month date (e.g. `"4 ม.ค. 2570"`).
 */
export function formatThaiDate(
  input?: string | Date,
  timezoneOffset?: string,
): string {
  if (!input) return "";
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return "";
    return `${input.getDate()} ${THAI_SHORT_MONTHS[input.getMonth()]} ${input.getFullYear() + 543}`;
  }
  const trimmed = input.trim();
  if (!trimmed) return "";

  const ymdParts = parseIsoDateToThaiParts(trimmed);
  if (ymdParts) {
    return `${ymdParts.day} ${THAI_SHORT_MONTHS[ymdParts.month - 1]} ${ymdParts.yearBE}`;
  }

  const wall = getScheduleWallClockParts(trimmed, timezoneOffset);
  if (!wall) return trimmed;
  return `${wall.day} ${THAI_SHORT_MONTHS[wall.month - 1]} ${wall.year + 543}`;
}

/**
 * Extract the last folder name from a Windows or POSIX path, ignoring trailing
 * slashes (e.g. `"C:\\Media\\Dhamma\\"` → `"Dhamma"`). Returns `""` when empty.
 */
export function getLeafFolderName(path: string): string {
  const cleaned = path.trim().replace(/[\\/]+$/, "");
  if (!cleaned) return "";
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || cleaned;
}

/**
 * Format an ISO-8601 timestamp into Thai Buddhist Era short-month date + time
 * (e.g. `"4 ม.ค. 2570 19:00"`). Returns `""` when missing.
 */
export function formatThaiDateTime(
  iso?: string,
  timezoneOffset?: string,
): string {
  if (!iso || !iso.trim()) return "";
  const wall = getScheduleWallClockParts(iso, timezoneOffset);
  if (!wall) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${wall.day} ${THAI_SHORT_MONTHS[wall.month - 1]} ${wall.year + 543} ${pad(wall.hour)}:${pad(wall.minute)}`;
}

export interface AutopilotNextSlotSummary {
  /** Next unfinished included item in queue order, or `null` if queue is done. */
  nextItem: AutopilotItem | null;
  /** Thai Buddhist Era formatted `publishAt` of `nextItem` (e.g. `"4 ม.ค. 2570 19:00"`). */
  nextPublishAtThai: string;
  /** Most recently scheduled `done` item that has a `publishAt`, or `null`. */
  lastDoneItem: AutopilotItem | null;
  /** Thai Buddhist Era formatted date of `lastDoneItem.publishAt` (e.g. `"3 ม.ค. 2570"`). */
  lastDoneDateThai: string;
  /** Thai Buddhist Era formatted date-time of `lastDoneItem.publishAt`. */
  lastDoneDateTimeThai: string;
}

/**
 * Summarize the next scheduled queue item and the latest completed item's
 * publish date for the Schedule card's continuation banner.
 */
export function summarizeNextScheduledSlot(
  items: readonly AutopilotItem[],
  timezoneOffset?: string,
): AutopilotNextSlotSummary {
  const nextItem =
    items.find(
      (it) => it.included && it.status !== "done" && it.status !== "skipped",
    ) ?? null;

  let lastDoneItem: AutopilotItem | null = null;
  let lastDoneMs = Number.NEGATIVE_INFINITY;
  for (const it of items) {
    if (it.status !== "done" || !it.publishAt) continue;
    const ms = Date.parse(it.publishAt);
    if (Number.isNaN(ms)) continue;
    if (ms >= lastDoneMs) {
      lastDoneMs = ms;
      lastDoneItem = it;
    }
  }

  return {
    nextItem,
    nextPublishAtThai: nextItem?.publishAt
      ? formatThaiDateTime(nextItem.publishAt, timezoneOffset)
      : "",
    lastDoneItem,
    lastDoneDateThai: lastDoneItem?.publishAt
      ? formatThaiDate(lastDoneItem.publishAt, timezoneOffset)
      : "",
    lastDoneDateTimeThai: lastDoneItem?.publishAt
      ? formatThaiDateTime(lastDoneItem.publishAt, timezoneOffset)
      : "",
  };
}
