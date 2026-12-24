import { STORAGE_KEYS, type StorageLike } from "../storage/migrate";

export type YouTubePrivacyStatus = "private" | "unlisted" | "public";

export interface YouTubeUploadPrefs {
  categoryId?: string;
  privacyStatus?: YouTubePrivacyStatus;
  playlistId?: string;
  autoThumbnail?: boolean;
  tags?: string;
}

export interface YouTubeUploadPrefDefaults {
  categoryId?: string;
  privacyStatus?: YouTubePrivacyStatus;
  playlistId?: string;
  autoThumbnail?: boolean;
  tags?: string;
}

export interface ResolvedYouTubeUploadPrefs {
  categoryId: string;
  privacyStatus: YouTubePrivacyStatus;
  playlistId: string;
  autoThumbnail: boolean;
  tags: string;
}

export const DEFAULT_YT_CATEGORY_ID = "22";
export const DEFAULT_YT_PRIVACY: YouTubePrivacyStatus = "private";
export const DEFAULT_YT_TAGS = "ธรรมะ, เคสสตั๊ดดี้";

const VALID_PRIVACY = new Set<YouTubePrivacyStatus>([
  "private",
  "unlisted",
  "public",
]);

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function isPrivacyStatus(val: unknown): val is YouTubePrivacyStatus {
  return typeof val === "string" && VALID_PRIVACY.has(val as YouTubePrivacyStatus);
}

/**
 * Load the user's last-used YouTube upload preferences from localStorage.
 * Falls back to the legacy `YT_LAST_PLAYLIST` key when `playlistId` is not yet stored.
 */
export function loadYouTubeUploadPrefs(
  storage?: StorageLike | null,
): YouTubeUploadPrefs {
  const target = resolveStorage(storage);
  if (!target) return {};

  const out: YouTubeUploadPrefs = {};
  try {
    const raw = target.getItem(STORAGE_KEYS.YOUTUBE_UPLOAD_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.categoryId === "string" && parsed.categoryId.trim()) {
          out.categoryId = parsed.categoryId.trim();
        }
        if (isPrivacyStatus(parsed.privacyStatus)) {
          out.privacyStatus = parsed.privacyStatus;
        }
        if (typeof parsed.playlistId === "string") {
          out.playlistId = parsed.playlistId;
        }
        if (typeof parsed.autoThumbnail === "boolean") {
          out.autoThumbnail = parsed.autoThumbnail;
        }
        if (typeof parsed.tags === "string") {
          out.tags = parsed.tags;
        }
      }
    }
  } catch {
    // Ignore malformed JSON or storage errors
  }

  if (out.playlistId === undefined) {
    try {
      const legacyPlaylist = target.getItem(STORAGE_KEYS.YT_LAST_PLAYLIST);
      if (legacyPlaylist !== null) {
        out.playlistId = legacyPlaylist;
      }
    } catch {
      // Ignore storage errors
    }
  }

  return out;
}

/**
 * Merge and persist a partial set of YouTube upload preferences to localStorage.
 */
export function saveYouTubeUploadPrefs(
  patch: Partial<YouTubeUploadPrefs>,
  storage?: StorageLike | null,
): YouTubeUploadPrefs {
  const target = resolveStorage(storage);
  const current = loadYouTubeUploadPrefs(target);
  const next: YouTubeUploadPrefs = { ...current };

  if (patch.categoryId !== undefined && patch.categoryId.trim()) {
    next.categoryId = patch.categoryId.trim();
  }
  if (patch.privacyStatus !== undefined && isPrivacyStatus(patch.privacyStatus)) {
    next.privacyStatus = patch.privacyStatus;
  }
  if (patch.playlistId !== undefined) {
    next.playlistId = patch.playlistId;
  }
  if (patch.autoThumbnail !== undefined) {
    next.autoThumbnail = patch.autoThumbnail;
  }
  if (patch.tags !== undefined) {
    next.tags = patch.tags;
  }

  if (target) {
    try {
      target.setItem(STORAGE_KEYS.YOUTUBE_UPLOAD_PREFS, JSON.stringify(next));
      if (next.playlistId !== undefined) {
        target.setItem(STORAGE_KEYS.YT_LAST_PLAYLIST, next.playlistId);
      }
    } catch {
      // Ignore quota / security errors
    }
  }

  return next;
}

/**
 * Resolve effective YouTube upload preferences with precedence:
 * saved user preference > Settings defaults > built-in fallbacks.
 */
export function resolveYouTubeUploadPrefs(
  prefs: YouTubeUploadPrefs,
  defaults?: YouTubeUploadPrefDefaults,
): ResolvedYouTubeUploadPrefs {
  return {
    categoryId:
      prefs.categoryId?.trim() ||
      defaults?.categoryId?.trim() ||
      DEFAULT_YT_CATEGORY_ID,
    privacyStatus:
      prefs.privacyStatus ?? defaults?.privacyStatus ?? DEFAULT_YT_PRIVACY,
    playlistId: prefs.playlistId ?? defaults?.playlistId ?? "",
    autoThumbnail: prefs.autoThumbnail ?? defaults?.autoThumbnail ?? true,
    tags: prefs.tags ?? defaults?.tags ?? DEFAULT_YT_TAGS,
  };
}
