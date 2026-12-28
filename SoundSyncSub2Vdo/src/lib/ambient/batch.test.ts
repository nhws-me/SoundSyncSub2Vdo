import { describe, expect, it } from "vitest";
import type { StorageLike } from "../storage/migrate";
import {
  BATCH_SAVE_COVERS_KEY,
  loadBatchSaveCoversPref,
  resolveBatchEpisodeMeta,
  saveBatchSaveCoversPref,
} from "./batch";

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("batch cover preferences", () => {
  it("defaults to false when unset", () => {
    const storage = makeMemoryStorage();
    expect(loadBatchSaveCoversPref(storage)).toBe(false);
  });

  it("persists true and false in storage", () => {
    const storage = makeMemoryStorage();
    saveBatchSaveCoversPref(true, storage);
    expect(storage.getItem(BATCH_SAVE_COVERS_KEY)).toBe("true");
    expect(loadBatchSaveCoversPref(storage)).toBe(true);

    saveBatchSaveCoversPref(false, storage);
    expect(storage.getItem(BATCH_SAVE_COVERS_KEY)).toBe("false");
    expect(loadBatchSaveCoversPref(storage)).toBe(false);
  });
});

describe("resolveBatchEpisodeMeta", () => {
  it("uses customTitle when provided and flattens newlines for output name", () => {
    const res = resolveBatchEpisodeMeta(
      {
        path: "C:/media/EP01_Intro.mp3",
        customTitle: "Line 1\nLine 2",
      },
      "full",
      "",
    );
    expect(res.batchTitle).toBe("Line 1\nLine 2");
    expect(res.batchOutName).toBe("Line 1 Line 2 (EP01_Intro)");
  });

  it("falls back to formatted file stem when customTitle is blank", () => {
    const res = resolveBatchEpisodeMeta(
      {
        path: "C:/media/01 - My Episode.mp3",
        customTitle: "   ",
      },
      "after-delimiter",
      "-",
    );
    expect(res.batchTitle).toBe("My Episode");
    expect(res.batchOutName).toBe("My Episode (01 - My Episode)");
  });
});
