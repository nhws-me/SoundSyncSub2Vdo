import {
  joinRootAndRelPath,
  naturalCompare,
  normalizeAutopilotOutputPath,
  normalizePosixRelPath,
} from "./schedule";
import {
  AUTOPILOT_STATE_VERSION,
  DEFAULT_AUTOPILOT_SCHEDULE,
  DEFAULT_AUTOPILOT_YOUTUBE_CONFIG,
  DEFAULT_LOCK_STALE_MS,
  type AutopilotHostLock,
  type AutopilotItem,
  type AutopilotItemStatus,
  type AutopilotLockCheck,
  type AutopilotState,
  type AutopilotSummary,
} from "./types";

const PROTECTED_STATUSES = new Set<AutopilotItemStatus>([
  "done",
  "rendered",
  "uploading",
]);

const VALID_STATUSES = new Set<AutopilotItemStatus>([
  "pending",
  "rendering",
  "rendered",
  "uploading",
  "done",
  "failed",
  "skipped",
]);

const ORPHAN_ACTIVE_STATUSES = new Set<AutopilotItemStatus>([
  "rendering",
  "uploading",
]);

export interface StaleRecoveryResult {
  items: AutopilotItem[];
  recoveredCount: number;
  recoveredToPending: number;
  recoveredToRendered: number;
}

/**
 * Reset orphaned `rendering` / `uploading` items when no local runner is active.
 * Items whose `outputRelPath` is in `existingOutputRelPaths` revert to `"rendered"`;
 * all other orphaned items revert to `"pending"`.
 */
export function recoverStaleAutopilotItems(
  items: readonly AutopilotItem[],
  existingOutputRelPaths: ReadonlySet<string> = new Set(),
  nowIso: string = new Date().toISOString(),
): StaleRecoveryResult {
  const normalizedExisting = new Set<string>();
  for (const p of existingOutputRelPaths) {
    const norm = normalizeAutopilotOutputPath(p);
    if (norm) normalizedExisting.add(norm.toLowerCase());
  }

  let recoveredCount = 0;
  let recoveredToPending = 0;
  let recoveredToRendered = 0;

  const nextItems = items.map((item) => {
    if (!ORPHAN_ACTIVE_STATUSES.has(item.status)) return item;
    const outputNorm = item.outputRelPath
      ? normalizeAutopilotOutputPath(item.outputRelPath)
      : "";
    const hasMp4 =
      Boolean(outputNorm) && normalizedExisting.has(outputNorm.toLowerCase());
    const nextStatus: AutopilotItemStatus = hasMp4 ? "rendered" : "pending";
    recoveredCount++;
    if (hasMp4) recoveredToRendered++;
    else recoveredToPending++;
    return {
      ...item,
      status: nextStatus,
      updatedAt: nowIso,
    };
  });

  return {
    items: nextItems,
    recoveredCount,
    recoveredToPending,
    recoveredToRendered,
  };
}

/**
 * Async wrapper around `recoverStaleAutopilotItems` that checks disk existence
 * for orphaned `rendering`/`uploading` items that have an `outputRelPath`.
 */
export async function recoverStaleAutopilotState(
  state: AutopilotState,
  folderPath: string,
  existsFn: (absPath: string) => Promise<boolean>,
  nowIso: string = new Date().toISOString(),
): Promise<{
  state: AutopilotState;
  recoveredCount: number;
  recoveredToPending: number;
  recoveredToRendered: number;
}> {
  const orphaned = state.items.filter((it) =>
    ORPHAN_ACTIVE_STATUSES.has(it.status),
  );
  if (orphaned.length === 0) {
    return {
      state,
      recoveredCount: 0,
      recoveredToPending: 0,
      recoveredToRendered: 0,
    };
  }

  const existingOutputs = new Set<string>();
  for (const item of orphaned) {
    if (!item.outputRelPath) continue;
    const absPath = joinRootAndRelPath(folderPath, item.outputRelPath);
    const exists = await existsFn(absPath).catch(() => false);
    if (exists) {
      existingOutputs.add(normalizeAutopilotOutputPath(item.outputRelPath));
    }
  }

  const result = recoverStaleAutopilotItems(state.items, existingOutputs, nowIso);
  if (result.recoveredCount === 0) {
    return { state, ...result };
  }

  return {
    state: {
      ...state,
      updatedAt: nowIso,
      items: result.items,
    },
    recoveredCount: result.recoveredCount,
    recoveredToPending: result.recoveredToPending,
    recoveredToRendered: result.recoveredToRendered,
  };
}

/** Return the POSIX parent folder path for a relative file path, or `""` for root files. */
export function getSubfolderKey(relPath: string): string {
  const norm = normalizePosixRelPath(relPath);
  const slashIdx = norm.lastIndexOf("/");
  return slashIdx === -1 ? "" : norm.slice(0, slashIdx);
}

