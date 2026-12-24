import type { AspectRatioKey } from "./layouts";
import { STORAGE_KEYS, type StorageLike } from "../storage/migrate";

export type IntroCoverMode = "auto" | "card" | "full";
export type IntroTitlePosition = "top" | "center" | "bottom";
export type ResolvedIntroLayout = "intro-full" | "intro-card";

export interface IntroCoverConfig {
  coverMode: IntroCoverMode;
  titlePos: IntroTitlePosition;
  scrim: boolean;
  hideTitle: boolean;
}

export const COVER_ASPECT_TOLERANCE = 0.05;

export const DEFAULT_INTRO_COVER_CONFIG: IntroCoverConfig = {
  coverMode: "auto",
  titlePos: "bottom",
  scrim: true,
  hideTitle: false,
};

export function isIntroCoverMode(value: unknown): value is IntroCoverMode {
  return value === "auto" || value === "card" || value === "full";
}

export function isIntroTitlePosition(value: unknown): value is IntroTitlePosition {
  return value === "top" || value === "center" || value === "bottom";
}

export function normalizeIntroCoverConfig(raw: unknown): IntroCoverConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_INTRO_COVER_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  return {
    coverMode: isIntroCoverMode(obj.coverMode)
      ? obj.coverMode
      : DEFAULT_INTRO_COVER_CONFIG.coverMode,
    titlePos: isIntroTitlePosition(obj.titlePos)
      ? obj.titlePos
      : DEFAULT_INTRO_COVER_CONFIG.titlePos,
    scrim:
      typeof obj.scrim === "boolean"
        ? obj.scrim
        : DEFAULT_INTRO_COVER_CONFIG.scrim,
    hideTitle:
      typeof obj.hideTitle === "boolean"
        ? obj.hideTitle
        : DEFAULT_INTRO_COVER_CONFIG.hideTitle,
  };
}

export function aspectDimensions(aspect: AspectRatioKey): {
  width: number;
  height: number;
} {
  if (aspect === "16:9") return { width: 1920, height: 1080 };
  if (aspect === "9:16") return { width: 1080, height: 1920 };
  return { width: 1080, height: 1080 };
}

/**
 * Return true when a photo's aspect ratio matches the target video dimensions
 * within ±tolerance (default ±5%). Mirrors `scripts/video_render/cover_intro.py`.
 */
export function doesPhotoMatchAspect(
  photoW: number,
  photoH: number,
  targetW: number,
  targetH: number,
  tolerance = COVER_ASPECT_TOLERANCE,
): boolean {
  if (photoW <= 0 || photoH <= 0 || targetW <= 0 || targetH <= 0) {
    return false;
  }
  const photoRatio = photoW / photoH;
  const targetRatio = targetW / targetH;
  return Math.abs(photoRatio - targetRatio) / targetRatio <= tolerance;
}

export function resolveIntroCoverLayout(
  mode: IntroCoverMode,
  photoW: number,
  photoH: number,
  aspect: AspectRatioKey,
  tolerance = COVER_ASPECT_TOLERANCE,
): ResolvedIntroLayout {
  if (mode === "full") return "intro-full";
  if (mode === "card") return "intro-card";
  const { width, height } = aspectDimensions(aspect);
  return doesPhotoMatchAspect(photoW, photoH, width, height, tolerance)
    ? "intro-full"
    : "intro-card";
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function loadIntroCoverPrefs(
  storage?: StorageLike | null,
): IntroCoverConfig {
  const target = resolveStorage(storage);
  if (!target) return { ...DEFAULT_INTRO_COVER_CONFIG };
  try {
    const raw = target.getItem(STORAGE_KEYS.VIDEO_INTRO_COVER_PREFS);
    if (!raw) return { ...DEFAULT_INTRO_COVER_CONFIG };
    return normalizeIntroCoverConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_INTRO_COVER_CONFIG };
  }
}

export function saveIntroCoverPrefs(
  config: Partial<IntroCoverConfig>,
  storage?: StorageLike | null,
): IntroCoverConfig {
  const target = resolveStorage(storage);
  const current = loadIntroCoverPrefs(target);
  const next = normalizeIntroCoverConfig({ ...current, ...config });
  if (target) {
    try {
      target.setItem(STORAGE_KEYS.VIDEO_INTRO_COVER_PREFS, JSON.stringify(next));
    } catch {
      // Ignore quota / security errors
    }
  }
  return next;
}
