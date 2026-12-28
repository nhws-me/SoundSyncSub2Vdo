import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Plug,
  RefreshCw,
} from "lucide-react";
import {
  checkCtcEnv,
  setupCtcAllInOne,
  type CtcEnvStatus,
} from "../../lib/align/client";
import { GPU_PROFILES, matchGpuProfile } from "../../lib/align/types";
import { listModels } from "../../lib/translate/client";
import { providerSpec } from "../../lib/translate/providers";
import type { Settings } from "../../state/store";
import { toast } from "../../state/toasts";
import { useT } from "../../state/useT";

interface SettingsAdvancedTabProps {
  draft: Settings;
  onPatch: (fields: Partial<Settings>) => void;
  onGoTranscription: () => void;
}

export function SettingsAdvancedTab({
  draft,
  onPatch,
  onGoTranscription,
}: SettingsAdvancedTabProps) {
  const t = useT();
  const [ctcEnv, setCtcEnv] = useState<CtcEnvStatus | null>(null);
  const [ctcChecking, setCtcChecking] = useState(false);
  const [ctcDownloading, setCtcDownloading] = useState(false);
  const [ctcProgressMsg, setCtcProgressMsg] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiTestBusy, setGeminiTestBusy] = useState(false);
  const [geminiTestOk, setGeminiTestOk] = useState(false);
  const [geminiTestMsg, setGeminiTestMsg] = useState<string | null>(null);

  const refreshCtcEnv = useCallback(async (pyPath: string) => {
    setCtcChecking(true);
    try {
      const res = await checkCtcEnv(pyPath);
      setCtcEnv(res);
    } catch {
      // Ignore check failures in non-Tauri test contexts
    } finally {
      setCtcChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshCtcEnv(draft.alignment.pythonPath);
  }, [draft.alignment.pythonPath, refreshCtcEnv]);

  const needsCtcSetup = !ctcEnv || !ctcEnv.pythonOk || !ctcEnv.modelReady;

  const handleSetupAllCtc = async () => {
    const prevPythonOk = ctcEnv?.pythonOk ?? false;
    setCtcDownloading(true);
    setCtcProgressMsg(t("settings.ctcSetupStart"));
    const unlisten = await listen<string>("ctc-download-progress", (e) => {
      setCtcProgressMsg(e.payload);
    });
    try {
      const res = await setupCtcAllInOne(draft.alignment.pythonPath);
      setCtcEnv(res);
      if (
        !prevPythonOk &&
        res.pythonOk &&
        draft.alignment.pythonPath.trim() &&
        !/^(python3?(\.exe)?)$/i.test(draft.alignment.pythonPath.trim())
      ) {
        onPatch({ alignment: { ...draft.alignment, pythonPath: "python" } });
      }
      toast.ok(t("settings.ctcSetupOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    } finally {
      unlisten();
      setCtcDownloading(false);
    }
  };

  const handleTestGeminiKey = async () => {
    const key = draft.transcription.apiKey.trim();
    if (!key) {
      setGeminiTestOk(false);
      setGeminiTestMsg(t("settings.geminiKeyRequired"));
      return;
    }
    setGeminiTestBusy(true);
    setGeminiTestMsg(null);
    setGeminiTestOk(false);
    try {
      const models = await listModels("gemini", providerSpec("gemini").baseUrl, key);
      setGeminiTestOk(true);
      setGeminiTestMsg(t("settings.geminiTestOk", { count: models.length }));
    } catch (e) {
      setGeminiTestOk(false);
      setGeminiTestMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setGeminiTestBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
      >
        <strong>{t("settings.advSec1")}</strong>
        <label>
          <span>{t("settings.advProfile")}</span>
          <select
            value={matchGpuProfile(draft.alignment)}
            onChange={(e) => {
              const p = GPU_PROFILES.find((x) => x.id === e.target.value);
              if (!p) return;
              onPatch({
                alignment: {
                  ...draft.alignment,
                  device: p.device,
                  computeType: p.computeType,
                  batchSize: p.batchSize,
                },
              });
            }}
          >
            <option value="gpu16">{t("align.profileGpu16")}</option>
            <option value="gpu8fast">{t("align.profileGpu8Fast")}</option>
            <option value="cpu">{t("align.profileCpu")}</option>
          </select>
        </label>
        <div className="align-grid">
          <label>
            <span>{t("settings.advPythonPath")}</span>
            <input
              type="text"
              value={draft.alignment.pythonPath}
              onChange={(e) =>
                onPatch({
                  alignment: { ...draft.alignment, pythonPath: e.target.value },
                })
              }
              placeholder="python"
            />
          </label>
          <label>
            <span>{t("settings.advLanguage")}</span>
            <input
              type="text"
              value={draft.alignment.language}
              onChange={(e) =>
                onPatch({
                  alignment: { ...draft.alignment, language: e.target.value },
                })
              }
              placeholder="th"
            />
          </label>
        </div>
      </div>

      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
      >
        <strong>{t("settings.advSec2")}</strong>
        <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.7 }}>
          <div>
            • <strong>{t("settings.advModelTxt")}</strong>{" "}
            <code>MahmoudAshraf/mms-300m-1130-forced-aligner</code>
          </div>
          <div>
            • <strong>{t("settings.advModelApi")}</strong>{" "}
            <code>gemini-transcribe-1</code> +{" "}
            <code>mms-300m-1130-forced-aligner</code>
          </div>
        </div>
      </div>

      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <strong>{t("settings.advSec3")}</strong>
          <button
            type="button"
            onClick={() => void refreshCtcEnv(draft.alignment.pythonPath)}
            disabled={ctcChecking || ctcDownloading}
          >
            <RefreshCw size={13} className={ctcChecking ? "spin" : ""} />{" "}
            {t("settings.advCheckStatus")}
          </button>
        </div>
        {ctcEnv && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-2)",
              fontSize: "var(--fs-sm)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {ctcEnv.pythonOk ? (
                <CheckCircle2 size={15} style={{ color: "var(--ok)" }} />
              ) : (
                <AlertCircle size={15} style={{ color: "var(--err)" }} />
              )}
              <span>
                <strong>Python &amp; PyTorch:</strong>{" "}
                {ctcEnv.pythonDetail || t("settings.advNotFound")}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {ctcEnv.modelReady ? (
                <CheckCircle2 size={15} style={{ color: "var(--ok)" }} />
              ) : (
                <AlertCircle size={15} style={{ color: "var(--err)" }} />
              )}
              <span>
                <strong>{t("settings.advAlignModel")}</strong>{" "}
                {ctcEnv.modelReady
                  ? t("settings.advModelReady", { size: ctcEnv.modelSizeMb })
                  : t("settings.advModelMissing")}
              </span>
            </div>
          </div>
        )}
        {needsCtcSetup && (
          <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
            {t("settings.advInstallAllHint")}
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="primary"
            disabled={ctcDownloading}
            onClick={() => void handleSetupAllCtc()}
          >
            {ctcDownloading ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Download size={14} />
            )}
            {needsCtcSetup
              ? t("settings.advInstallAll")
              : t("settings.advRedownload")}
          </button>
          {ctcProgressMsg && (
            <span className="muted" style={{ fontSize: "var(--fs-sm)" }}>
              {ctcProgressMsg}
            </span>
          )}
        </div>
      </div>

      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
      >
        <strong>{t("settings.advSec4")}</strong>
        <label>
          <span>Gemini API Key</span>
          <span className="field-row">
            <span className="input-with-button" style={{ flex: 1 }}>
              <input
                type={showGeminiKey ? "text" : "password"}
                value={draft.transcription.apiKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setGeminiTestMsg(null);
                  onPatch({
                    transcription: {
                      ...draft.transcription,
                      apiKey: e.target.value,
                    },
                  });
                }}
                placeholder="AIza..."
              />
              <button
                type="button"
                className="icon-only reveal"
                aria-pressed={showGeminiKey}
                title={
                  showGeminiKey ? t("settings.hideKey") : t("settings.showKey")
                }
                aria-label={
                  showGeminiKey ? t("settings.hideKey") : t("settings.showKey")
                }
                onClick={() => setShowGeminiKey((v) => !v)}
              >
                {showGeminiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </span>
            <button
              type="button"
              disabled={geminiTestBusy || !draft.transcription.apiKey.trim()}
              onClick={() => void handleTestGeminiKey()}
            >
              {geminiTestBusy ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Plug size={14} />
              )}
              {geminiTestBusy
                ? t("settings.advTestingKey")
                : t("settings.advTestKey")}
            </button>
          </span>
        </label>
        {geminiTestMsg && (
          <p
            className={geminiTestOk ? "form-ok" : "form-error"}
            style={{ margin: 0 }}
          >
            {geminiTestMsg}
          </p>
        )}
        <label>
          <span>{t("settings.advVocabLabel")}</span>
          <textarea
            rows={3}
            value={draft.transcription.vocabulary ?? ""}
            onChange={(e) =>
              onPatch({
                transcription: {
                  ...draft.transcription,
                  vocabulary: e.target.value,
                },
              })
            }
            placeholder={t("settings.advVocabPlaceholder")}
          />
        </label>
        <div
          className="muted"
          style={{
            fontSize: "var(--fs-sm)",
            display: "flex",
            alignItems: "center",
            gap: "var(--space-3)",
            flexWrap: "wrap",
          }}
        >
          <span>{t("settings.advMorePrompt")}</span>
          <button type="button" onClick={onGoTranscription}>
            {t("settings.advGoTranscribe")}
          </button>
        </div>
      </div>
    </div>
  );
}
