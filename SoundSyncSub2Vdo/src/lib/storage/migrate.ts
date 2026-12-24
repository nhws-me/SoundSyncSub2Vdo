export const STORAGE_KEYS = {
  SETTINGS: "soundsyncsub2vdo.settings",
  VIDEO_STYLE_PRESETS: "soundsyncsub2vdo.video-style-presets",
  VIDEO_INTRO_COVER_PREFS: "soundsyncsub2vdo.video-intro-cover-prefs",
  YT_LAST_PLAYLIST: "soundsyncsub2vdo.yt-last-playlist",
  YOUTUBE_UPLOAD_HISTORY: "soundsyncsub2vdo.youtube-upload-history",
  YOUTUBE_UPLOAD_PREFS: "soundsyncsub2vdo.youtube-upload-prefs",
} as const;

export const LEGACY_STORAGE_KEYS = {
  SETTINGS: "srt-editor.settings",
  VIDEO_STYLE_PRESETS: "srt-editor.video-style-presets",
  YT_LAST_PLAYLIST: "srt-editor.yt-last-playlist",
  YOUTUBE_UPLOAD_HISTORY: "srt-editor.youtube-upload-history",
} as const;

export const LEGACY_STORAGE_KEY_MAP: ReadonlyArray<readonly [legacyKey: string, nextKey: string]> = [
  [LEGACY_STORAGE_KEYS.SETTINGS, STORAGE_KEYS.SETTINGS],
  [LEGACY_STORAGE_KEYS.VIDEO_STYLE_PRESETS, STORAGE_KEYS.VIDEO_STYLE_PRESETS],
  [LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST, STORAGE_KEYS.YT_LAST_PLAYLIST],
  [LEGACY_STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY, STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY],
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * One-time migration from legacy `srt-editor.*` localStorage keys to
 * `soundsyncsub2vdo.*`.
 *
 * - Never overwrites a new key if it already exists (`getItem(nextKey) !== null`).
 * - Copies the legacy value to the new key and removes the legacy key only after
 *   `setItem` succeeds, so quota/permission errors never cause data loss.
 * - Idempotent and safe to call in non-browser or restricted environments.
 *
 * Returns the list of new keys that were migrated on this call.
 */
export function migrateLegacyStorage(storage?: StorageLike | null): string[] {
  let target: StorageLike | null | undefined = storage;
  if (target === undefined) {
    try {
      target = typeof globalThis !== "undefined" ? globalThis.localStorage : null;
    } catch {
      return [];
    }
  }
  if (!target) return [];

  const migrated: string[] = [];
  for (const [legacyKey, nextKey] of LEGACY_STORAGE_KEY_MAP) {
    try {
      if (target.getItem(nextKey) !== null) {
        continue;
      }
      const legacyValue = target.getItem(legacyKey);
      if (legacyValue === null) {
        continue;
      }
      target.setItem(nextKey, legacyValue);
      try {
        target.removeItem(legacyKey);
      } catch {
        // Value is already safely stored under the new key.
      }
      migrated.push(nextKey);
    } catch {
      // Leave legacy key intact on quota/security error and continue.
    }
  }
  return migrated;
}
