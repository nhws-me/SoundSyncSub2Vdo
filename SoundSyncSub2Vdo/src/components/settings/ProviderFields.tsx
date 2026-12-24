/**
 * Shared provider + API key + model + detect + test UI for Transcription and
 * Translation tabs.
 * Note (WKWebView): Never use `<datalist>` for model pickers (WKWebView has no
 * dropdown trigger). Pair a free-text `<input>` with a real `<select>` of
 * detected suggestions; keep the text field authoritative and detect only on
 * tab open or provider change (never per keystroke).
 */
import { ModelIcon } from "@lobehub/icons";
import { Bot, Eye, EyeOff, Loader2, Plug, RefreshCw } from "lucide-react";
import { ProviderLogo } from "../ProviderLogo";
import { useT } from "../../state/useT";
import {
  providerSpec,
  type CLOUD_PROVIDERS,
  type LOCAL_PROVIDERS,
  type ModelOption,
  type ProviderId,
} from "../../lib/translate/providers";
import type { AcpAgent } from "../../lib/transcribe/acp";

export type Stage = "transcription" | "translation";

export interface StageUi {
  models: ModelOption[];
  detecting: boolean;
  detectError: string | null;
  testBusy: boolean;
  testOk: boolean;
  testMessage: string | null;
  showKey: boolean;
}

export const EMPTY_STAGE_UI: StageUi = {
  models: [],
  detecting: false,
  detectError: null,
  testBusy: false,
  testOk: false,
  testMessage: null,
  showKey: false,
};

interface ProviderFieldsProps {
  stage: Stage;
  cfg: {
    provider: ProviderId;
    baseUrl: string;
    apiKey: string;
    model: string;
  };
  agentCmd: string;
  ui: StageUi;
  acpAgents: AcpAgent[] | null;
  providers: {
    local: typeof LOCAL_PROVIDERS;
    cloud: typeof CLOUD_PROVIDERS;
  };
  onChangeProvider: (id: ProviderId) => void;
  onPatchStage: (fields: Record<string, unknown>) => void;
  onPatchUi: (fields: Partial<StageUi>) => void;
  onDetect: () => void;
  onRunTest: () => void;
}

export function ProviderFields({
  stage,
  cfg,
  agentCmd,
  ui,
  acpAgents,
  providers,
  onChangeProvider,
  onPatchStage,
  onPatchUi,
  onDetect,
  onRunTest,
}: ProviderFieldsProps) {
  const t = useT();
  const spec = providerSpec(cfg.provider);

  return (
    <>
      <label>
        {t("settings.translationProvider")}
        <span className="field-row">
          <span className="brand-icon" aria-hidden>
            <ProviderLogo id={cfg.provider} size={18} />
          </span>
          <select
            value={cfg.provider}
            onChange={(e) => onChangeProvider(e.target.value as ProviderId)}
          >
            <optgroup label={t("settings.providerLocalGroup")}>
              {providers.local.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("settings.providerCloudGroup")}>
              {providers.cloud.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          </select>
        </span>
      </label>

      {spec.api === "acp" ? (
        <>
          <label>
            {t("settings.acpAgentCmd")}
            <input
              type="text"
              value={agentCmd}
              spellCheck={false}
              placeholder="gemini --experimental-acp"
              onChange={(e) => onPatchStage({ agentCmd: e.target.value })}
            />
            <small className="muted">{t("settings.acpAgentHint")}</small>
          </label>
          {acpAgents === null ? (
            <small className="muted">
              <Loader2 size={12} className="spin" /> {t("settings.detecting")}
            </small>
          ) : acpAgents.length > 0 ? (
            <label>
              {t("settings.acpDetected")}
              <span className="field-row agent-picker">
                {acpAgents.map((a) => {
                  const active = agentCmd === a.command;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={active ? "agent-choice current" : "agent-choice"}
                      aria-pressed={active}
                      title={a.installed ? a.command : t("settings.acpNpxHint")}
                      onClick={() => onPatchStage({ agentCmd: a.command })}
                    >
                      <Bot size={14} /> {a.label}
                      {!a.installed && <span className="muted"> · npx</span>}
                    </button>
                  );
                })}
              </span>
              {acpAgents.some((a) => !a.installed) && (
                <small className="muted">{t("settings.acpNpxHint")}</small>
              )}
            </label>
          ) : (
            <small className="muted">{t("settings.acpNoneFound")}</small>
          )}
        </>
      ) : (
        <>
          {spec.editableBaseUrl && (
            <label>
              {t("settings.baseUrl")}
              <input
                type="text"
                value={cfg.baseUrl}
                spellCheck={false}
                onChange={(e) => onPatchStage({ baseUrl: e.target.value })}
              />
              <small className="muted">{t("settings.baseUrlHint")}</small>
            </label>
          )}

          <label>
            {t("settings.apiKey")}
            <span className="input-with-button">
              <input
                type={ui.showKey ? "text" : "password"}
                value={cfg.apiKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onPatchStage({ apiKey: e.target.value })}
              />
              <button
                type="button"
                className="icon-only reveal"
                aria-pressed={ui.showKey}
                title={ui.showKey ? t("settings.hideKey") : t("settings.showKey")}
                aria-label={
                  ui.showKey ? t("settings.hideKey") : t("settings.showKey")
                }
                onClick={() => onPatchUi({ showKey: !ui.showKey })}
              >
                {ui.showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </span>
          </label>

          <label>
            {stage === "transcription"
              ? t("settings.model")
              : t("settings.translationModel")}
            <span className="field-row">
              <span className="brand-icon" aria-hidden>
                <ModelIcon model={cfg.model} size={18} />
              </span>
              <input
                type="text"
                value={cfg.model}
                spellCheck={false}
                onChange={(e) => onPatchStage({ model: e.target.value })}
              />
              <button onClick={onDetect} disabled={ui.detecting}>
                {ui.detecting ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <RefreshCw size={14} />
                )}
                {ui.detecting
                  ? t("settings.detecting")
                  : t("settings.detectModels")}
              </button>
            </span>
            {ui.models.length > 0 && (
              <select
                value={ui.models.some((m) => m.id === cfg.model) ? cfg.model : ""}
                onChange={(e) =>
                  e.target.value && onPatchStage({ model: e.target.value })
                }
              >
                <option value="">
                  {t("settings.chooseModel", { count: ui.models.length })}
                </option>
                {ui.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
            {ui.models.length === 0 &&
              !ui.detecting &&
              spec.needsKey &&
              cfg.apiKey.trim() === "" && (
                <small className="muted">{t("settings.modelsNeedKey")}</small>
              )}
          </label>
          {ui.detectError && <p className="form-error">{ui.detectError}</p>}
        </>
      )}

      <div className="modal-actions">
        <button onClick={onRunTest} disabled={ui.testBusy}>
          <Plug size={14} />
          {ui.testBusy ? t("settings.testing") : t("settings.testConnection")}
        </button>
      </div>
      {ui.testMessage && (
        <p className={ui.testOk ? "form-ok" : "form-error"}>{ui.testMessage}</p>
      )}
    </>
  );
}
