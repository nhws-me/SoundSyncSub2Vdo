import { parseGlossary } from "../align/glossary";
import { mergeSettings, type Settings } from "../../state/settings";

export const SETTINGS_BACKUP_APP = "SoundSyncSub2Vdo";
export const SETTINGS_BACKUP_FORMAT_VERSION = 1;

export interface SettingsBackupEnvelope {
  app: typeof SETTINGS_BACKUP_APP;
  formatVersion: typeof SETTINGS_BACKUP_FORMAT_VERSION;
  version: string;
  exportedAt: string;
  apiKeysExcluded: boolean;
  settings: Partial<Settings>;
}

export interface ExportSettingsOptions {
  /** Whether to include API keys, client secrets, and local profiles. Defaults to `false`. */
  includeApiKeys?: boolean;
  /** App version string stored in the backup metadata. */
  version?: string;
  /** ISO timestamp override for deterministic tests. */
  exportedAt?: string;
}

export interface ImportSettingsResult {
  settings: Settings;
  apiKeysExcluded: boolean;
  preservedExistingApiKeys: boolean;
  version?: string;
  exportedAt?: string;
}

/** Count unique glossary terms / rules configured in `transcription.vocabulary`. */
export function countGlossaryTerms(vocabulary?: string): number {
  if (!vocabulary || !vocabulary.trim()) return 0;
  return parseGlossary(vocabulary).vocabTerms.length;
}

/**
 * Return a copy of `settings` with sensitive credentials stripped:
 * - `transcription.apiKey`
 * - `translation.apiKey`
 * - `youtube.clientSecret`
 * - `profiles` (each profile stage can carry its own API key)
 *
 * Non-sensitive fields such as `transcription.vocabulary` are preserved.
 */
export function stripApiKeys(settings: Settings): Settings {
  return {
    ...settings,
    transcription: {
      ...settings.transcription,
      apiKey: "",
    },
    translation: {
      ...settings.translation,
      apiKey: "",
    },
    profiles: [],
    youtube: settings.youtube
      ? {
          ...settings.youtube,
          clientSecret: "",
        }
      : settings.youtube,
  };
}

/** Build a structured backup envelope ready for serialization. */
export function buildSettingsBackup(
  settings: Settings,
  options: ExportSettingsOptions = {},
): SettingsBackupEnvelope {
  const includeApiKeys = options.includeApiKeys === true;
  const payloadSettings = includeApiKeys ? settings : stripApiKeys(settings);
  return {
    app: SETTINGS_BACKUP_APP,
    formatVersion: SETTINGS_BACKUP_FORMAT_VERSION,
    version: options.version ?? "unknown",
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    apiKeysExcluded: !includeApiKeys,
    settings: payloadSettings,
  };
}

/** Serialize settings (and custom glossary) into formatted JSON. */
export function serializeSettingsBackup(
  settings: Settings,
  options: ExportSettingsOptions = {},
): string {
  return JSON.stringify(buildSettingsBackup(settings, options), null, 2);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Parse and validate a backup `.json` file, run it through `mergeSettings`
 * (including legacy field migrations), and optionally preserve the user's
 * existing API keys when importing a key-stripped backup.
 */
export function parseSettingsBackup(
  raw: string,
  baseSettings: Settings,
  currentSettings?: Settings,
): ImportSettingsResult {
  const parsed: unknown = JSON.parse(raw);
  if (!isPlainObject(parsed)) {
    throw new Error("Invalid backup JSON: expected an object");
  }

  let incoming: Partial<Settings>;
  let apiKeysExcluded = false;
  let version: string | undefined;
  let exportedAt: string | undefined;

  if ("settings" in parsed && parsed.settings !== undefined) {
    if (!isPlainObject(parsed.settings)) {
      throw new Error("Invalid backup JSON: 'settings' must be an object");
    }
    incoming = parsed.settings as Partial<Settings>;
    apiKeysExcluded = parsed.apiKeysExcluded === true;
    version = typeof parsed.version === "string" ? parsed.version : undefined;
    exportedAt =
      typeof parsed.exportedAt === "string" ? parsed.exportedAt : undefined;
  } else {
    incoming = parsed as Partial<Settings>;
  }

  const merged = mergeSettings(baseSettings, incoming);

  let preservedExistingApiKeys = false;
  if (apiKeysExcluded && currentSettings) {
    const keepTranscriptionKey =
      !merged.transcription.apiKey && !!currentSettings.transcription.apiKey;
    const keepTranslationKey =
      !merged.translation.apiKey && !!currentSettings.translation.apiKey;
    const keepYoutubeSecret =
      !!currentSettings.youtube?.clientSecret &&
      !merged.youtube?.clientSecret;
    const keepProfiles =
      merged.profiles.length === 0 && currentSettings.profiles.length > 0;

    if (
      keepTranscriptionKey ||
      keepTranslationKey ||
      keepYoutubeSecret ||
      keepProfiles
    ) {
      preservedExistingApiKeys = true;
      return {
        settings: {
          ...merged,
          transcription: {
            ...merged.transcription,
            apiKey: keepTranscriptionKey
              ? currentSettings.transcription.apiKey
              : merged.transcription.apiKey,
          },
          translation: {
            ...merged.translation,
            apiKey: keepTranslationKey
              ? currentSettings.translation.apiKey
              : merged.translation.apiKey,
          },
          profiles: keepProfiles ? currentSettings.profiles : merged.profiles,
          youtube:
            keepYoutubeSecret && merged.youtube && currentSettings.youtube
              ? {
                  ...merged.youtube,
                  clientSecret: currentSettings.youtube.clientSecret,
                }
              : merged.youtube,
        },
        apiKeysExcluded,
        preservedExistingApiKeys,
        version,
        exportedAt,
      };
    }
  }

  return {
    settings: merged,
    apiKeysExcluded,
    preservedExistingApiKeys,
    version,
    exportedAt,
  };
}
