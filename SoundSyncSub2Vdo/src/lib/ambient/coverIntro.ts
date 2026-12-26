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

export type PerAspectIntroCoverPrefs = Record<AspectRatioKey, IntroCoverConfig>;

export const COVER_ASPECT_TOLERANCE = 0.05;

export const DEFAULT_INTRO_COVER_CONFIG: IntroCoverConfig = {
  coverMode: "auto",
  titlePos: "bottom",
  scrim: true,
  hideTitle: false,
};

export function createDefaultPerAspectIntroCover(): PerAspectIntroCoverPrefs {
  return {
    "16:9": { ...DEFAULT_INTRO_COVER_CONFIG },
    "1:1": { ...DEFAULT_INTRO_COVER_CONFIG },
    "9:16": { ...DEFAULT_INTRO_COVER_CONFIG },
  };
}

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

export function normalizePerAspectIntroCover(
  raw: unknown,
): PerAspectIntroCoverPrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createDefaultPerAspectIntroCover();
  }
  const obj = raw as Record<string, unknown>;
  const hasAspectKeys = "16:9" in obj || "1:1" in obj || "9:16" in obj;
  if (hasAspectKeys) {
    return {
      "16:9": normalizeIntroCoverConfig(obj["16:9"]),
      "1:1": normalizeIntroCoverConfig(obj["1:1"]),
      "9:16": normalizeIntroCoverConfig(obj["9:16"]),
    };
  }
  // Legacy flat snapshot migration: copy the single config to all three ratios.
  const hasLegacyKeys =
    "coverMode" in obj ||
    "titlePos" in obj ||
    "scrim" in obj ||
    "hideTitle" in obj;
  if (hasLegacyKeys) {
    const migrated = normalizeIntroCoverConfig(obj);
    return {
      "16:9": { ...migrated },
      "1:1": { ...migrated },
      "9:16": { ...migrated },
    };
  }
  return createDefaultPerAspectIntroCover();
}

/**
 * Resolve the cover photo for a specific aspect ratio job.
 * When a dedicated cover photo is set, it is used for the intro only.
 * When unset, falls back to the first shared body photo (`bodyPhotos[0]`).
 */
export function resolveJobCoverPhoto(
  aspectCoverPhoto: string | undefined,
  bodyPhotos: string[],
): { coverPhoto: string; isDedicatedCover: boolean } {
  const dedicated = (aspectCoverPhoto ?? "").trim();
  if (dedicated) {
    return { coverPhoto: dedicated, isDedicatedCover: true };
  }
  return { coverPhoto: bodyPhotos[0] ?? "", isDedicatedCover: false };
}

export function loadPerAspectIntroCoverPrefs(
  storage?: StorageLike | null,
): PerAspectIntroCoverPrefs {
  const target = resolveStorage(storage);
  if (!target) return createDefaultPerAspectIntroCover();
  try {
    const raw = target.getItem(STORAGE_KEYS.VIDEO_INTRO_COVER_PREFS);
    if (!raw) return createDefaultPerAspectIntroCover();
    return normalizePerAspectIntroCover(JSON.parse(raw));
  } catch {
    return createDefaultPerAspectIntroCover();
  }
}

export function savePerAspectIntroCoverPrefs(
  patch: Partial<Record<AspectRatioKey, Partial<IntroCoverConfig>>>,
  storage?: StorageLike | null,
): PerAspectIntroCoverPrefs {
  const target = resolveStorage(storage);
  const current = loadPerAspectIntroCoverPrefs(target);
  const next: PerAspectIntroCoverPrefs = {
    "16:9": normalizeIntroCoverConfig({ ...current["16:9"], ...patch["16:9"] }),
    "1:1": normalizeIntroCoverConfig({ ...current["1:1"], ...patch["1:1"] }),
    "9:16": normalizeIntroCoverConfig({ ...current["9:16"], ...patch["9:16"] }),
  };
  if (target) {
    try {
      target.setItem(STORAGE_KEYS.VIDEO_INTRO_COVER_PREFS, JSON.stringify(next));
    } catch {
      // Ignore quota / security errors
    }
  }
  return next;
}

export function loadIntroCoverPrefs(
  storage?: StorageLike | null,
): IntroCoverConfig {
  return loadPerAspectIntroCoverPrefs(storage)["16:9"];
}

export function saveIntroCoverPrefs(
  config: Partial<IntroCoverConfig>,
  storage?: StorageLike | null,
): IntroCoverConfig {
  const saved = savePerAspectIntroCoverPrefs(
    { "16:9": config, "1:1": config, "9:16": config },
    storage,
  );
  return saved["16:9"];
}
