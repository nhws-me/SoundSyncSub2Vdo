import type {
  AutopilotItem,
  AutopilotItemStatus,
  AutopilotScheduleConfig,
} from "./types";

const SCHEDULE_ELIGIBLE_STATUSES = new Set<AutopilotItemStatus>([
  "pending",
  "rendering",
  "rendered",
  "uploading",
  "failed",
]);

/**
 * Return true when `input` is a Windows drive path (`D:\...` / `D:/...`),
 * UNC path (`\\server\share\...` / `//server/share/...`), or POSIX root path (`/...`).
 */
export function isAbsolutePath(input: string): boolean {
  const s = input.trim();
  if (!s) return false;
  return (
    /^[A-Za-z]:[\\/]/.test(s) ||
    /^(\\\\|\/\/)[^\\/]+/.test(s) ||
    /^\/[^/]/.test(s)
  );
}

/**
 * Normalize any Windows/POSIX path into a clean POSIX relative path
 * (forward slashes, no leading `./` or `/`, no duplicate or trailing slashes).
 */
export function normalizePosixRelPath(input: string): string {
  return input
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

/**
 * Normalize a stored Autopilot output path: preserves absolute paths (for
 * local output folders outside the OneDrive root) in POSIX form while
 * normalizing relative paths with `normalizePosixRelPath`.
 */
export function normalizeAutopilotOutputPath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (isAbsolutePath(trimmed)) {
    const slashes = trimmed.replace(/\\/g, "/");
    if (slashes.startsWith("//")) {
      const rest = slashes.slice(2).replace(/\/+/g, "/").replace(/\/+$/, "");
      return `//${rest}`;
    }
    if (slashes.startsWith("/")) {
      const rest = slashes.slice(1).replace(/\/+/g, "/").replace(/\/+$/, "");
      return `/${rest}`;
    }
    return slashes.replace(/\/+/g, "/").replace(/\/+$/, "");
  }
  return normalizePosixRelPath(trimmed);
}

/**
 * Convert an absolute file path inside `rootDir` into a POSIX relative path.
 * Case-insensitive prefix matching handles Windows drive-letter casing differences.
 * If `fullPath` is an absolute path outside `rootDir`, preserves it as a clean
 * absolute POSIX path (e.g. `D:/Videos/EP.001.mp4` or `/tmp/videos/EP.001.mp4`).
 */
export function toRelativePosixPath(rootDir: string, fullPath: string): string {
  const normRoot = rootDir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  const normFull = fullPath.trim().replace(/\\/g, "/");
  if (!normRoot) return normalizeAutopilotOutputPath(normFull);

  const rootLower = normRoot.toLowerCase();
  const fullLower = normFull.toLowerCase();
  if (fullLower === rootLower) return "";
  if (fullLower.startsWith(`${rootLower}/`)) {
    return normalizePosixRelPath(normFull.slice(normRoot.length + 1));
  }
  return normalizeAutopilotOutputPath(normFull);
}

/**
 * Join a platform root directory with a POSIX relative path, preserving
 * backslashes for Windows root paths.
 * When `relPath` is already an absolute path (e.g. an output `.mp4` saved to a
 * local drive outside OneDrive), returns it formatted for its platform without
 * prefixing `rootDir`.
 */