export interface MergeScannedOptions {
  /** Sort merged items using Natural Numeric Sort (default `true`). */
  sort?: boolean;
  /** Timestamp applied when adding new items. */
  nowIso?: string;
}

/**
 * Merge newly scanned folder entries into an existing Autopilot state list.
 * Existing `done`, `rendered`, and `uploading` items are never overwritten or
 * reset; existing items missing from the current scan are retained.
 */
export function mergeScannedItems(
  existing: readonly AutopilotItem[],
  scanned: readonly AutopilotItem[],
  options?: MergeScannedOptions,
): AutopilotItem[] {
  const shouldSort = options?.sort ?? true;
  const nowIso = options?.nowIso ?? new Date().toISOString();

  const byRelPath = new Map<string, AutopilotItem>();
  for (const item of existing) {
    const relPath = normalizePosixRelPath(item.relPath);
    if (!relPath) continue;
    byRelPath.set(relPath, {
      ...item,
      relPath,
      srtRelPath: normalizePosixRelPath(item.srtRelPath),
      txtRelPath: item.txtRelPath
        ? normalizePosixRelPath(item.txtRelPath)
        : undefined,
      outputRelPath: item.outputRelPath
        ? normalizeAutopilotOutputPath(item.outputRelPath)
        : undefined,
    });
  }

  for (const incoming of scanned) {
    const relPath = normalizePosixRelPath(incoming.relPath);
    if (!relPath) continue;

    const incomingSrt = normalizePosixRelPath(incoming.srtRelPath);
    const incomingTxt = incoming.txtRelPath
      ? normalizePosixRelPath(incoming.txtRelPath)
      : undefined;
    const incomingOutput = incoming.outputRelPath
      ? normalizeAutopilotOutputPath(incoming.outputRelPath)
      : undefined;

    const prev = byRelPath.get(relPath);
    if (!prev) {
      byRelPath.set(relPath, {
        ...incoming,
        relPath,
        srtRelPath: incomingSrt,
        txtRelPath: incomingTxt,
        outputRelPath: incomingOutput,
        updatedAt: incoming.updatedAt || nowIso,
      });
      continue;
    }

    if (PROTECTED_STATUSES.has(prev.status)) {
      // Never overwrite status, output path, title, schedule, or YouTube IDs.
      byRelPath.set(relPath, {
        ...prev,
        srtRelPath: prev.srtRelPath || incomingSrt,
        txtRelPath: prev.txtRelPath ?? incomingTxt,
        outputRelPath: prev.outputRelPath ?? incomingOutput,
        sizeBytes: incoming.sizeBytes ?? prev.sizeBytes,
        isCloudOnly: incoming.isCloudOnly ?? prev.isCloudOnly,
      });
      continue;
    }

    byRelPath.set(relPath, {
      ...prev,
      srtRelPath: incomingSrt || prev.srtRelPath,
      txtRelPath: incomingTxt ?? prev.txtRelPath,
      outputRelPath: prev.outputRelPath ?? incomingOutput,
      sizeBytes: incoming.sizeBytes ?? prev.sizeBytes,
      isCloudOnly: incoming.isCloudOnly ?? prev.isCloudOnly,
    });
  }

  const merged = [...byRelPath.values()];
  if (!shouldSort) return merged;
  return merged.sort((a, b) => naturalCompare(a.relPath, b.relPath));
}

/**
 * Mark every item from the beginning of the list up to and including
 * `targetRelPath` as `done` (e.g. skip already-uploaded EP.001–EP.080).
 */
