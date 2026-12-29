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
  it("uses customTitle for cover/video title while preserving sanitized original audio stem for output filename", () => {
    const res = resolveBatchEpisodeMeta(
      {
        path: "C:/media/EP01_Intro.mp3",
        customTitle: "Line 1\nLine 2",
      },
      "full",
      "",
    );
    expect(res.batchTitle).toBe("Line 1\nLine 2");
    expect(res.batchOutName).toBe("EP01_Intro");
  });

  it("applies title rule to batchTitle while keeping original audio stem without parenthetical suffix", () => {
    const res = resolveBatchEpisodeMeta(
      {
        path: "C:/media/01 - My Episode.mp3",
        customTitle: "   ",
      },
      "after-delimiter",
      "-",
    );
    expect(res.batchTitle).toBe("My Episode");
    expect(res.batchOutName).toBe("01 - My Episode");
  });

  it("sanitizes illegal filename characters in original audio stem", () => {
    const res = resolveBatchEpisodeMeta(
      {
        path: "C:/media/EP.082: มีท้อง? และถูกทิ้ง.mp3",
      },
      "strip-prefix",
      "",
    );
    expect(res.batchTitle).toBe("มีท้อง? และถูกทิ้ง");
    expect(res.batchOutName).toBe("EP.082_ มีท้อง_ และถูกทิ้ง");
  });
});
