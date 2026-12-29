import type { StorageLike } from "../storage/migrate";
import {
  INITIAL_VIDEO_STATE,
  type VideoSliceState,
} from "../../state/videoDefaults";

export const AUTOPILOT_PROFILES_KEY =
  "soundsyncsub2vdo.autopilot-profiles";

export const AUTOPILOT_ACTIVE_PROFILE_KEY =
  "soundsyncsub2vdo.autopilot-active-profile-id";

/**
 * Full VideoTab visual/render configuration snapshot bundled inside an
 * Autopilot Job Profile (T-170). Excludes transient single-file fields
 * (`videoAudioPath`, `videoTitle`, `videoOutName`, `videoProgress`, etc.).
 */
export type AutopilotVideoSnapshot = Pick<
  VideoSliceState,
  | "videoPhotoPath"
  | "videoPhotoPaths"
  | "videoUse16x9"
  | "videoUse1x1"
  | "videoUse9x16"
  | "videoLayouts16x9"
  | "videoLayouts1x1"
  | "videoLayouts9x16"
  | "videoThemes16x9"
  | "videoThemes1x1"
  | "videoThemes9x16"
  | "videoStyle16x9"
  | "videoStyle1x1"
  | "videoStyle9x16"
  | "videoSubtitle16x9"
  | "videoSubtitle1x1"
  | "videoSubtitle9x16"
  | "videoIntroCard"
  | "videoIntroCue"
  | "videoIntroCover16x9"
  | "videoIntroCover1x1"
  | "videoIntroCover9x16"
  | "videoCoverPhoto16x9"
  | "videoCoverPhoto1x1"
  | "videoCoverPhoto9x16"
  | "videoTitleOverride16x9"
  | "videoTitleOverride1x1"
  | "videoTitleOverride9x16"
  | "videoFont"
  | "videoCycleSecs"
  | "videoEncoder"
  | "videoSpeaker"
  | "videoStripEpisodePrefix"
  | "videoTitleMode"
  | "videoTitleDelimiter"
  | "videoFps"
  | "videoBatchSaveCovers"
>;

export interface AutopilotJobProfile {
  id: string;
  name: string;
  /** Project folder path (linked to its live `autopilot-state.json`). */
  folderPath: string;
  /** Per-machine local output folder override (empty = follow VideoTab / source). */
  outputDir: string;
  /** Full VideoTab visual & render snapshot. */
  video: AutopilotVideoSnapshot;
  updatedAt: string;
}

function defaultStorage(): StorageLike | undefined {
  return typeof localStorage !== "undefined" ? localStorage : undefined;
}

function cloneSnapshot(src: AutopilotVideoSnapshot): AutopilotVideoSnapshot {
  return {
    videoPhotoPath: src.videoPhotoPath,
    videoPhotoPaths: [...src.videoPhotoPaths],
    videoUse16x9: src.videoUse16x9,
    videoUse1x1: src.videoUse1x1,
    videoUse9x16: src.videoUse9x16,
    videoLayouts16x9: [...src.videoLayouts16x9],
    videoLayouts1x1: [...src.videoLayouts1x1],
    videoLayouts9x16: [...src.videoLayouts9x16],
    videoThemes16x9: [...src.videoThemes16x9],
    videoThemes1x1: [...src.videoThemes1x1],
    videoThemes9x16: [...src.videoThemes9x16],
    videoStyle16x9: { ...src.videoStyle16x9 },
    videoStyle1x1: { ...src.videoStyle1x1 },
    videoStyle9x16: { ...src.videoStyle9x16 },
    videoSubtitle16x9: { ...src.videoSubtitle16x9 },
    videoSubtitle1x1: { ...src.videoSubtitle1x1 },
    videoSubtitle9x16: { ...src.videoSubtitle9x16 },
    videoIntroCard: src.videoIntroCard,
    videoIntroCue: src.videoIntroCue,
    videoIntroCover16x9: { ...src.videoIntroCover16x9 },
    videoIntroCover1x1: { ...src.videoIntroCover1x1 },
    videoIntroCover9x16: { ...src.videoIntroCover9x16 },
    videoCoverPhoto16x9: src.videoCoverPhoto16x9,
    videoCoverPhoto1x1: src.videoCoverPhoto1x1,
    videoCoverPhoto9x16: src.videoCoverPhoto9x16,
    videoTitleOverride16x9: src.videoTitleOverride16x9,
    videoTitleOverride1x1: src.videoTitleOverride1x1,
    videoTitleOverride9x16: src.videoTitleOverride9x16,
    videoFont: src.videoFont,
    videoCycleSecs: src.videoCycleSecs,
    videoEncoder: src.videoEncoder,
    videoSpeaker: src.videoSpeaker,
    videoStripEpisodePrefix: src.videoStripEpisodePrefix,
    videoTitleMode: src.videoTitleMode,
    videoTitleDelimiter: src.videoTitleDelimiter,
    videoFps: src.videoFps,
    videoBatchSaveCovers: src.videoBatchSaveCovers,
  };
}