export function joinRootAndRelPath(rootDir: string, relPath: string): string {
  const rawRel = relPath.trim();
  if (isAbsolutePath(rawRel)) {
    const norm = normalizeAutopilotOutputPath(rawRel);
    if (/^[A-Za-z]:\//.test(norm) || norm.startsWith("//")) {
      return norm.replace(/\//g, "\\");
    }
    return norm;
  }

  const cleanRoot = rootDir.trim().replace(/[\\/]+$/, "");
  const cleanRel = normalizePosixRelPath(rawRel);
  if (!cleanRoot) return cleanRel;
  if (!cleanRel) return cleanRoot;
  const useBackslash = cleanRoot.includes("\\") || /^[A-Za-z]:$/.test(cleanRoot);
  const sep = useBackslash ? "\\" : "/";
  const formattedRel = useBackslash ? cleanRel.replace(/\//g, "\\") : cleanRel;
  return `${cleanRoot}${sep}${formattedRel}`;
}

interface NaturalToken {
  isNum: boolean;
  text: string;
  num?: bigint;
}

function tokenizeNatural(value: string): NaturalToken[] {
  const parts = value.match(/\d+|\D+/g);
  if (!parts) return [];
  return parts.map((part) => {
    if (/^\d+$/.test(part)) {
      return { isNum: true, text: part, num: BigInt(part) };
    }
    return { isNum: false, text: part.toLowerCase() };
  });
}

/**
 * Natural numeric comparator so folder/episode names sort in human order:
 * `"001-100"` -> `"101-200"` -> `"1001-1100"` and `"EP.2"` -> `"EP.10"`.
 */
export function naturalCompare(a: string, b: string): number {
  const ta = tokenizeNatural(a);
  const tb = tokenizeNatural(b);
  const len = Math.min(ta.length, tb.length);

  for (let i = 0; i < len; i++) {
    const ca = ta[i];
    const cb = tb[i];
    if (ca.isNum && cb.isNum) {
      if (ca.num! < cb.num!) return -1;
      if (ca.num! > cb.num!) return 1;
      // Same numeric value: prefer shorter representation (e.g. "1" before "01")
      if (ca.text.length !== cb.text.length) {
        return ca.text.length - cb.text.length;
      }
      continue;
    }
    if (ca.text < cb.text) return -1;
    if (ca.text > cb.text) return 1;
  }

  if (ta.length !== tb.length) return ta.length - tb.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Return a new array sorted by `naturalCompare` on the extracted key. */
export function sortByNaturalPath<T>(
  items: readonly T[],
  getKey: (item: T) => string,
): T[] {
  return [...items].sort((a, b) => naturalCompare(getKey(a), getKey(b)));
}

/**
 * Parse an explicit UTC offset string like `"+07:00"`, `"-05:30"`, `"+0700"`,
 * or `"Z"` into minutes east of UTC. Returns `null` when invalid or empty.
 */
export function parseTimezoneOffsetMinutes(offset?: string): number | null {
  if (!offset) return null;
  const trimmed = offset.trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed === "Z" || trimmed === "UTC") return 0;

  const match = trimmed.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59) return null;
  return sign * (hours * 60 + minutes);
}

/**
 * Validate, deduplicate, and sort daily publish times (`"HH:mm"`).
 * Falls back to `["19:00"]` when no valid times are provided.
 */
export function normalizeScheduleTimes(times: readonly string[]): string[] {
  const valid = new Set<string>();
  for (const raw of times) {
    const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) continue;
    valid.add(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  }
  if (valid.size === 0) return ["19:00"];
  return [...valid].sort();
}

/**
 * Compute an ISO-8601 UTC `publishAt` timestamp for a given 0-based queue slot.
 * Default schedule is 1 clip/day at `19:00` local time (or explicit `timezoneOffset`).
 */
export function computePublishAt(
  config: AutopilotScheduleConfig,
  slotIndex: number,
): string | undefined {
  const dateMatch = config.startDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return undefined;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const times = normalizeScheduleTimes(config.times);
  const safeSlot = Math.max(0, Math.floor(slotIndex));
  const intervalDays = Math.max(1, Math.floor(config.intervalDays || 1));

  const dayStep = Math.floor(safeSlot / times.length);
  const timeSlot = times[safeSlot % times.length];
  const [hourStr, minStr] = timeSlot.split(":");
  const hour = Number(hourStr);
  const minute = Number(minStr);

  // Calendar check using UTC to avoid DST shifts on day addition.
  const baseCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    baseCheck.getUTCFullYear() !== year ||
    baseCheck.getUTCMonth() !== month - 1 ||
    baseCheck.getUTCDate() !== day
  ) {
    return undefined;
  }

  const targetUtcWallMs = Date.UTC(
    year,
    month - 1,
    day + dayStep * intervalDays,
    hour,
    minute,
    0,
    0,
  );

  const explicitOffset = parseTimezoneOffsetMinutes(config.timezoneOffset);
  if (explicitOffset !== null) {
    return new Date(targetUtcWallMs - explicitOffset * 60 * 1000).toISOString();
  }

  // Fallback to the host machine's local timezone offset for the target date.
  const localDate = new Date(
    year,
    month - 1,
    day + dayStep * intervalDays,
    hour,
    minute,
    0,
    0,
  );
  if (Number.isNaN(localDate.getTime())) return undefined;
  return localDate.toISOString();
}

export interface AssignScheduleOptions {
  /** Starting slot index (default `0`). */
  startIndex?: number;
  /** When true, keep already-assigned `publishAt` values on eligible items. */
  preserveExisting?: boolean;
}

/**
 * Assign sequential `publishAt` timestamps to included, non-terminal items.
 * Completed (`done`), `skipped`, and excluded items are left untouched.
 */
