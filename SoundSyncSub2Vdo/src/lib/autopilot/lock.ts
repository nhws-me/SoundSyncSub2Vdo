import {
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
} from "./types";

const VALID_STATUSES = new Set<AutopilotItemStatus>([
  "pending",
  "rendering",
  "rendered",
  "uploading",
  "done",
  "failed",
  "skipped",
]);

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