/** Capture a deep-cloned VideoTab settings snapshot from the app store. */
export function captureVideoSnapshot(
  videoState: Pick<VideoSliceState, keyof AutopilotVideoSnapshot>,
): AutopilotVideoSnapshot {
  return cloneSnapshot(videoState);
}

/**
 * Convert a stored snapshot (potentially missing newer fields) into a
 * complete, deep-cloned patch ready for `useAppStore.getState().setVideoField`.
 */
export function snapshotToVideoPatch(
  snapshot: Partial<AutopilotVideoSnapshot> | null | undefined,
): AutopilotVideoSnapshot {
  const s = snapshot ?? {};
  const d = INITIAL_VIDEO_STATE;
  return {
    videoPhotoPath:
      typeof s.videoPhotoPath === "string" ? s.videoPhotoPath : d.videoPhotoPath,
    videoPhotoPaths: Array.isArray(s.videoPhotoPaths)
      ? s.videoPhotoPaths.filter((p): p is string => typeof p === "string")
      : [...d.videoPhotoPaths],
    videoUse16x9:
      typeof s.videoUse16x9 === "boolean" ? s.videoUse16x9 : d.videoUse16x9,
    videoUse1x1:
      typeof s.videoUse1x1 === "boolean" ? s.videoUse1x1 : d.videoUse1x1,
    videoUse9x16:
      typeof s.videoUse9x16 === "boolean" ? s.videoUse9x16 : d.videoUse9x16,
    videoLayouts16x9: Array.isArray(s.videoLayouts16x9)
      ? [...s.videoLayouts16x9]
      : [...d.videoLayouts16x9],
    videoLayouts1x1: Array.isArray(s.videoLayouts1x1)
      ? [...s.videoLayouts1x1]
      : [...d.videoLayouts1x1],
    videoLayouts9x16: Array.isArray(s.videoLayouts9x16)
      ? [...s.videoLayouts9x16]
      : [...d.videoLayouts9x16],
    videoThemes16x9: Array.isArray(s.videoThemes16x9)
      ? [...s.videoThemes16x9]
      : [...d.videoThemes16x9],
    videoThemes1x1: Array.isArray(s.videoThemes1x1)
      ? [...s.videoThemes1x1]
      : [...d.videoThemes1x1],
    videoThemes9x16: Array.isArray(s.videoThemes9x16)
      ? [...s.videoThemes9x16]
      : [...d.videoThemes9x16],
    videoStyle16x9: { ...d.videoStyle16x9, ...(s.videoStyle16x9 ?? {}) },
    videoStyle1x1: { ...d.videoStyle1x1, ...(s.videoStyle1x1 ?? {}) },
    videoStyle9x16: { ...d.videoStyle9x16, ...(s.videoStyle9x16 ?? {}) },
    videoSubtitle16x9: {
      ...d.videoSubtitle16x9,
      ...(s.videoSubtitle16x9 ?? {}),
    },
    videoSubtitle1x1: { ...d.videoSubtitle1x1, ...(s.videoSubtitle1x1 ?? {}) },
    videoSubtitle9x16: {
      ...d.videoSubtitle9x16,
      ...(s.videoSubtitle9x16 ?? {}),
    },
    videoIntroCard:
      typeof s.videoIntroCard === "boolean"
        ? s.videoIntroCard
        : d.videoIntroCard,
    videoIntroCue:
      s.videoIntroCue === 1 || s.videoIntroCue === 2 || s.videoIntroCue === 3
        ? s.videoIntroCue
        : d.videoIntroCue,
    videoIntroCover16x9: {
      ...d.videoIntroCover16x9,
      ...(s.videoIntroCover16x9 ?? {}),
    },
    videoIntroCover1x1: {
      ...d.videoIntroCover1x1,
      ...(s.videoIntroCover1x1 ?? {}),
    },
    videoIntroCover9x16: {
      ...d.videoIntroCover9x16,
      ...(s.videoIntroCover9x16 ?? {}),
    },
    videoCoverPhoto16x9:
      typeof s.videoCoverPhoto16x9 === "string"
        ? s.videoCoverPhoto16x9
        : d.videoCoverPhoto16x9,
    videoCoverPhoto1x1:
      typeof s.videoCoverPhoto1x1 === "string"
        ? s.videoCoverPhoto1x1
        : d.videoCoverPhoto1x1,
    videoCoverPhoto9x16:
      typeof s.videoCoverPhoto9x16 === "string"
        ? s.videoCoverPhoto9x16
        : d.videoCoverPhoto9x16,
    videoTitleOverride16x9:
      typeof s.videoTitleOverride16x9 === "string"
        ? s.videoTitleOverride16x9
        : d.videoTitleOverride16x9,
    videoTitleOverride1x1:
      typeof s.videoTitleOverride1x1 === "string"
        ? s.videoTitleOverride1x1
        : d.videoTitleOverride1x1,
    videoTitleOverride9x16:
      typeof s.videoTitleOverride9x16 === "string"
        ? s.videoTitleOverride9x16
        : d.videoTitleOverride9x16,
    videoFont: s.videoFont ?? d.videoFont,
    videoCycleSecs:
      typeof s.videoCycleSecs === "number" && s.videoCycleSecs > 0
        ? s.videoCycleSecs
        : d.videoCycleSecs,
    videoEncoder:
      s.videoEncoder === "auto" ||
      s.videoEncoder === "nvenc" ||
      s.videoEncoder === "cpu"
        ? s.videoEncoder
        : d.videoEncoder,
    videoSpeaker:
      typeof s.videoSpeaker === "string" ? s.videoSpeaker : d.videoSpeaker,
    videoStripEpisodePrefix:
      typeof s.videoStripEpisodePrefix === "boolean"
        ? s.videoStripEpisodePrefix
        : d.videoStripEpisodePrefix,
    videoTitleMode: s.videoTitleMode ?? d.videoTitleMode,
    videoTitleDelimiter:
      typeof s.videoTitleDelimiter === "string"
        ? s.videoTitleDelimiter
        : d.videoTitleDelimiter,
    videoFps:
      typeof s.videoFps === "number" && s.videoFps > 0
        ? s.videoFps
        : d.videoFps,
    videoBatchSaveCovers:
      typeof s.videoBatchSaveCovers === "boolean"
        ? s.videoBatchSaveCovers
        : d.videoBatchSaveCovers,
  };
}

