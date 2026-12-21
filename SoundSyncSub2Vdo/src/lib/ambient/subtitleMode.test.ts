import { describe, expect, it } from "vitest";
import {
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  clampFontSize,
  defaultFontSizeFor,
  defaultSubtitleConfigForAspect,
  normalizeFontSize,
  normalizeSubtitleConfig,
  resolveEffectiveFontSize,
  resolveEngineSubtitleArgs,
  stepFontSize,
} from "./subtitleMode";

describe("font size helpers", () => {
  it("returns recommended defaults per aspect ratio and display mode", () => {
    expect(defaultFontSizeFor("16:9", "lyrics")).toBe(72);
    expect(defaultFontSizeFor("1:1", "lyrics")).toBe(72);
    expect(defaultFontSizeFor("9:16", "lyrics")).toBe(72);

    expect(defaultFontSizeFor("16:9", "subtitle")).toBe(56);
    expect(defaultFontSizeFor("1:1", "subtitle")).toBe(56);
    expect(defaultFontSizeFor("9:16", "subtitle")).toBe(50);
  });

  it("clamps font size to safe bounds and rounds to integers", () => {
    expect(clampFontSize(12)).toBe(MIN_FONT_SIZE);
    expect(clampFontSize(140)).toBe(MAX_FONT_SIZE);
    expect(clampFontSize(58.6)).toBe(59);
    expect(clampFontSize(Number.NaN)).toBe(56);
  });

  it("normalizes optional/stored fontSize values cleanly", () => {
    expect(normalizeFontSize(null)).toBeNull();
    expect(normalizeFontSize(undefined)).toBeNull();
    expect(normalizeFontSize("")).toBeNull();
    expect(normalizeFontSize(0)).toBeNull();
    expect(normalizeFontSize(-10)).toBeNull();
    expect(normalizeFontSize("bad")).toBeNull();
    expect(normalizeFontSize(20)).toBe(MIN_FONT_SIZE);
    expect(normalizeFontSize(120)).toBe(MAX_FONT_SIZE);
    expect(normalizeFontSize("64")).toBe(64);
    expect(normalizeFontSize(60)).toBe(60);
  });

  it("resolves effective font size and steps smoothly within bounds", () => {
    const autoSub = { mode: "subtitle" as const, fontSize: null };
    expect(resolveEffectiveFontSize(autoSub, "1:1")).toBe(56);
    expect(resolveEffectiveFontSize(autoSub, "9:16")).toBe(50);
    expect(stepFontSize(autoSub, "1:1", 2)).toBe(58);
    expect(stepFontSize(autoSub, "9:16", -2)).toBe(48);

    const custom = { mode: "lyrics" as const, fontSize: 94 };
    expect(resolveEffectiveFontSize(custom, "16:9")).toBe(94);
    expect(stepFontSize(custom, "16:9", 4)).toBe(MAX_FONT_SIZE);
    expect(stepFontSize({ mode: "lyrics", fontSize: 32 }, "16:9", -4)).toBe(MIN_FONT_SIZE);
  });
});

