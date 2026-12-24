import { describe, expect, it } from "vitest";
import { STORAGE_KEYS, type StorageLike } from "../storage/migrate";
import {
  DEFAULT_YT_CATEGORY_ID,
  DEFAULT_YT_PRIVACY,
  DEFAULT_YT_TAGS,
  loadYouTubeUploadPrefs,
  resolveYouTubeUploadPrefs,
  saveYouTubeUploadPrefs,
} from "./prefs";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("YouTube upload prefs", () => {
  it("returns built-in defaults when nothing is saved", () => {
    const storage = createMemoryStorage();
    const prefs = loadYouTubeUploadPrefs(storage);
    expect(prefs).toEqual({});
    expect(resolveYouTubeUploadPrefs(prefs)).toEqual({
      categoryId: DEFAULT_YT_CATEGORY_ID,
      privacyStatus: DEFAULT_YT_PRIVACY,
      playlistId: "",
      autoThumbnail: true,
      tags: DEFAULT_YT_TAGS,
    });
  });

  it("persists and reloads all five upload fields", () => {
    const storage = createMemoryStorage();
    saveYouTubeUploadPrefs(
      {
        categoryId: "27",
        privacyStatus: "unlisted",
        playlistId: "PL-123",
        autoThumbnail: false,
        tags: "dhamma, meditation",
      },
      storage,
    );

    const loaded = loadYouTubeUploadPrefs(storage);
    expect(loaded).toEqual({
      categoryId: "27",
      privacyStatus: "unlisted",
      playlistId: "PL-123",
      autoThumbnail: false,
      tags: "dhamma, meditation",
    });
    expect(storage.getItem(STORAGE_KEYS.YT_LAST_PLAYLIST)).toBe("PL-123");
  });

  it("merges partial updates without erasing other saved fields", () => {
    const storage = createMemoryStorage();
    saveYouTubeUploadPrefs(
      { categoryId: "29", privacyStatus: "public", autoThumbnail: false },
      storage,
    );
    saveYouTubeUploadPrefs({ playlistId: "PL-999" }, storage);

    expect(loadYouTubeUploadPrefs(storage)).toEqual({
      categoryId: "29",
      privacyStatus: "public",
      autoThumbnail: false,
      playlistId: "PL-999",
    });
  });

  it("falls back to legacy YT_LAST_PLAYLIST when prefs have no playlistId", () => {
    const storage = createMemoryStorage({
      [STORAGE_KEYS.YT_LAST_PLAYLIST]: "PL-LEGACY",
    });
    expect(loadYouTubeUploadPrefs(storage)).toEqual({
      playlistId: "PL-LEGACY",
    });
  });

  it("prefers saved prefs over settings defaults, including empty tags", () => {
    const resolved = resolveYouTubeUploadPrefs(
      {
        categoryId: "24",
        privacyStatus: "public",
        playlistId: "PL-1",
        autoThumbnail: false,
        tags: "",
      },
      {
        privacyStatus: "private",
        tags: "default-tag",
      },
    );
    expect(resolved).toEqual({
      categoryId: "24",
      privacyStatus: "public",
      playlistId: "PL-1",
      autoThumbnail: false,
      tags: "",
    });
  });

  it("ignores invalid JSON or invalid privacyStatus values safely", () => {
    const badJson = createMemoryStorage({
      [STORAGE_KEYS.YOUTUBE_UPLOAD_PREFS]: "{broken",
    });
    expect(loadYouTubeUploadPrefs(badJson)).toEqual({});

    const badFields = createMemoryStorage({
      [STORAGE_KEYS.YOUTUBE_UPLOAD_PREFS]: JSON.stringify({
        categoryId: "27",
        privacyStatus: "friends-only",
        autoThumbnail: "yes",
      }),
    });
    expect(loadYouTubeUploadPrefs(badFields)).toEqual({
      categoryId: "27",
    });
  });
});
