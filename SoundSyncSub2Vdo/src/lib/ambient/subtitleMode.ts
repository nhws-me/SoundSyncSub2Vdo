import type { AspectRatioKey } from "./layouts";

export type SubtitleDisplayMode = "lyrics" | "subtitle";

export type LyricsAlign = "left" | "center" | "right";

export type LyricsStyle = "wave" | "line" | "block";

export type SubtitleStyle = "static" | "wave";

export type EngineSubtitleMode =
  | "lyrics"
  | "lyrics-line"
  | "lyrics-block"
  | "subtitle-static"
  | "subtitle-wave";

export const MIN_FONT_SIZE = 32;
export const MAX_FONT_SIZE = 96;
export const FONT_SIZE_STEP = 2;

export interface SubtitleDisplayConfig {
  mode: SubtitleDisplayMode;
  lyricsAlign: LyricsAlign;
  lyricsStyle: LyricsStyle;
  /** Optional dark translucent rounded pill backdrop behind text in `lyrics-block` mode. */
  lyricsBlockBackdrop: boolean;
  subtitleStyle: SubtitleStyle;
  /** Explicit font size in px (32..96), or null to use the automatic default for the aspect & mode. */
  fontSize: number | null;
}

export const ALL_SUBTITLE_DISPLAY_MODES: readonly SubtitleDisplayMode[] = [
  "lyrics",
  "subtitle",
];

export const ALL_LYRICS_ALIGNS: readonly LyricsAlign[] = [
  "left",
  "center",
  "right",
];

export const ALL_LYRICS_STYLES: readonly LyricsStyle[] = [
  "wave",
  "line",
  "block",
];

export const ALL_SUBTITLE_STYLES: readonly SubtitleStyle[] = ["static", "wave"];

export function isSubtitleDisplayMode(id: unknown): id is SubtitleDisplayMode {
  return id === "lyrics" || id === "subtitle";
}

export function isLyricsAlign(id: unknown): id is LyricsAlign {
  return id === "left" || id === "center" || id === "right";
}

export function isLyricsStyle(id: unknown): id is LyricsStyle {
  return id === "wave" || id === "line" || id === "block";
}

export function isSubtitleStyle(id: unknown): id is SubtitleStyle {
  return id === "static" || id === "wave";
}

/** Clamp a font size (px) to the safe render range [MIN_FONT_SIZE, MAX_FONT_SIZE]. */
export function clampFontSize(px: number): number {
  const rounded = Math.round(px);
  if (!Number.isFinite(rounded)) return 56;
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, rounded));
}

/** Parse and clamp an optional/stored fontSize value; returns null for auto/empty/invalid. */
export function normalizeFontSize(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim()) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return clampFontSize(n);
}

/**
 * Recommended default font size (px) per aspect ratio and display mode.
 * Matches `scripts/make_video.py` defaults (with 1:1 subtitle raised to 56px for readability).
 */
export function defaultFontSizeFor(
  aspect: AspectRatioKey,
  mode: SubtitleDisplayMode,
): number {
  if (mode === "lyrics") return 72;
  if (aspect === "9:16") return 50;
  return 56; // 16:9 and 1:1
}

/** Resolve the effective font size (px) shown in the UI and used when rendering. */
export function resolveEffectiveFontSize(
  config: Pick<SubtitleDisplayConfig, "mode" | "fontSize">,
  aspect: AspectRatioKey,
): number {
  return config.fontSize !== null
    ? clampFontSize(config.fontSize)
    : defaultFontSizeFor(aspect, config.mode);
}

/** Adjust the effective font size by `delta` px (clamped to safe bounds). */
export function stepFontSize(
  config: Pick<SubtitleDisplayConfig, "mode" | "fontSize">,
  aspect: AspectRatioKey,
  delta: number,
): number {
  return clampFontSize(resolveEffectiveFontSize(config, aspect) + delta);
}

/**
 * Default subtitle configuration per aspect ratio:
 * - 16:9 defaults to lyrics aligned left
 * - 1:1 and 9:16 default to lyrics aligned center
 * - YouTube/Netflix subtitle sub-style defaults to static
 * - fontSize defaults to null (automatic recommended size per aspect & mode)
 */
export function defaultSubtitleConfigForAspect(
  aspect: AspectRatioKey,
): SubtitleDisplayConfig {
  return {
    mode: "lyrics",
    lyricsAlign: aspect === "16:9" ? "left" : "center",
    lyricsStyle: "wave",
    lyricsBlockBackdrop: true,
    subtitleStyle: "static",
    fontSize: null,
  };
}