describe("defaultSubtitleConfigForAspect", () => {
  it("defaults 16:9 to left-aligned lyrics and 1:1 / 9:16 to center-aligned lyrics with auto fontSize", () => {
    expect(defaultSubtitleConfigForAspect("16:9")).toEqual({
      mode: "lyrics",
      lyricsAlign: "left",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(defaultSubtitleConfigForAspect("1:1")).toEqual({
      mode: "lyrics",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(defaultSubtitleConfigForAspect("9:16")).toEqual({
      mode: "lyrics",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
  });
});

describe("normalizeSubtitleConfig", () => {
  it("falls back to aspect defaults for null/invalid input", () => {
    expect(normalizeSubtitleConfig(null, "16:9")).toEqual({
      mode: "lyrics",
      lyricsAlign: "left",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(normalizeSubtitleConfig(undefined, "9:16")).toEqual({
      mode: "lyrics",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(
      normalizeSubtitleConfig(
        { mode: "unknown", lyricsAlign: "bad", subtitleStyle: "nope", fontSize: "bad" },
        "1:1",
      ),
    ).toEqual({
      mode: "lyrics",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
  });

  it("preserves valid per-aspect config fields including fontSize and normalizes legacy presets without fontSize", () => {
    expect(
      normalizeSubtitleConfig(
        { mode: "lyrics", lyricsAlign: "right", subtitleStyle: "wave", fontSize: 68 },
        "16:9",
      ),
    ).toEqual({
      mode: "lyrics",
      lyricsAlign: "right",
      subtitleStyle: "wave",
      fontSize: 68,
    });
    expect(
      normalizeSubtitleConfig(
        { mode: "subtitle", lyricsAlign: "left", subtitleStyle: "wave" },
        "9:16",
      ),
    ).toEqual({
      mode: "subtitle",
      lyricsAlign: "left",
      subtitleStyle: "wave",
      fontSize: null,
    });
    expect(
      normalizeSubtitleConfig(
        { mode: "subtitle", lyricsAlign: "center", subtitleStyle: "static", fontSize: 200 },
        "1:1",
      ),
    ).toEqual({
      mode: "subtitle",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: MAX_FONT_SIZE,
    });
  });

  it("migrates legacy subtitleModes arrays when new config is missing", () => {
    expect(
      normalizeSubtitleConfig(undefined, "16:9", ["subtitle"]),
    ).toEqual({
      mode: "subtitle",
      lyricsAlign: "left",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(
      normalizeSubtitleConfig(undefined, "9:16", ["lyrics", "subtitle"]),
    ).toEqual({
      mode: "lyrics",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
    expect(
      normalizeSubtitleConfig(["subtitle"], "1:1"),
    ).toEqual({
      mode: "subtitle",
      lyricsAlign: "center",
      subtitleStyle: "static",
      fontSize: null,
    });
  });

  it("handles engine-style string tokens gracefully", () => {
    expect(normalizeSubtitleConfig("subtitle-wave", "16:9")).toEqual({
      mode: "subtitle",
      lyricsAlign: "left",
      subtitleStyle: "wave",
      fontSize: null,
    });
    expect(
      normalizeSubtitleConfig({ mode: "subtitle-wave" }, "1:1"),
    ).toEqual({
      mode: "subtitle",
      lyricsAlign: "center",
      subtitleStyle: "wave",
      fontSize: null,
    });
  });
});

describe("resolveEngineSubtitleArgs", () => {
  it("maps lyrics mode with its chosen alignment and optional fontSize", () => {
    expect(
      resolveEngineSubtitleArgs({
        mode: "lyrics",
        lyricsAlign: "left",
        subtitleStyle: "static",
        fontSize: null,
      }),
    ).toEqual({ subtitleMode: "lyrics", textAlign: "left", fontSize: null });

    expect(
      resolveEngineSubtitleArgs({
        mode: "lyrics",
        lyricsAlign: "center",
        subtitleStyle: "wave",
        fontSize: 64,
      }),
    ).toEqual({ subtitleMode: "lyrics", textAlign: "center", fontSize: 64 });

    expect(
      resolveEngineSubtitleArgs({
        mode: "lyrics",
        lyricsAlign: "right",
        subtitleStyle: "static",
        fontSize: 120,
      }),
    ).toEqual({ subtitleMode: "lyrics", textAlign: "right", fontSize: MAX_FONT_SIZE });
  });

  it("maps subtitle mode to subtitle-static or subtitle-wave with center alignment and fontSize", () => {
    expect(
      resolveEngineSubtitleArgs({
        mode: "subtitle",
        lyricsAlign: "left",
        subtitleStyle: "static",
        fontSize: null,
      }),
    ).toEqual({ subtitleMode: "subtitle-static", textAlign: "center", fontSize: null });

    expect(
      resolveEngineSubtitleArgs({
        mode: "subtitle",
        lyricsAlign: "right",
        subtitleStyle: "wave",
        fontSize: 60,
      }),
    ).toEqual({ subtitleMode: "subtitle-wave", textAlign: "center", fontSize: 60 });
  });
});
