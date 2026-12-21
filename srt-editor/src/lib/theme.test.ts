import { afterEach, describe, expect, it } from "vitest";
import {
  applyUiScale,
  DEFAULT_UI_SCALE,
  isThemeMode,
  isUiFontId,
  isUiScale,
  normalizeUiScale,
  resolveTheme,
  THEME_PRESETS,
  themesByGroup,
  UI_SCALES,
} from "./theme";
import { DEFAULT_SETTINGS, mergeSettings } from "../state/store";

describe("theme & UI scale helpers", () => {
  afterEach(() => {
    // Restore any global document mock set during a test.
    if ("document" in globalThis && (globalThis as { document?: unknown }).document) {
      delete (globalThis as { document?: unknown }).document;
    }
  });

  it("validates UI scale values and normalizes invalid input to default", () => {
    expect(UI_SCALES).toEqual(["compact", "normal", "large"]);
    expect(DEFAULT_UI_SCALE).toBe("normal");
    expect(isUiScale("compact")).toBe(true);
    expect(isUiScale("normal")).toBe(true);
    expect(isUiScale("large")).toBe(true);
    expect(isUiScale("xl")).toBe(false);
    expect(isUiScale(null)).toBe(false);
    expect(isUiScale(undefined)).toBe(false);

    expect(normalizeUiScale("compact")).toBe("compact");
    expect(normalizeUiScale("large")).toBe("large");
    expect(normalizeUiScale("bogus")).toBe("normal");
    expect(normalizeUiScale(undefined, "compact")).toBe("compact");
  });

  it("applies normalized data-ui-scale on <html>", () => {
    const dataset: Record<string, string> = {};
    (globalThis as unknown as { document: { documentElement: { dataset: Record<string, string> } } }).document = {
      documentElement: { dataset },
    };

    applyUiScale("compact");
    expect(dataset.uiScale).toBe("compact");

    applyUiScale("large");
    expect(dataset.uiScale).toBe("large");

    // Defensive cast simulates corrupt runtime value
    applyUiScale("invalid" as never);
    expect(dataset.uiScale).toBe("normal");
  });

  it("groups theme presets cleanly into light and dark rows with unique ids", () => {
    const light = themesByGroup("light");
    const dark = themesByGroup("dark");
    expect(light.length).toBeGreaterThan(0);
    expect(dark.length).toBeGreaterThan(0);
    expect(light.length + dark.length).toBe(THEME_PRESETS.length);
    expect(new Set(THEME_PRESETS.map((p) => p.id)).size).toBe(THEME_PRESETS.length);
    for (const preset of THEME_PRESETS) {
      expect(isThemeMode(preset.id)).toBe(true);
    }
  });

  it("validates themes, fonts, and resolves non-system themes directly", () => {
    expect(isThemeMode("cozy-planner")).toBe(true);
    expect(isThemeMode("eva-01")).toBe(true);
    expect(isThemeMode("unknown-theme")).toBe(false);
    expect(resolveTheme("cozy-planner")).toBe("cozy-planner");
    expect(isUiFontId("leelawadee")).toBe(true);
    expect(isUiFontId("comic-sans")).toBe(false);
  });

  it("persists and sanitizes uiScale through mergeSettings", () => {
    expect(DEFAULT_SETTINGS.uiScale).toBe("normal");

    const kept = mergeSettings(DEFAULT_SETTINGS, { uiScale: "large" });
    expect(kept.uiScale).toBe("large");

    const compact = mergeSettings(DEFAULT_SETTINGS, { uiScale: "compact" });
    expect(compact.uiScale).toBe("compact");

    const missing = mergeSettings(DEFAULT_SETTINGS, { theme: "cozy-planner" });
    expect(missing.uiScale).toBe("normal");

    const invalid = mergeSettings(DEFAULT_SETTINGS, {
      uiScale: "huge" as unknown as "normal",
    });
    expect(invalid.uiScale).toBe("normal");
  });
});
