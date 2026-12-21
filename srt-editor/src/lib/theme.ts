/** Theme, UI font & UI scale plumbing: tokens live in styles/tokens.css, this file flips attributes. */

export type ThemeMode =
  | "clean-sky"
  | "tactile-teal"
  | "mint-sage"
  | "cozy-planner"
  | "sakura"
  | "dhamma"
  | "indigo"
  | "studio-dark"
  | "eva-01"
  | "crimson-obsidian"
  | "calm"
  | "light"
  | "dark"
  | "system";

export type ResolvedThemeMode = Exclude<ThemeMode, "system">;

export type UiFontId = "tahoma" | "leelawadee" | "ibm-plex" | "noto-sans" | "serif-sarabun";

export type UiScale = "compact" | "normal" | "large";

export const DEFAULT_UI_SCALE: UiScale = "normal";

export const UI_SCALES: readonly UiScale[] = ["compact", "normal", "large"] as const;

export interface ThemePreset {
  id: ThemeMode;
  label: string;
  labelEn: string;
  group: "light" | "dark";
  /** [background, tab/accent, status/warn] */
  swatches: [string, string, string];
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: "clean-sky", label: "Clean Sky (ขาวฟ้าสะอาดตา)", labelEn: "Clean Sky", group: "light", swatches: ["#f6f8fb", "#2563eb", "#f59e0b"] },
  { id: "tactile-teal", label: "Tactile Teal (ครีมเขียวเข้ม)", labelEn: "Tactile Teal", group: "light", swatches: ["#fdfbf7", "#006d77", "#e29578"] },
  { id: "cozy-planner", label: "Cozy Planner (ครีมน้ำตาลพาสเทล)", labelEn: "Cozy Planner", group: "light", swatches: ["#faf7f2", "#8b5e3c", "#d97706"] },
  { id: "sakura", label: "Sakura Blossom (ชมพูซากุระ)", labelEn: "Sakura Blossom", group: "light", swatches: ["#fdf6f8", "#d64d7a", "#e67e22"] },
  { id: "indigo", label: "Indigo (ขาวม่วง)", labelEn: "Indigo", group: "light", swatches: ["#f6f6fb", "#5b4fe9", "#f59e0b"] },
  { id: "calm", label: "Calm (เขียวสบายตา)", labelEn: "Calm", group: "light", swatches: ["#f3f7f6", "#3d796b", "#f59e0b"] },
  { id: "studio-dark", label: "Studio Dark (มืดเขียวมิ้นต์)", labelEn: "Studio Dark", group: "dark", swatches: ["#12161f", "#22c5a5", "#f59e0b"] },
  { id: "eva-01", label: "EVA-01 (ม่วง-เขียว-ส้ม)", labelEn: "EVA-01", group: "dark", swatches: ["#1b1429", "#5cd669", "#e86f2c"] },
  { id: "crimson-obsidian", label: "Crimson Obsidian (ดำด้าน-แดงเงา)", labelEn: "Crimson Obsidian", group: "dark", swatches: ["#121215", "#e03131", "#f59f00"] },
];

export const UI_FONT_PRESETS: Array<{ id: UiFontId; label: string; labelEn: string; css: string }> = [
  { id: "tahoma", label: "Tahoma (มาตรฐาน)", labelEn: "Tahoma (Standard)", css: '"Tahoma", "Segoe UI", sans-serif' },
  {
    id: "leelawadee",
    label: "Leelawadee UI (ไทยคมชัด)",
    labelEn: "Leelawadee UI",
    css: '"Leelawadee UI", "Segoe UI", "Tahoma", sans-serif',
  },
  {
    id: "ibm-plex",
    label: "IBM Plex Sans Thai",
    labelEn: "IBM Plex Sans Thai",
    css: '"IBM Plex Sans Thai", "Leelawadee UI", "Tahoma", sans-serif',
  },
  {
    id: "noto-sans",
    label: "Noto Sans Thai",
    labelEn: "Noto Sans Thai",
    css: '"Noto Sans Thai", "Leelawadee UI", "Tahoma", sans-serif',
  },
  {
    id: "serif-sarabun",
    label: "Sarabun / Cordia",
    labelEn: "Sarabun / Cordia",
    css: '"Sarabun", "TH Sarabun New", "Cordia New", "Leelawadee UI", sans-serif',
  },
];

export const THEME_EVENT = "srt-theme-changed";

export function isThemeMode(v: unknown): v is ThemeMode {
  return (
    v === "clean-sky" ||
    v === "tactile-teal" ||
    v === "mint-sage" ||
    v === "cozy-planner" ||
    v === "sakura" ||
    v === "dhamma" ||
    v === "indigo" ||
    v === "studio-dark" ||
    v === "eva-01" ||
    v === "crimson-obsidian" ||
    v === "calm" ||
    v === "light" ||
    v === "dark" ||
    v === "system"
  );
}

export function isUiFontId(v: unknown): v is UiFontId {
  return (
    v === "tahoma" ||
    v === "leelawadee" ||
    v === "ibm-plex" ||
    v === "noto-sans" ||
    v === "serif-sarabun"
  );
}

export function isUiScale(v: unknown): v is UiScale {
  return v === "compact" || v === "normal" || v === "large";
}

export function normalizeUiScale(
  v: unknown,
  fallback: UiScale = DEFAULT_UI_SCALE,
): UiScale {
  return isUiScale(v) ? v : fallback;
}

export function themesByGroup(group: "light" | "dark"): ThemePreset[] {
  return THEME_PRESETS.filter((p) => p.group === group);
}

function systemPrefersLight(): boolean {
  return globalThis.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;
}

export function resolveTheme(mode: ThemeMode): ResolvedThemeMode {
  return mode === "system" ? (systemPrefersLight() ? "light" : "dark") : mode;
}

/**
 * Stamps the resolved theme on <html> and announces it, so canvas consumers
 * (the waveform reads its colors at draw time) can re-read the CSS variables.
 */
export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = resolveTheme(mode);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function applyUiFont(fontId: UiFontId): void {
  const preset = UI_FONT_PRESETS.find((f) => f.id === fontId) ?? UI_FONT_PRESETS[0];
  document.documentElement.style.setProperty("--ui-font", preset.css);
  document.documentElement.style.fontFamily = preset.css;
}

export function applyUiScale(scale: UiScale): void {
  document.documentElement.dataset.uiScale = normalizeUiScale(scale);
}

/**
 * Colors for canvases that cannot use `var()` directly (wavesurfer paints on
 * canvas). Read at creation and again on THEME_EVENT.
 */
export function waveColors(): {
  wave: string;
  progress: string;
  cursor: string;
} {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) =>
    css.getPropertyValue(name).trim() || fallback;
  return {
    wave: read("--wave", "#584a3e"),
    progress: read("--wave-progress", "#d2782f"),
    cursor: read("--wave-cursor", "#f0d9c4"),
  };
}
