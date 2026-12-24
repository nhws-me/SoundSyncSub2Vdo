import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type Settings } from "../../state/settings";
import {
  SETTINGS_BACKUP_APP,
  SETTINGS_BACKUP_FORMAT_VERSION,
  buildSettingsBackup,
  countGlossaryTerms,
  parseSettingsBackup,
  serializeSettingsBackup,
  stripApiKeys,
} from "./backup";

function makeSampleSettings(): Settings {
  return {
    ...DEFAULT_SETTINGS,
    theme: "cozy-planner",
    uiLanguage: "th",
    transcription: {
      ...DEFAULT_SETTINGS.transcription,
      apiKey: "AIza-secret-gemini-key",
      vocabulary: "ธรรมะ, เคสสตั๊ดดี้\nฝันในฝัน => ฝันในฝัน",
    },
    translation: {
      ...DEFAULT_SETTINGS.translation,
      apiKey: "sk-secret-translation-key",
    },
    profiles: [
      {
        id: "p1",
        name: "Work Profile",
        transcription: {
          provider: "gemini",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "profile-secret-1",
          model: "gemini-2.5-flash",
          prompt: "p",
          chunkSecs: 300,
          agentCmd: "",
        },
        translation: {
          provider: "openai",
          baseUrl: "https://api.openai.com",
          apiKey: "profile-secret-2",
          model: "gpt-4o-mini",
          prompt: "t",
        },
      },
    ],
    youtube: {
      clientId: "yt-client-id",
      clientSecret: "yt-client-secret",
      defaultPrivacy: "unlisted",
      defaultTags: "ธรรมะ",
      defaultDescription: "desc",
    },
  };
}

describe("settings backup", () => {
  it("counts unique glossary terms safely", () => {
    expect(countGlossaryTerms("")).toBe(0);
    expect(countGlossaryTerms(undefined)).toBe(0);
    expect(countGlossaryTerms("ธรรมะ, เคสสตั๊ดดี้\nคำผิด => ธรรมะ")).toBe(2);
  });

  it("strips API keys, client secrets, and profiles while keeping vocabulary", () => {
    const sample = makeSampleSettings();
    const stripped = stripApiKeys(sample);

    expect(stripped.transcription.apiKey).toBe("");
    expect(stripped.translation.apiKey).toBe("");
    expect(stripped.youtube?.clientSecret).toBe("");
    expect(stripped.youtube?.clientId).toBe("yt-client-id");
    expect(stripped.profiles).toEqual([]);
    expect(stripped.transcription.vocabulary).toBe(
      sample.transcription.vocabulary,
    );
    // Original object must not be mutated
    expect(sample.transcription.apiKey).toBe("AIza-secret-gemini-key");
  });

  it("excludes API keys by default when building a backup", () => {
    const sample = makeSampleSettings();
    const envelope = buildSettingsBackup(sample, {
      version: "2.0.0",
      exportedAt: "2026-12-24T12:00:00.000Z",
    });

    expect(envelope.app).toBe(SETTINGS_BACKUP_APP);
    expect(envelope.formatVersion).toBe(SETTINGS_BACKUP_FORMAT_VERSION);
    expect(envelope.version).toBe("2.0.0");
    expect(envelope.exportedAt).toBe("2026-12-24T12:00:00.000Z");
    expect(envelope.apiKeysExcluded).toBe(true);
    expect(envelope.settings.transcription?.apiKey).toBe("");
    expect(envelope.settings.translation?.apiKey).toBe("");
    expect(envelope.settings.youtube?.clientSecret).toBe("");
    expect(envelope.settings.profiles).toEqual([]);
    expect(envelope.settings.transcription?.vocabulary).toBe(
      sample.transcription.vocabulary,
    );
  });

  it("includes API keys when includeApiKeys is true", () => {
    const sample = makeSampleSettings();
    const raw = serializeSettingsBackup(sample, {
      includeApiKeys: true,
      version: "2.0.0",
    });
    const parsed = parseSettingsBackup(raw, DEFAULT_SETTINGS);

    expect(parsed.apiKeysExcluded).toBe(false);
    expect(parsed.preservedExistingApiKeys).toBe(false);
    expect(parsed.settings.transcription.apiKey).toBe("AIza-secret-gemini-key");
    expect(parsed.settings.translation.apiKey).toBe(
      "sk-secret-translation-key",
    );
    expect(parsed.settings.youtube?.clientSecret).toBe("yt-client-secret");
    expect(parsed.settings.profiles).toHaveLength(1);
    expect(parsed.settings.transcription.vocabulary).toBe(
      sample.transcription.vocabulary,
    );
  });

  it("preserves existing API keys when importing a key-excluded backup", () => {
    const current = makeSampleSettings();
    const exported = {
      ...DEFAULT_SETTINGS,
      theme: "studio-dark" as const,
      transcription: {
        ...DEFAULT_SETTINGS.transcription,
        vocabulary: "คำใหม่",
      },
    };
    const raw = serializeSettingsBackup(exported, { includeApiKeys: false });

    const result = parseSettingsBackup(raw, DEFAULT_SETTINGS, current);

    expect(result.apiKeysExcluded).toBe(true);
    expect(result.preservedExistingApiKeys).toBe(true);
    expect(result.settings.theme).toBe("studio-dark");
    expect(result.settings.transcription.vocabulary).toBe("คำใหม่");
    expect(result.settings.transcription.apiKey).toBe("AIza-secret-gemini-key");
    expect(result.settings.translation.apiKey).toBe(
      "sk-secret-translation-key",
    );
    expect(result.settings.youtube?.clientSecret).toBe("yt-client-secret");
    expect(result.settings.profiles).toHaveLength(1);
  });

  it("supports legacy raw JSON snapshots and routes through mergeSettings", () => {
    const legacyJson = JSON.stringify({
      theme: "not-a-real-theme",
      overlayLanguage: "en",
      apiKey: "legacy-key",
      chunkSecs: 120,
    });

    const result = parseSettingsBackup(legacyJson, DEFAULT_SETTINGS);

    expect(result.settings.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(result.settings.overlayLanguages).toEqual(["en"]);
    expect(result.settings.transcription.apiKey).toBe("legacy-key");
    expect(result.settings.transcription.chunkSecs).toBe(120);
  });

  it("rejects non-object JSON and invalid settings field", () => {
    expect(() => parseSettingsBackup("[]", DEFAULT_SETTINGS)).toThrow();
    expect(() => parseSettingsBackup('"hello"', DEFAULT_SETTINGS)).toThrow();
    expect(() =>
      parseSettingsBackup(JSON.stringify({ settings: "bad" }), DEFAULT_SETTINGS),
    ).toThrow();
    expect(() => parseSettingsBackup("{broken", DEFAULT_SETTINGS)).toThrow();
  });
});