export function markItemsUpToRowAsDone(
  items: readonly AutopilotItem[],
  targetRelPath: string,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const target = normalizePosixRelPath(targetRelPath);
  const targetIdx = items.findIndex(
    (it) => normalizePosixRelPath(it.relPath) === target,
  );
  if (targetIdx === -1) return [...items];

  return items.map((item, idx) => {
    if (idx > targetIdx) return item;
    if (item.status === "done") return item;
    return {
      ...item,
      status: "done",
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

/**
 * Mark every item inside `subfolderRelPath` (including nested subfolders)
 * as `done` (e.g. mark entire `"000 - 2545"` folder as already uploaded).
 */
export function markSubfolderAsDone(
  items: readonly AutopilotItem[],
  subfolderRelPath: string,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const prefix = normalizePosixRelPath(subfolderRelPath);
  if (!prefix) return [...items];
  const folderPrefix = `${prefix}/`;

  return items.map((item) => {
    const rel = normalizePosixRelPath(item.relPath);
    if (!rel.startsWith(folderPrefix)) return item;
    if (item.status === "done") return item;
    return {
      ...item,
      status: "done",
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

export type AutopilotReuploadMode = "upload-only" | "rerender-and-upload";

/**
 * Reset a `done` Autopilot item so it runs again on the next start:
 * - `"upload-only"` -> status `"rendered"` (keeps existing `outputRelPath` / `.mp4`)
 * - `"rerender-and-upload"` -> status `"pending"` (clears `outputRelPath` so runner re-renders)
 * Always clears `videoId`, `youtubeUrl`, and `error`, sets `included = true`,
 * and preserves `publishAt`. Non-`done` items are returned unchanged.
 */
export function resetDoneItemForReupload(
  items: readonly AutopilotItem[],
  targetRelPath: string,
  mode: AutopilotReuploadMode,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const target = normalizePosixRelPath(targetRelPath);
  if (!target) return [...items];

  return items.map((item) => {
    if (normalizePosixRelPath(item.relPath) !== target) return item;
    if (item.status !== "done") return item;
    return {
      ...item,
      status: mode === "upload-only" ? "rendered" : "pending",
      outputRelPath:
        mode === "upload-only" ? item.outputRelPath : undefined,
      included: true,
      videoId: undefined,
      youtubeUrl: undefined,
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

/** Compute aggregate counts for display and resume banners. */
export function summarizeAutopilotItems(
  items: readonly AutopilotItem[],
): AutopilotSummary {
  const summary: AutopilotSummary = {
    total: items.length,
    included: 0,
    pending: 0,
    rendering: 0,
    rendered: 0,
    uploading: 0,
    done: 0,
    failed: 0,
    skipped: 0,
  };
  for (const item of items) {
    if (item.included) summary.included++;
    summary[item.status]++;
  }
  return summary;
}

/** Create a fresh host lock record when starting an Autopilot run. */
export function createHostLock(
  activeHost: string,
  sessionId: string,
  nowIso: string = new Date().toISOString(),
): AutopilotHostLock {
  return {
    activeHost: activeHost.trim() || "unknown-host",
    sessionId: sessionId.trim() || "default-session",
    startedAt: nowIso,
    heartbeatAt: nowIso,
  };
}

/** Refresh the heartbeat timestamp on an active lock. */
export function refreshHostLock(
  lock: AutopilotHostLock,
  nowIso: string = new Date().toISOString(),
): AutopilotHostLock {
  return {
    ...lock,
    heartbeatAt: nowIso,
  };
}

/**
 * Evaluate whether `autopilot-state.json`'s lock is free, owned by this PC,
 * actively held by another PC, or stale (safe to warn & take over).
 */
export function evaluateLockStatus(
  lock: AutopilotHostLock | null | undefined,
  currentHost: string,
  currentSessionId?: string,
  nowMs: number = Date.now(),
  staleAfterMs: number = DEFAULT_LOCK_STALE_MS,
): AutopilotLockCheck {
  if (!lock || !lock.activeHost) {
    return {
      state: "unlocked",
      isLockedByOther: false,
      isStale: false,
      lock: null,
      ageMs: 0,
    };
  }

  const heartbeatMs = Date.parse(lock.heartbeatAt);
  const ageMs = Number.isNaN(heartbeatMs)
    ? Number.POSITIVE_INFINITY
    : Math.max(0, nowMs - heartbeatMs);

  const sameHost = lock.activeHost === currentHost.trim();
  const sameSession = !currentSessionId || lock.sessionId === currentSessionId;
  if (sameHost && sameSession) {
    return {
      state: "owned",
      isLockedByOther: false,
      isStale: false,
      lock,
      ageMs,
    };
  }

  const isStale = !Number.isFinite(ageMs) || ageMs > staleAfterMs;
  if (isStale) {
    return {
      state: "stale",
      isLockedByOther: false,
      isStale: true,
      lock,
      ageMs,
    };
  }

  return {
    state: "other-active",
    isLockedByOther: true,
    isStale: false,
    lock,
    ageMs,
  };
}

function isValidStatus(value: unknown): value is AutopilotItemStatus {
  return typeof value === "string" && VALID_STATUSES.has(value as AutopilotItemStatus);
}

/**
 * Safely parse and normalize a raw `autopilot-state.json` string.
 * Returns `null` if JSON is malformed or missing required structure.
 */
export function parseAutopilotState(raw: string): AutopilotState | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const rawSchedule = (parsed.schedule ?? {}) as Record<string, unknown>;
    const rawYoutube = (parsed.youtube ?? {}) as Record<string, unknown>;
    const rawLock = parsed.lock as Record<string, unknown> | null | undefined;
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

    const items: AutopilotItem[] = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      if (typeof obj.relPath !== "string" || !obj.relPath.trim()) continue;
      items.push({
        relPath: normalizePosixRelPath(obj.relPath),
        srtRelPath:
          typeof obj.srtRelPath === "string"
            ? normalizePosixRelPath(obj.srtRelPath)
            : "",
        txtRelPath:
          typeof obj.txtRelPath === "string" && obj.txtRelPath.trim()
            ? normalizePosixRelPath(obj.txtRelPath)
            : undefined,
        outputRelPath:
          typeof obj.outputRelPath === "string" && obj.outputRelPath.trim()
            ? normalizeAutopilotOutputPath(obj.outputRelPath)
            : undefined,
        title: typeof obj.title === "string" ? obj.title : "",
        included: typeof obj.included === "boolean" ? obj.included : true,
        status: isValidStatus(obj.status) ? obj.status : "pending",
        publishAt: typeof obj.publishAt === "string" ? obj.publishAt : undefined,
        videoId: typeof obj.videoId === "string" ? obj.videoId : undefined,
        youtubeUrl:
          typeof obj.youtubeUrl === "string" ? obj.youtubeUrl : undefined,
        error: typeof obj.error === "string" ? obj.error : undefined,
        updatedAt:
          typeof obj.updatedAt === "string"
            ? obj.updatedAt
            : new Date().toISOString(),
        sizeBytes: typeof obj.sizeBytes === "number" ? obj.sizeBytes : undefined,
        isCloudOnly:
          typeof obj.isCloudOnly === "boolean" ? obj.isCloudOnly : undefined,
      });
    }

    const lock: AutopilotHostLock | null =
      rawLock &&
      typeof rawLock === "object" &&
      typeof rawLock.activeHost === "string" &&
      typeof rawLock.heartbeatAt === "string"
        ? {
            activeHost: rawLock.activeHost,
            sessionId:
              typeof rawLock.sessionId === "string"
                ? rawLock.sessionId
                : "default-session",
            startedAt:
              typeof rawLock.startedAt === "string"
                ? rawLock.startedAt
                : rawLock.heartbeatAt,
            heartbeatAt: rawLock.heartbeatAt,
          }
        : null;

    return {
      version: AUTOPILOT_STATE_VERSION,
      updatedAt:
        typeof parsed.updatedAt === "string"
          ? parsed.updatedAt
          : new Date().toISOString(),
      recursive:
        typeof parsed.recursive === "boolean" ? parsed.recursive : true,
      deleteMp4AfterUpload:
        typeof parsed.deleteMp4AfterUpload === "boolean"
          ? parsed.deleteMp4AfterUpload
          : false,
      schedule: {
        startDate:
          typeof rawSchedule.startDate === "string"
            ? rawSchedule.startDate
            : DEFAULT_AUTOPILOT_SCHEDULE.startDate,
        times: Array.isArray(rawSchedule.times)
          ? rawSchedule.times.filter((t): t is string => typeof t === "string")
          : [...DEFAULT_AUTOPILOT_SCHEDULE.times],
        intervalDays:
          typeof rawSchedule.intervalDays === "number" &&
          rawSchedule.intervalDays >= 1
            ? rawSchedule.intervalDays
            : DEFAULT_AUTOPILOT_SCHEDULE.intervalDays,
        timezoneOffset:
          typeof rawSchedule.timezoneOffset === "string"
            ? rawSchedule.timezoneOffset
            : undefined,
      },
      youtube: {
        ...DEFAULT_AUTOPILOT_YOUTUBE_CONFIG,
        ...(rawYoutube.privacyStatus === "private" ||
        rawYoutube.privacyStatus === "unlisted" ||
        rawYoutube.privacyStatus === "public"
          ? { privacyStatus: rawYoutube.privacyStatus }
          : {}),
        ...(typeof rawYoutube.categoryId === "string"
          ? { categoryId: rawYoutube.categoryId }
          : {}),
        ...(typeof rawYoutube.playlistId === "string"
          ? { playlistId: rawYoutube.playlistId }
          : {}),
        ...(typeof rawYoutube.tags === "string"
          ? { tags: rawYoutube.tags }
          : {}),
        ...(typeof rawYoutube.descriptionPrefix === "string"
          ? { descriptionPrefix: rawYoutube.descriptionPrefix }
          : {}),
        ...(typeof rawYoutube.autoThumbnail === "boolean"
          ? { autoThumbnail: rawYoutube.autoThumbnail }
          : {}),
        ...(typeof rawYoutube.defaultLanguage === "string"
          ? { defaultLanguage: rawYoutube.defaultLanguage }
          : {}),
        ...(typeof rawYoutube.madeForKids === "boolean"
          ? { madeForKids: rawYoutube.madeForKids }
          : {}),
      },
      lock,
      items,
    };
  } catch {
    return null;
  }
}
