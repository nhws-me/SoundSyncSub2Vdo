import { useState } from "react";
import { ModelIcon } from "@lobehub/icons";
import { Languages, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ProviderLogo } from "../ProviderLogo";
import type { Settings } from "../../state/store";
import { toast } from "../../state/toasts";
import { useT } from "../../state/useT";
import { DEFAULT_PROMPT } from "../../lib/gemini/prompt";
import {
  MAX_CHUNK_SECS,
  MIN_CHUNK_SECS,
  RECOMMENDED_TRANSCRIBE_MODEL,
  TRANSCRIBE_PROVIDERS,
} from "../../lib/transcribe/types";
import type { AcpAgent } from "../../lib/transcribe/acp";
import { applySettingsProfile, profileFromSettings } from "../../lib/profiles";
import {
  DEFAULT_TRANSLATION_PROMPT,
  MAX_BATCH_SIZE,
  MAX_CONTEXT_BLOCKS,
  MIN_BATCH_SIZE,
  type TranslationSettings,
} from "../../lib/translate/types";
import {
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  type ProviderId,
} from "../../lib/translate/providers";
import { SUBTITLE_LANGUAGES, languageLabel } from "../../lib/i18n/languages";
import { ProviderFields, type StageUi } from "./ProviderFields";

interface SettingsTranscriptionTabProps {
  draft: Settings;
  ui: StageUi;
  acpAgents: AcpAgent[] | null;
  onChangeProvider: (id: ProviderId) => void;
  onPatchStage: (fields: Record<string, unknown>) => void;
  onPatchUi: (fields: Partial<StageUi>) => void;
  onDetect: () => void;
  onRunTest: () => void;
}

export function SettingsTranscriptionTab({
  draft,
  ui,
  acpAgents,
  onChangeProvider,
  onPatchStage,
  onPatchUi,
  onDetect,
  onRunTest,
}: SettingsTranscriptionTabProps) {
  const t = useT();
  return (
    <>
      <ProviderFields
        stage="transcription"
        cfg={draft.transcription}
        agentCmd={draft.transcription.agentCmd}
        ui={ui}
        acpAgents={acpAgents}
        providers={{
          local: TRANSCRIBE_PROVIDERS.filter((p) => p.local),
          cloud: TRANSCRIBE_PROVIDERS.filter((p) => !p.local),
        }}
        onChangeProvider={onChangeProvider}
        onPatchStage={onPatchStage}
        onPatchUi={onPatchUi}
        onDetect={onDetect}
        onRunTest={onRunTest}
      />
      <small className="muted">
        {draft.transcription.provider === "acp"
          ? t("settings.acpProviderHint")
          : `${t("settings.recommendedModel", {
              model: RECOMMENDED_TRANSCRIBE_MODEL,
            })} ${t("settings.audioModelHint")}`}
      </small>
      <label>
        {t("settings.chunk")}
        <input
          type="number"
          value={draft.transcription.chunkSecs}
          min={MIN_CHUNK_SECS}
          max={MAX_CHUNK_SECS}
          onChange={(e) => onPatchStage({ chunkSecs: Number(e.target.value) })}
        />
      </label>
      <label>
        {t("settings.prompt")}
        <textarea
          rows={9}
          value={draft.transcription.prompt}
          onChange={(e) => onPatchStage({ prompt: e.target.value })}
        />
      </label>
      <button onClick={() => onPatchStage({ prompt: DEFAULT_PROMPT })}>
        <RotateCcw size={14} /> {t("settings.resetPrompt")}
      </button>
    </>
  );
}

interface SettingsTranslationTabProps {
  draft: Settings;
  ui: StageUi;
  onChangeProvider: (id: ProviderId) => void;
  onPatchTranslation: (fields: Partial<TranslationSettings>) => void;
  onPatchUi: (fields: Partial<StageUi>) => void;
  onDetect: () => void;
  onRunTest: () => void;
}

