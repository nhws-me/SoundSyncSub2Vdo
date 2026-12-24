import { STORAGE_KEYS, migrateLegacyStorage } from "../lib/storage/migrate";
import {
  DEFAULT_TRANSLATION,
  type TranslationSettings,
} from "../lib/translate/types";
import {
  DEFAULT_TRANSCRIPTION,
  type TranscriptionSettings,
} from "../lib/transcribe/types";
import { DEFAULT_BUDGET, type BudgetSettings } from "../lib/budget/usage";
import {
  DEFAULT_BATCH_OPTIONS,
  type BatchOptions,
} from "../lib/batch/queue";
import {
  DEFAULT_ALIGNMENT,
  type AlignmentSettings,
} from "../lib/align/types";
import type { ModelProfile } from "../lib/profiles";
import {
  DEFAULT_CAPTION_LAYERS,
  normalizeLayer,
  type CaptionLayer,
} from "../lib/captions/types";
import {
  DEFAULT_EXPORT_PATTERN,
  DEFAULT_EXPORT_PREFIX,
} from "../lib/srt/naming";
import { isUiLanguage, type UiLanguage } from "../lib/i18n";
import {
  DEFAULT_UI_SCALE,
  isThemeMode,
  isUiFontId,
  isUiScale,
  type ThemeMode,
  type UiFontId,
  type UiScale,
} from "../lib/theme";
import { migrateLegacySettings } from "../lib/settings/legacy";
import { setSetting } from "../lib/db/projects";

/** `top` stacks the player above the blocks; `side` puts it in a column, which suits 9:16 video. */
export type Layout = "top" | "side";

export interface Settings {
  transcription: TranscriptionSettings;
  layout: Layout;
  /** Color theme; `system` follows the OS preference live. */
  theme: ThemeMode;
  /** UI font preset across the entire app. */
  uiFont: UiFontId;
  /** UI density / scale across the entire app (`compact` | `normal` | `large`). */
  uiScale: UiScale;
  /** Width of the player column in the `side` layout, pixels. */
  sidebarWidth: number;
  /** Width of the process log column, pixels. */
  processWidth: number;
  /** Max height of the video in the `top` layout, pixels. */
  mediaHeight: number;
  /** Language of the app's own interface. */
  uiLanguage: UiLanguage;
  /** Show the translated lines under each block's source text. */
  showTranslations: boolean;
  /** Languages stacked under the source line on the video overlay. */
  overlayLanguages: string[];
  /** Prepended verbatim to every exported file name. */
  exportPrefix: string;
  /** Token pattern for exported file names — see `lib/srt/naming.ts`. */
  exportPattern: string;
  translation: TranslationSettings;
  /** Saved model/prompt bundles; local-only, never exported. */
  profiles: ModelProfile[];
  /** Stacked caption lines burned in by the Caption Studio. */
  captionLayers: CaptionLayer[];
  /** Monthly API budget cap and token pricing. */
  budget: BudgetSettings;
  /** Default options for the Batch Queue dialog. */
  batchOptions: BatchOptions;
  /** Local forced-alignment settings (faster-whisper / Whisper HTTP). */
  alignment: AlignmentSettings;
  /** Show or hide the audio waveform in PlayerPane. */
  showWaveform: boolean;
  /** Show or hide the right-side Process log panel. */
  showProcessPanel: boolean;
  /** Optional YouTube Data API v3 upload settings. */
  youtube?: {
    clientId: string;
    clientSecret: string;
    defaultPrivacy: "private" | "unlisted" | "public";
    defaultTags: string;
    defaultDescription: string;
  };
  /** Default caption & hashtags for TikTok uploads (separate from YouTube). */
  tiktok?: {
    defaultCaption: string;
    defaultHashtags: string;
  };
}

export const SETTINGS_KEY = STORAGE_KEYS.SETTINGS;

/** First run follows the OS language when the app is available in it. */
function detectUiLanguage(): UiLanguage {
  const tag = (globalThis.navigator?.language ?? "en").slice(0, 2).toLowerCase();
  return isUiLanguage(tag) ? tag : "en";
}