/** Generate a unique profile ID. */
export function generateProfileId(): string {
  return `ap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Suggest a default profile name from `folderPath`, deduplicating against existing names. */
export function suggestProfileName(
  folderPath: string,
  existingNames: readonly string[],
  fallbackPrefix = "Job",
): string {
  const trimmed = folderPath.replace(/[\\/]+$/, "").trim();
  const segments = trimmed.split(/[\\/]/).filter(Boolean);
  const base = segments.length > 0 ? segments[segments.length - 1] : fallbackPrefix;

  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;

  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})`;
}

/** Create a new `AutopilotJobProfile`. */
export function createAutopilotProfile(input: {
  name: string;
  folderPath: string;
  outputDir: string;
  video: AutopilotVideoSnapshot;
  id?: string;
  nowIso?: string;
}): AutopilotJobProfile {
  return {
    id: input.id?.trim() || generateProfileId(),
    name: input.name.trim() || "Untitled Job",
    folderPath: input.folderPath.trim(),
    outputDir: input.outputDir.trim(),
    video: cloneSnapshot(input.video),
    updatedAt: input.nowIso ?? new Date().toISOString(),
  };
}

/** Insert or replace a profile by `id`. */
export function upsertAutopilotProfile(
  profiles: readonly AutopilotJobProfile[],
  profile: AutopilotJobProfile,
): AutopilotJobProfile[] {
  const idx = profiles.findIndex((p) => p.id === profile.id);
  if (idx === -1) return [...profiles, profile];
  const next = [...profiles];
  next[idx] = profile;
  return next;
}

