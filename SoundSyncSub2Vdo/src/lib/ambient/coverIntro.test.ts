import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTRO_COVER_CONFIG,
  INTRO_SPEAKER_SIZE_MAX,
  INTRO_SPEAKER_SIZE_MIN,
  INTRO_SPEAKER_SIZE_STEP,
  INTRO_TITLE_SIZE_MAX,
  INTRO_TITLE_SIZE_MIN,
  INTRO_TITLE_SIZE_STEP,
  createDefaultPerAspectIntroCover,
  defaultIntroSpeakerFontSizeFor,
  defaultIntroTitleFontSizeFor,
  doesPhotoMatchAspect,
  loadIntroCoverPrefs,
  loadPerAspectIntroCoverPrefs,
  normalizeIntroCoverConfig,
  normalizePerAspectIntroCover,
  resolveIntroCoverLayout,
  resolveJobCoverPhoto,
  saveIntroCoverPrefs,
  savePerAspectIntroCoverPrefs,
  stepIntroSpeakerFontSize,
  stepIntroTitleFontSize,
} from "./coverIntro";
import { STORAGE_KEYS, type StorageLike } from "../storage/migrate";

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
      titleFontSize: null,
      speakerFontSize: null,
    });
    expect(
      normalizeIntroCoverConfig({
        coverMode: "bogus",
        titlePos: "left",
        scrim: "yes",
        hideTitle: 1,
        titleFontSize: 999,
        speakerFontSize: 5,
      }),
    ).toEqual({
      ...DEFAULT_INTRO_COVER_CONFIG,
      titleFontSize: INTRO_TITLE_SIZE_MAX,
      speakerFontSize: INTRO_SPEAKER_SIZE_MIN,
    });
  });

  it("computes auto defaults and steps intro title/speaker font sizes with clamping", () => {
    expect(defaultIntroTitleFontSizeFor("16:9", "full")).toBe(108);
    expect(defaultIntroTitleFontSizeFor("9:16", "full")).toBe(96);
    expect(defaultIntroTitleFontSizeFor("1:1", "full")).toBe(88);
    expect(defaultIntroTitleFontSizeFor("16:9", "card")).toBe(120);
    expect(defaultIntroTitleFontSizeFor("9:16", "card")).toBe(104);
    expect(defaultIntroTitleFontSizeFor("1:1", "card")).toBe(96);

    expect(defaultIntroSpeakerFontSizeFor("16:9", "full")).toBe(63);
    expect(defaultIntroSpeakerFontSizeFor("16:9", "card")).toBe(84);
    expect(defaultIntroSpeakerFontSizeFor("16:9", "full", 100)).toBe(58);

    const autoFull = { ...DEFAULT_INTRO_COVER_CONFIG, coverMode: "full" as const };
    expect(stepIntroTitleFontSize(autoFull, "16:9", INTRO_TITLE_SIZE_STEP)).toBe(112);
    expect(stepIntroTitleFontSize(autoFull, "16:9", -INTRO_TITLE_SIZE_STEP)).toBe(104);
    expect(
      stepIntroTitleFontSize({ ...autoFull, titleFontSize: INTRO_TITLE_SIZE_MIN }, "16:9", -4),
    ).toBe(INTRO_TITLE_SIZE_MIN);
    expect(
      stepIntroTitleFontSize({ ...autoFull, titleFontSize: INTRO_TITLE_SIZE_MAX }, "16:9", 4),
    ).toBe(INTRO_TITLE_SIZE_MAX);

    expect(stepIntroSpeakerFontSize(autoFull, "16:9", INTRO_SPEAKER_SIZE_STEP)).toBe(65);
    expect(
      stepIntroSpeakerFontSize({ ...autoFull, speakerFontSize: INTRO_SPEAKER_SIZE_MIN }, "16:9", -2),
    ).toBe(INTRO_SPEAKER_SIZE_MIN);
    expect(
      stepIntroSpeakerFontSize({ ...autoFull, speakerFontSize: INTRO_SPEAKER_SIZE_MAX }, "16:9", 2),
    ).toBe(INTRO_SPEAKER_SIZE_MAX);
  });

  it("persists and reloads cover intro preferences via storage", () => {
    const storage = makeMemoryStorage();
    expect(loadIntroCoverPrefs(storage)).toEqual(DEFAULT_INTRO_COVER_CONFIG);

    saveIntroCoverPrefs({ coverMode: "full", titlePos: "center", titleFontSize: 124 }, storage);
    expect(loadIntroCoverPrefs(storage)).toEqual({
      coverMode: "full",
      titlePos: "center",
      scrim: true,
      hideTitle: false,
      titleFontSize: 124,
      speakerFontSize: null,
    });

    saveIntroCoverPrefs({ scrim: false, hideTitle: true, speakerFontSize: 54 }, storage);
    expect(loadIntroCoverPrefs(storage)).toEqual({
      coverMode: "full",
      titlePos: "center",
      scrim: false,
      hideTitle: true,
      titleFontSize: 124,
      speakerFontSize: 54,
    });
  });

  it("migrates legacy flat cover prefs into per-aspect storage", () => {
    const storage = makeMemoryStorage();
    storage.setItem(
      STORAGE_KEYS.VIDEO_INTRO_COVER_PREFS,
      JSON.stringify({
        coverMode: "full",
        titlePos: "top",
        scrim: false,
        hideTitle: true,
      }),
    );

    const loaded = loadPerAspectIntroCoverPrefs(storage);
    expect(loaded["16:9"]).toEqual({
      coverMode: "full",
      titlePos: "top",
      scrim: false,
      hideTitle: true,
      titleFontSize: null,
      speakerFontSize: null,
    });
    expect(loaded["1:1"]).toEqual(loaded["16:9"]);
    expect(loaded["9:16"]).toEqual(loaded["16:9"]);
  });

  it("persists cover intro preferences independently per aspect ratio", () => {
    const storage = makeMemoryStorage();
    expect(loadPerAspectIntroCoverPrefs(storage)).toEqual(
      createDefaultPerAspectIntroCover(),
    );

    savePerAspectIntroCoverPrefs(
      {
        "16:9": { coverMode: "full", titlePos: "bottom", scrim: true, titleFontSize: 132 },
        "9:16": { coverMode: "full", titlePos: "top", hideTitle: true, speakerFontSize: 44 },
        "1:1": { coverMode: "card" },
      },
      storage,
    );

    const reloaded = loadPerAspectIntroCoverPrefs(storage);
    expect(reloaded["16:9"]).toEqual({
      coverMode: "full",
      titlePos: "bottom",
      scrim: true,
      hideTitle: false,
      titleFontSize: 132,
      speakerFontSize: null,
    });
    expect(reloaded["9:16"]).toEqual({
      coverMode: "full",
      titlePos: "top",
      scrim: true,
      hideTitle: true,
      titleFontSize: null,
      speakerFontSize: 44,
    });
    expect(reloaded["1:1"]).toEqual({
      coverMode: "card",
      titlePos: "bottom",
      scrim: true,
      hideTitle: false,
      titleFontSize: null,
      speakerFontSize: null,
    });
  });

  it("normalizes invalid per-aspect objects safely", () => {
    expect(normalizePerAspectIntroCover("invalid")).toEqual(
      createDefaultPerAspectIntroCover(),
    );
    expect(normalizePerAspectIntroCover({ "16:9": { coverMode: "full" } })).toEqual({
      "16:9": { ...DEFAULT_INTRO_COVER_CONFIG, coverMode: "full" },
      "1:1": { ...DEFAULT_INTRO_COVER_CONFIG },
      "9:16": { ...DEFAULT_INTRO_COVER_CONFIG },
    });
  });

  it("resolves dedicated cover photo vs fallback to photos[0]", () => {
    expect(resolveJobCoverPhoto("C:/cover_16x9.jpg", ["C:/p1.jpg", "C:/p2.jpg"])).toEqual({
      coverPhoto: "C:/cover_16x9.jpg",
      isDedicatedCover: true,
    });
    expect(resolveJobCoverPhoto("   ", ["C:/p1.jpg", "C:/p2.jpg"])).toEqual({
      coverPhoto: "C:/p1.jpg",
      isDedicatedCover: false,
    });
    expect(resolveJobCoverPhoto(undefined, [])).toEqual({
      coverPhoto: "",
      isDedicatedCover: false,
    });
  });
});