export function SettingsTranslationTab({
  draft,
  ui,
  onChangeProvider,
  onPatchTranslation,
  onPatchUi,
  onDetect,
  onRunTest,
}: SettingsTranslationTabProps) {
  const t = useT();
  const toggleTarget = (code: string) =>
    onPatchTranslation({
      targets: draft.translation.targets.includes(code)
        ? draft.translation.targets.filter((c) => c !== code)
        : [...draft.translation.targets, code],
    });

  return (
    <>
      <ProviderFields
        stage="translation"
        cfg={draft.translation}
        agentCmd={draft.transcription.agentCmd}
        ui={ui}
        acpAgents={null}
        providers={{ local: LOCAL_PROVIDERS, cloud: CLOUD_PROVIDERS }}
        onChangeProvider={onChangeProvider}
        onPatchStage={(fields) =>
          onPatchTranslation(fields as Partial<TranslationSettings>)
        }
        onPatchUi={onPatchUi}
        onDetect={onDetect}
        onRunTest={onRunTest}
      />

      <label>
        {t("settings.sourceLanguage")}
        <select
          value={draft.translation.sourceLanguage}
          onChange={(e) =>
            onPatchTranslation({ sourceLanguage: e.target.value })
          }
        >
          <option value="">{t("settings.sourceAuto")}</option>
          {SUBTITLE_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {languageLabel(l.code)}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="language-picker">
        <legend>
          <Languages size={13} /> {t("settings.targetLanguages")}
        </legend>
        <div className="language-grid">
          {SUBTITLE_LANGUAGES.map((l) => (
            <label key={l.code} className="check">
              <input
                type="checkbox"
                checked={draft.translation.targets.includes(l.code)}
                onChange={() => toggleTarget(l.code)}
              />
              {l.native} <span className="muted">({l.code})</span>
            </label>
          ))}
        </div>
        <small className="muted">{t("settings.targetHint")}</small>
      </fieldset>

      <label>
        {t("settings.contextBlocks")}
        <input
          type="number"
          min={0}
          max={MAX_CONTEXT_BLOCKS}
          value={draft.translation.contextBlocks}
          onChange={(e) =>
            onPatchTranslation({ contextBlocks: Number(e.target.value) })
          }
        />
        <small className="muted">{t("settings.contextHint")}</small>
      </label>

      <label>
        {t("settings.batchSize")}
        <input
          type="number"
          min={MIN_BATCH_SIZE}
          max={MAX_BATCH_SIZE}
          value={draft.translation.batchSize}
          onChange={(e) =>
            onPatchTranslation({ batchSize: Number(e.target.value) })
          }
        />
      </label>

      <label>
        {t("settings.translationPrompt")}
        <textarea
          rows={9}
          value={draft.translation.prompt}
          onChange={(e) => onPatchTranslation({ prompt: e.target.value })}
        />
      </label>
      <button
        onClick={() =>
          onPatchTranslation({ prompt: DEFAULT_TRANSLATION_PROMPT })
        }
      >
        <RotateCcw size={14} /> {t("settings.resetPrompt")}
      </button>
    </>
  );
}

interface SettingsProfilesTabProps {
  draft: Settings;
  onUpdateDraft: (updater: (d: Settings) => Settings) => void;
}

export function SettingsProfilesTab({
  draft,
  onUpdateDraft,
}: SettingsProfilesTabProps) {
  const t = useT();
  const [profileName, setProfileName] = useState("");

  const saveProfile = () => {
    const name = profileName.trim();
    if (!name) return;
    onUpdateDraft((d) => ({
      ...d,
      profiles: [...d.profiles, profileFromSettings(name, d)],
    }));
    setProfileName("");
    toast.ok(t("profiles.saved", { name }));
  };

  const loadProfile = (id: string) => {
    const profile = draft.profiles.find((p) => p.id === id);
    if (!profile) return;
    onUpdateDraft((d) => applySettingsProfile(d, profile));
    toast.info(t("profiles.applied", { name: profile.name }));
  };

  const deleteProfile = (id: string) =>
    onUpdateDraft((d) => ({
      ...d,
      profiles: d.profiles.filter((p) => p.id !== id),
    }));

  return (
    <>
      <label>
        {t("profiles.name")}
        <span className="field-row">
          <input
            type="text"
            value={profileName}
            spellCheck={false}
            onChange={(e) => setProfileName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && saveProfile()}
          />
          <button onClick={saveProfile} disabled={!profileName.trim()}>
            <Plus size={14} /> {t("profiles.saveCurrent")}
          </button>
        </span>
        <small className="muted">{t("profiles.hint")}</small>
      </label>

      {draft.profiles.length === 0 ? (
        <p className="muted">{t("profiles.empty")}</p>
      ) : (
        <div className="project-list">
          {draft.profiles.map((p) => (
            <div key={p.id} className="project">
              <div className="project-main">
                <strong>{p.name}</strong>
                <span className="muted profile-models">
                  <ProviderLogo id={p.transcription.provider} size={14} />
                  <ModelIcon model={p.transcription.model} size={14} />
                  {p.transcription.model || "—"}
                  <span aria-hidden>→</span>
                  <ProviderLogo id={p.translation.provider} size={14} />
                  <ModelIcon model={p.translation.model} size={14} />
                  {p.translation.model || "—"}
                </span>
              </div>
              <button
                onClick={() => loadProfile(p.id)}
                title={t("profiles.applyHint")}
              >
                {t("profiles.apply")}
              </button>
              <button
                className="danger icon-only"
                onClick={() => deleteProfile(p.id)}
                title={t("profiles.delete")}
                aria-label={t("profiles.delete")}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

interface SettingsExportTabProps {
  draft: Settings;
  namePreview: string;
  onPatch: (fields: Partial<Settings>) => void;
}

export function SettingsExportTab({
  draft,
  namePreview,
  onPatch,
}: SettingsExportTabProps) {
  const t = useT();
  return (
    <>
      <label>
        {t("settings.exportPrefix")}
        <input
          type="text"
          value={draft.exportPrefix}
          spellCheck={false}
          onChange={(e) => onPatch({ exportPrefix: e.target.value })}
        />
        <small className="muted">{t("settings.exportPrefixHint")}</small>
      </label>
      <label>
        {t("settings.exportPattern")}
        <input
          type="text"
          value={draft.exportPattern}
          spellCheck={false}
          onChange={(e) => onPatch({ exportPattern: e.target.value })}
        />
        <small className="muted">{t("settings.exportPatternHint")}</small>
      </label>
      <p className="muted">
        {t("settings.exportPreview")}: <code>{namePreview}</code>
      </p>
    </>
  );
}