function parseLegacyMode(
  raw: unknown,
): {
  mode?: SubtitleDisplayMode;
  lyricsStyle?: LyricsStyle;
  subtitleStyle?: SubtitleStyle;
} {
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s === "lyrics" || s === "lyrics-wave") {
      return { mode: "lyrics", lyricsStyle: "wave" };
    }
    if (s === "lyrics-line") {
      return { mode: "lyrics", lyricsStyle: "line" };
    }
    if (s === "lyrics-block") {
      return { mode: "lyrics", lyricsStyle: "block" };
    }
    if (s === "subtitle" || s === "subtitle-static") {
      return { mode: "subtitle", subtitleStyle: "static" };
    }
    if (s === "subtitle-wave") {
      return { mode: "subtitle", subtitleStyle: "wave" };
    }
    return {};
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const parsed = parseLegacyMode(item);
      if (parsed.mode) return parsed;
    }
  }
  return {};
}

/**
 * Canonicalize a stored/preset subtitle config for a given aspect ratio.
 * Handles missing/partial objects and migrates legacy `subtitleModes` arrays
 * (e.g. `["subtitle"]` or `["lyrics", "subtitle"]`).
 */
export function normalizeSubtitleConfig(
  raw: unknown,
  aspect: AspectRatioKey,
  legacyModes?: unknown,
): SubtitleDisplayConfig {
  const defaults = defaultSubtitleConfigForAspect(aspect);

  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const parsedFromMode = parseLegacyMode(obj.mode);
    const mode: SubtitleDisplayMode = isSubtitleDisplayMode(obj.mode)
      ? obj.mode
      : (parsedFromMode.mode ?? defaults.mode);
    const lyricsAlign: LyricsAlign = isLyricsAlign(obj.lyricsAlign)
      ? obj.lyricsAlign
      : defaults.lyricsAlign;
    const lyricsStyle: LyricsStyle = isLyricsStyle(obj.lyricsStyle)
      ? obj.lyricsStyle
      : (parsedFromMode.lyricsStyle ?? defaults.lyricsStyle);
    const lyricsBlockBackdrop: boolean =
      typeof obj.lyricsBlockBackdrop === "boolean"
        ? obj.lyricsBlockBackdrop
        : defaults.lyricsBlockBackdrop;
    const subtitleStyle: SubtitleStyle = isSubtitleStyle(obj.subtitleStyle)
      ? obj.subtitleStyle
      : (parsedFromMode.subtitleStyle ?? defaults.subtitleStyle);
    const fontSize = normalizeFontSize(obj.fontSize);
    return {
      mode,
      lyricsAlign,
      lyricsStyle,
      lyricsBlockBackdrop,
      subtitleStyle,
      fontSize,
    };
  }

  const fromRaw = parseLegacyMode(raw);
  if (fromRaw.mode) {
    return {
      ...defaults,
      mode: fromRaw.mode,
      lyricsStyle: fromRaw.lyricsStyle ?? defaults.lyricsStyle,
      subtitleStyle: fromRaw.subtitleStyle ?? defaults.subtitleStyle,
    };
  }

  const fromLegacy = parseLegacyMode(legacyModes);
  if (fromLegacy.mode) {
    return {
      ...defaults,
      mode: fromLegacy.mode,
      lyricsStyle: fromLegacy.lyricsStyle ?? defaults.lyricsStyle,
      subtitleStyle: fromLegacy.subtitleStyle ?? defaults.subtitleStyle,
    };
  }

  return { ...defaults };
}

/**
 * Resolve the concrete CLI arguments (`--subtitle-mode`, `--text-align`, `--font-size`,
 * `--lyrics-block-backdrop`) passed through Rust to `scripts/make_video.py`.
 */
export function resolveEngineSubtitleArgs(config: SubtitleDisplayConfig): {
  subtitleMode: EngineSubtitleMode;
  textAlign: LyricsAlign;
  fontSize: number | null;
  blockBackdrop: boolean;
} {
  const fontSize = normalizeFontSize(config.fontSize);
  if (config.mode === "subtitle") {
    return {
      subtitleMode:
        config.subtitleStyle === "wave" ? "subtitle-wave" : "subtitle-static",
      textAlign: isLyricsAlign(config.lyricsAlign)
        ? config.lyricsAlign
        : "center",
      fontSize,
      blockBackdrop: false,
    };
  }
  const subtitleMode: EngineSubtitleMode =
    config.lyricsStyle === "line"
      ? "lyrics-line"
      : config.lyricsStyle === "block"
        ? "lyrics-block"
        : "lyrics";
  return {
    subtitleMode,
    textAlign: isLyricsAlign(config.lyricsAlign) ? config.lyricsAlign : "left",
    fontSize,
    blockBackdrop:
      subtitleMode === "lyrics-block" && Boolean(config.lyricsBlockBackdrop),
  };
}
