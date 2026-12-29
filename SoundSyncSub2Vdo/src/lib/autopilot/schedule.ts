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
 * Convert an absolute file path inside `rootDir` into a POSIX relative path.
 * Case-insensitive prefix matching handles Windows drive-letter casing differences.
 */
export function toRelativePosixPath(rootDir: string, fullPath: string): string {
  const normRoot = rootDir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  const normFull = fullPath.trim().replace(/\\/g, "/");
  if (!normRoot) return normalizePosixRelPath(normFull);

  const rootLower = normRoot.toLowerCase();
  const fullLower = normFull.toLowerCase();
  if (fullLower === rootLower) return "";
  if (fullLower.startsWith(`${rootLower}/`)) {
    return normalizePosixRelPath(normFull.slice(normRoot.length + 1));
  }
  return normalizePosixRelPath(normFull);
}

/**
 * Join a platform root directory with a POSIX relative path, preserving
 * backslashes for Windows root paths.
 */
export function joinRootAndRelPath(rootDir: string, relPath: string): string {
  const cleanRoot = rootDir.trim().replace(/[\\/]+$/, "");
  const cleanRel = normalizePosixRelPath(relPath);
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