/** Patch an existing profile by `id`. */
export function updateAutopilotProfile(
  profiles: readonly AutopilotJobProfile[],
  id: string,
  patch: Partial<
    Pick<AutopilotJobProfile, "name" | "folderPath" | "outputDir" | "video">
  >,
  nowIso: string = new Date().toISOString(),
): AutopilotJobProfile[] {
  return profiles.map((p) => {
    if (p.id !== id) return p;
    return {
      ...p,
      ...(patch.name !== undefined ? { name: patch.name.trim() || p.name } : {}),
      ...(patch.folderPath !== undefined
        ? { folderPath: patch.folderPath.trim() }
        : {}),
      ...(patch.outputDir !== undefined
        ? { outputDir: patch.outputDir.trim() }
        : {}),
      ...(patch.video !== undefined ? { video: cloneSnapshot(patch.video) } : {}),
      updatedAt: nowIso,
    };
  });
}

/** Rename a profile by `id` (no-op if `newName` is blank). */
export function renameAutopilotProfile(
  profiles: readonly AutopilotJobProfile[],
  id: string,
  newName: string,
  nowIso: string = new Date().toISOString(),
): AutopilotJobProfile[] {
  const clean = newName.trim();
  if (!clean) return [...profiles];
  return updateAutopilotProfile(profiles, id, { name: clean }, nowIso);
}

/** Remove a profile by `id`. */
export function deleteAutopilotProfile(
  profiles: readonly AutopilotJobProfile[],
  id: string,
): AutopilotJobProfile[] {
  return profiles.filter((p) => p.id !== id);
}

/** Find a profile by `id`. */
export function findAutopilotProfile(
  profiles: readonly AutopilotJobProfile[],
  id: string | null | undefined,
): AutopilotJobProfile | null {
  if (!id) return null;
  return profiles.find((p) => p.id === id) ?? null;
}

/** Load saved Autopilot job profiles from `localStorage`. */
export function loadAutopilotProfiles(
  storage: StorageLike | undefined = defaultStorage(),
): AutopilotJobProfile[] {
  try {
    const raw = storage?.getItem(AUTOPILOT_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: AutopilotJobProfile[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      if (typeof obj.id !== "string" || !obj.id.trim()) continue;
      if (typeof obj.name !== "string" || !obj.name.trim()) continue;
      out.push({
        id: obj.id.trim(),
        name: obj.name.trim(),
        folderPath: typeof obj.folderPath === "string" ? obj.folderPath : "",
        outputDir: typeof obj.outputDir === "string" ? obj.outputDir : "",
        video: snapshotToVideoPatch(
          (obj.video ?? {}) as Partial<AutopilotVideoSnapshot>,
        ),
        updatedAt:
          typeof obj.updatedAt === "string"
            ? obj.updatedAt
            : new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Persist Autopilot job profiles to `localStorage`. */
export function saveAutopilotProfiles(
  profiles: readonly AutopilotJobProfile[],
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(AUTOPILOT_PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // ignore storage errors
  }
}

/** Load the active profile ID from `localStorage`. */
export function loadActiveAutopilotProfileId(
  storage: StorageLike | undefined = defaultStorage(),
): string | null {
  try {
    const id = storage?.getItem(AUTOPILOT_ACTIVE_PROFILE_KEY)?.trim();
    return id || null;
  } catch {
    return null;
  }
}

/** Persist (or clear) the active profile ID in `localStorage`. */
export function saveActiveAutopilotProfileId(
  id: string | null,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    const clean = id?.trim();
    if (clean) storage?.setItem(AUTOPILOT_ACTIVE_PROFILE_KEY, clean);
    else storage?.removeItem(AUTOPILOT_ACTIVE_PROFILE_KEY);
  } catch {
    // ignore storage errors
  }
}