export const DEFAULT_SETTINGS: Settings = {
  transcription: DEFAULT_TRANSCRIPTION,
  layout: "top",
  theme: "clean-sky",
  uiFont: "leelawadee",
  uiScale: DEFAULT_UI_SCALE,
  sidebarWidth: 360,
  processWidth: 320,
  mediaHeight: 260,
  uiLanguage: detectUiLanguage(),
  showTranslations: true,
  overlayLanguages: [],
  exportPrefix: DEFAULT_EXPORT_PREFIX,
  exportPattern: DEFAULT_EXPORT_PATTERN,
  translation: DEFAULT_TRANSLATION,
  profiles: [],
  captionLayers: DEFAULT_CAPTION_LAYERS,
  budget: DEFAULT_BUDGET,
  batchOptions: DEFAULT_BATCH_OPTIONS,
  alignment: DEFAULT_ALIGNMENT,
  showWaveform: true,
  showProcessPanel: true,
  youtube: {
    clientId: "",
    clientSecret: "",
    defaultPrivacy: "private",
    defaultTags: "ธรรมะ, เคสสตั๊ดดี้",
    defaultDescription: "",
  },
  tiktok: {
    defaultCaption: "",
    defaultHashtags: "#ธรรมะ #เคสสตั๊ดดี้",
  },
};

/**
 * Read caption layers out of a stored snapshot: the new array as-is (each
 * layer filled to the full shape), or the pre-0.4 single `captionStyle` object
 * wrapped in a one-element list, or the default.
 */
function migrateCaptionLayers(
  current: Partial<Settings> & Record<string, unknown>,
  base: Settings,
): CaptionLayer[] {
  if (Array.isArray(current.captionLayers)) {
    const layers = current.captionLayers.map(normalizeLayer);
    return layers.length > 0 ? layers : base.captionLayers;
  }
  const legacy = current.captionStyle as Partial<CaptionLayer> | undefined;
  if (legacy && typeof legacy === "object") return [normalizeLayer(legacy)];
  return base.captionLayers;
}

/**
 * Shallow-merge would replace the whole `translation` object when a stored
 * snapshot predates a field, so nested settings are merged one level deeper.
 */
export function mergeSettings(
  base: Settings,
  patch: Partial<Settings> | null | undefined,
): Settings {
  if (!patch) return base;
  const current = migrateLegacySettings(
    patch as Partial<Settings> & Record<string, unknown>,
  );
  const merged = {
    ...base,
    ...current,
    transcription: { ...base.transcription, ...(current.transcription ?? {}) },
    translation: { ...base.translation, ...(current.translation ?? {}) },
    captionLayers: migrateCaptionLayers(current, base),
    budget: {
      ...base.budget,
      ...(current.budget ?? {}),
      pricing: {
        ...base.budget.pricing,
        ...(current.budget?.pricing ?? {}),
      },
    },
    batchOptions: { ...base.batchOptions, ...(current.batchOptions ?? {}) },
    alignment: { ...base.alignment, ...(current.alignment ?? {}) },
    youtube: base.youtube
      ? { ...base.youtube, ...(current.youtube ?? {}) }
      : current.youtube,
    tiktok: base.tiktok
      ? { ...base.tiktok, ...(current.tiktok ?? {}) }
      : current.tiktok,
  };
  // A stored snapshot could carry anything; the attribute ends up on <html>.
  if (!isThemeMode(merged.theme)) merged.theme = base.theme;
  if (!isUiFontId(merged.uiFont)) merged.uiFont = base.uiFont;
  if (!isUiScale(merged.uiScale)) merged.uiScale = base.uiScale;
  return merged;
}

/**
 * Synchronous first paint comes from `localStorage`; SQLite is the durable copy
 * and overrides it right after launch (see `hydrateSettings`).
 */
export function loadSettings(): Settings {
  migrateLegacyStorage();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw
      ? mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw) as Partial<Settings>)
      : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function persistSettings(settings: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* private mode — SQLite still has it */
  }
  // Fire-and-forget: outside Tauri (plain `bun run dev`) there is no backend.
  void setSetting(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
}