export function assignPublishSchedule(
  items: readonly AutopilotItem[],
  config: AutopilotScheduleConfig,
  options?: AssignScheduleOptions,
): AutopilotItem[] {
  const preserveExisting = options?.preserveExisting ?? false;
  let slot = Math.max(0, Math.floor(options?.startIndex ?? 0));

  return items.map((item) => {
    if (!item.included || !SCHEDULE_ELIGIBLE_STATUSES.has(item.status)) {
      return item;
    }
    if (preserveExisting && item.publishAt) {
      return item;
    }
    const publishAt = computePublishAt(config, slot);
    if (!publishAt) return item;
    slot++;
    return { ...item, publishAt };
  });
}

/**
 * Extract local (or explicit `timezoneOffset`) wall-clock date/time components
 * from an ISO-8601 timestamp.
 */
export function getScheduleWallClockParts(
  iso: string,
  timezoneOffset?: string,
): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const explicitOffset = parseTimezoneOffsetMinutes(timezoneOffset);
  if (explicitOffset !== null) {
    const shifted = new Date(ms + explicitOffset * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
    };
  }
  const local = new Date(ms);
  return {
    year: local.getFullYear(),
    month: local.getMonth() + 1,
    day: local.getDate(),
    hour: local.getHours(),
    minute: local.getMinutes(),
  };
}

function formatYmd(year: number, month: number, day: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

function addDaysYmd(year: number, month: number, day: number, deltaDays: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Advance `schedule.startDate` to the next publish slot's calendar date after
 * an episode finishes uploading, so re-clicking "คำนวณเวลาให้คิว" never
 * duplicates an already-uploaded publish date.
 * Never moves `startDate` backwards.
 */
export function advanceScheduleStartDate(
  config: AutopilotScheduleConfig,
  uploadedPublishAt?: string,
  remainingItems?: readonly AutopilotItem[],
): AutopilotScheduleConfig {
  if (!uploadedPublishAt) return config;
  const uploadedMs = Date.parse(uploadedPublishAt);
  if (Number.isNaN(uploadedMs)) return config;

  let nextDateYmd: string | null = null;

  // Prefer the earliest remaining unfinished included item's scheduled date after the uploaded slot.
  if (remainingItems && remainingItems.length > 0) {
    let earliestMs = Number.POSITIVE_INFINITY;
    let earliestIso: string | null = null;
    for (const it of remainingItems) {
      if (!it.included || !SCHEDULE_ELIGIBLE_STATUSES.has(it.status) || !it.publishAt) {
        continue;
      }
      const ms = Date.parse(it.publishAt);
      if (!Number.isNaN(ms) && ms > uploadedMs && ms < earliestMs) {
        earliestMs = ms;
        earliestIso = it.publishAt;
      }
    }
    if (earliestIso) {
      const parts = getScheduleWallClockParts(earliestIso, config.timezoneOffset);
      if (parts) {
        nextDateYmd = formatYmd(parts.year, parts.month, parts.day);
      }
    }
  }

  // Fallback when no later remaining item has a publishAt: compute next slot date from uploadedPublishAt.
  if (!nextDateYmd) {
    const parts = getScheduleWallClockParts(uploadedPublishAt, config.timezoneOffset);
    if (!parts) return config;
    const times = normalizeScheduleTimes(config.times);
    const uploadedHm = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
    const hasLaterSlotSameDay = times.some((t) => t > uploadedHm);
    const intervalDays = Math.max(1, Math.floor(config.intervalDays || 1));
    nextDateYmd = hasLaterSlotSameDay
      ? formatYmd(parts.year, parts.month, parts.day)
      : addDaysYmd(parts.year, parts.month, parts.day, intervalDays);
  }

  const currentStart = config.startDate.trim();
  if (currentStart && /^\d{4}-\d{2}-\d{2}$/.test(currentStart) && nextDateYmd <= currentStart) {
    return config;
  }

  return {
    ...config,
    startDate: nextDateYmd,
  };
}

/**
 * Detect YouTube Data API quota/upload-limit errors that should auto-pause
 * the Autopilot queue instead of burning through subsequent items.
 */
export function isYouTubeQuotaError(message: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes("quotaexceeded") ||
    lower.includes("quota exceeded") ||
    lower.includes("dailylimitexceeded") ||
    lower.includes("uploadlimitexceeded") ||
    lower.includes("userratelimitexceeded") ||
    lower.includes("ratelimitexceeded") ||
    lower.includes("the request cannot be completed because you have exceeded your") ||
    lower.includes("exceeded the number of videos") ||
    lower.includes("โควต้า") ||
    lower.includes("โควตา")
  );
}
