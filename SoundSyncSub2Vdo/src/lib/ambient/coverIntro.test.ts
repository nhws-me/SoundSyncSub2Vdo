import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTRO_COVER_CONFIG,
  doesPhotoMatchAspect,
  loadIntroCoverPrefs,
  normalizeIntroCoverConfig,
  resolveIntroCoverLayout,
  saveIntroCoverPrefs,
} from "./coverIntro";
import type { StorageLike } from "../storage/migrate";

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

describe("coverIntro", () => {
  it("matches exact and ±5% aspect ratios accurately", () => {
    expect(doesPhotoMatchAspect(1920, 1080, 1920, 1080)).toBe(true);
    expect(doesPhotoMatchAspect(1280, 720, 1920, 1080)).toBe(true);
    expect(doesPhotoMatchAspect(1080, 1080, 1080, 1080)).toBe(true);
    expect(doesPhotoMatchAspect(1080, 1920, 1080, 1920)).toBe(true);
    // +4% wider than 16:9 -> within 5%
    expect(doesPhotoMatchAspect(1996, 1080, 1920, 1080)).toBe(true);
    // +8% wider than 16:9 -> outside 5%
    expect(doesPhotoMatchAspect(2074, 1080, 1920, 1080)).toBe(false);
    // Mismatched orientations
    expect(doesPhotoMatchAspect(1920, 1080, 1080, 1080)).toBe(false);
    expect(doesPhotoMatchAspect(1920, 1080, 1080, 1920)).toBe(false);
    // Invalid dimensions
    expect(doesPhotoMatchAspect(0, 1080, 1920, 1080)).toBe(false);
  });

  it("resolves intro layout in auto, card, and full modes", () => {
    expect(resolveIntroCoverLayout("auto", 1920, 1080, "16:9")).toBe("intro-full");
    expect(resolveIntroCoverLayout("auto", 1920, 1080, "1:1")).toBe("intro-card");
    expect(resolveIntroCoverLayout("auto", 1920, 1080, "9:16")).toBe("intro-card");
    expect(resolveIntroCoverLayout("auto", 1080, 1920, "9:16")).toBe("intro-full");
    expect(resolveIntroCoverLayout("card", 1920, 1080, "16:9")).toBe("intro-card");
    expect(resolveIntroCoverLayout("full", 1920, 1080, "9:16")).toBe("intro-full");
  });

  it("normalizes partial or invalid stored cover configs", () => {
    expect(normalizeIntroCoverConfig(null)).toEqual(DEFAULT_INTRO_COVER_CONFIG);
    expect(
      normalizeIntroCoverConfig({
        coverMode: "full",
        titlePos: "top",
        scrim: false,
        hideTitle: true,
      }),
    ).toEqual({
      coverMode: "full",
      titlePos: "top",
      scrim: false,
      hideTitle: true,
    });
    expect(
      normalizeIntroCoverConfig({
        coverMode: "bogus",
        titlePos: "left",
        scrim: "yes",
        hideTitle: 1,
      }),
    ).toEqual(DEFAULT_INTRO_COVER_CONFIG);
  });

  it("persists and reloads cover intro preferences via storage", () => {
    const storage = makeMemoryStorage();
    expect(loadIntroCoverPrefs(storage)).toEqual(DEFAULT_INTRO_COVER_CONFIG);

    saveIntroCoverPrefs({ coverMode: "full", titlePos: "center" }, storage);
    expect(loadIntroCoverPrefs(storage)).toEqual({
      coverMode: "full",
      titlePos: "center",
      scrim: true,
      hideTitle: false,
    });

    saveIntroCoverPrefs({ scrim: false, hideTitle: true }, storage);
    expect(loadIntroCoverPrefs(storage)).toEqual({
      coverMode: "full",
      titlePos: "center",
      scrim: false,
      hideTitle: true,
    });
  });
});
