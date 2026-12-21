import { describe, expect, it } from "vitest";
import {
  LEGACY_STORAGE_KEYS,
  STORAGE_KEYS,
  migrateLegacyStorage,
  type StorageLike,
} from "./migrate";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump(): Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe("migrateLegacyStorage", () => {
  it("migrates all 4 legacy keys to soundsyncsub2vdo.* and removes old keys", () => {
    const store = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.SETTINGS]: '{"apiKey":"secret"}',
      [LEGACY_STORAGE_KEYS.VIDEO_STYLE_PRESETS]: '[{"name":"Channel A"}]',
      [LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST]: "PL12345",
      [LEGACY_STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY]: '[{"videoId":"abc"}]',
      "unrelated.key": "keep-me",
    });

    const migrated = migrateLegacyStorage(store);

    expect(migrated).toEqual([
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.VIDEO_STYLE_PRESETS,
      STORAGE_KEYS.YT_LAST_PLAYLIST,
      STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY,
    ]);
    expect(store.dump()).toEqual({
      [STORAGE_KEYS.SETTINGS]: '{"apiKey":"secret"}',
      [STORAGE_KEYS.VIDEO_STYLE_PRESETS]: '[{"name":"Channel A"}]',
      [STORAGE_KEYS.YT_LAST_PLAYLIST]: "PL12345",
      [STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY]: '[{"videoId":"abc"}]',
      "unrelated.key": "keep-me",
    });
  });

  it("does not overwrite existing new keys when both legacy and new keys exist", () => {
    const store = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.SETTINGS]: '{"theme":"old"}',
      [STORAGE_KEYS.SETTINGS]: '{"theme":"new"}',
      [LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST]: "PL_OLD",
    });

    const migrated = migrateLegacyStorage(store);

    expect(migrated).toEqual([STORAGE_KEYS.YT_LAST_PLAYLIST]);
    expect(store.getItem(STORAGE_KEYS.SETTINGS)).toBe('{"theme":"new"}');
    expect(store.getItem(LEGACY_STORAGE_KEYS.SETTINGS)).toBe('{"theme":"old"}');
    expect(store.getItem(STORAGE_KEYS.YT_LAST_PLAYLIST)).toBe("PL_OLD");
    expect(store.getItem(LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST)).toBeNull();
  });

  it("migrates empty string values faithfully without treating them as absent", () => {
    const store = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST]: "",
    });

    const migrated = migrateLegacyStorage(store);

    expect(migrated).toEqual([STORAGE_KEYS.YT_LAST_PLAYLIST]);
    expect(store.getItem(STORAGE_KEYS.YT_LAST_PLAYLIST)).toBe("");
    expect(store.getItem(LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST)).toBeNull();
  });

  it("is idempotent when called multiple times", () => {
    const store = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.SETTINGS]: '{"uiScale":"large"}',
    });

    expect(migrateLegacyStorage(store)).toEqual([STORAGE_KEYS.SETTINGS]);
    expect(migrateLegacyStorage(store)).toEqual([]);
    expect(store.getItem(STORAGE_KEYS.SETTINGS)).toBe('{"uiScale":"large"}');
  });

  it("returns empty list safely when storage is null or empty", () => {
    expect(migrateLegacyStorage(null)).toEqual([]);
    const empty = createMemoryStorage();
    expect(migrateLegacyStorage(empty)).toEqual([]);
  });

  it("preserves legacy key if setItem throws (e.g. QuotaExceededError) and continues remaining keys", () => {
    const backing = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.SETTINGS]: '{"a":1}',
      [LEGACY_STORAGE_KEYS.YT_LAST_PLAYLIST]: "PL99",
    });
    const flaky: StorageLike = {
      getItem: (k) => backing.getItem(k),
      setItem: (k, v) => {
        if (k === STORAGE_KEYS.SETTINGS) {
          throw new Error("QuotaExceededError");
        }
        backing.setItem(k, v);
      },
      removeItem: (k) => backing.removeItem(k),
    };

    const migrated = migrateLegacyStorage(flaky);

    expect(migrated).toEqual([STORAGE_KEYS.YT_LAST_PLAYLIST]);
    expect(backing.getItem(LEGACY_STORAGE_KEYS.SETTINGS)).toBe('{"a":1}');
    expect(backing.getItem(STORAGE_KEYS.SETTINGS)).toBeNull();
    expect(backing.getItem(STORAGE_KEYS.YT_LAST_PLAYLIST)).toBe("PL99");
  });

  it("still records migration if removeItem throws after setItem succeeds", () => {
    const backing = createMemoryStorage({
      [LEGACY_STORAGE_KEYS.VIDEO_STYLE_PRESETS]: "[]",
    });
    const noRemove: StorageLike = {
      getItem: (k) => backing.getItem(k),
      setItem: (k, v) => backing.setItem(k, v),
      removeItem: () => {
        throw new Error("Permission denied");
      },
    };

    const migrated = migrateLegacyStorage(noRemove);

    expect(migrated).toEqual([STORAGE_KEYS.VIDEO_STYLE_PRESETS]);
    expect(backing.getItem(STORAGE_KEYS.VIDEO_STYLE_PRESETS)).toBe("[]");
  });
});
