/**
 * Application settings modal.
 * Note (WKWebView): Never use `<datalist>` for model pickers (WKWebView has no
 * dropdown trigger). Pair a free-text `<input>` with a real `<select>` of
 * detected suggestions; keep the text field authoritative and detect only on
 * tab open or provider change (never per keystroke).
 */
import { useCallback, useEffect, useState } from "react";
import { ModelIcon } from "@lobehub/icons";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Languages,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { readTextFile, saveTextFile } from "../lib/audio/tauri";
import {
  checkCtcEnv,
  downloadCtcModel,
  type CtcEnvStatus,
} from "../lib/align/client";
import {
  youtubeAuthLogout,
  youtubeAuthStart,
  youtubeAuthStatus,
  type YouTubeAuthStatus,
} from "../lib/youtube/client";
import { GPU_PROFILES, matchGpuProfile } from "../lib/align/types";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  useAppStore,
  type Settings,
} from "../state/store";
import { ProviderLogo } from "./ProviderLogo";
import { toast } from "../state/toasts";
import { useT } from "../state/useT";
import { isThemeMode } from "../lib/theme";
import { DEFAULT_PROMPT } from "../lib/gemini/prompt";
import {
  MAX_CHUNK_SECS,
  MIN_CHUNK_SECS,
  RECOMMENDED_TRANSCRIBE_MODEL,
  TRANSCRIBE_PROVIDERS,
  normalizeTranscription,
} from "../lib/transcribe/types";
import { detectAcpAgents, pingAcpAgent, type AcpAgent } from "../lib/transcribe/acp";
import { applySettingsProfile, profileFromSettings } from "../lib/profiles";
import {
  applyProvider,
  DEFAULT_TRANSLATION_PROMPT,
  MAX_BATCH_SIZE,
  MAX_CONTEXT_BLOCKS,
  MIN_BATCH_SIZE,
  normalizeTranslation,
  type TranslationSettings,
} from "../lib/translate/types";
import {
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  providerApi,
  providerSpec,
  type ModelOption,
  type ProviderId,
} from "../lib/translate/providers";
import { listModels, pingProvider } from "../lib/translate/client";
import { UI_LANGUAGES, isUiLanguage, type TKey } from "../lib/i18n";
import { SUBTITLE_LANGUAGES, languageLabel } from "../lib/i18n/languages";
import { translatedLanguages } from "../lib/blocks/translations";
import { buildExportName } from "../lib/srt/naming";
import { APP_VERSION } from "../lib/version";

export type SettingsTab =
  | "general"
  | "advanced"
  | "accounts"
  | "transcription"
  | "translation"
  | "profiles"
  | "export";
type Tab = SettingsTab;

const TABS: { id: Tab; labelKey?: TKey; label?: string }[] = [
  { id: "general", labelKey: "settings.tab.general" },
  { id: "advanced", labelKey: "settings.tabAdvanced" },
  { id: "accounts", labelKey: "settings.tabAccounts" },
  { id: "transcription", labelKey: "settings.tab.transcription" },
  { id: "translation", labelKey: "settings.tab.translation" },
  { id: "profiles", labelKey: "settings.tab.profiles" },
  { id: "export", labelKey: "settings.tab.export" },
];

/** The two model stages share one UI: provider, key, model, detect, test. */
type Stage = "transcription" | "translation";

interface StageUi {
  models: ModelOption[];
  detecting: boolean;
  detectError: string | null;
  testBusy: boolean;
  testOk: boolean;
  testMessage: string | null;
  showKey: boolean;
}

const EMPTY_STAGE_UI: StageUi = {
  models: [],
  detecting: false,
  detectError: null,
  testBusy: false,
  testOk: false,
  testMessage: null,
  showKey: false,
};

export function SettingsDialog({
  onClose,
  initialTab = "general",
}: {
  onClose: () => void;
  initialTab?: SettingsTab;
}) {
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const appendLog = useAppStore((s) => s.appendLog);
  const mediaPath = useAppStore((s) => s.mediaPath);
  const projectName = useAppStore((s) => s.projectName);
  const blocks = useAppStore((s) => s.blocks);
  const t = useT();

  const [tab, setTab] = useState<Tab>(initialTab);
  const [draft, setDraft] = useState<Settings>(settings);
  const [profileName, setProfileName] = useState("");
  const [ctcEnv, setCtcEnv] = useState<CtcEnvStatus | null>(null);
  const [ctcChecking, setCtcChecking] = useState(false);
  const [ctcDownloading, setCtcDownloading] = useState(false);
  const [ctcProgressMsg, setCtcProgressMsg] = useState("");
  const [ytStatus, setYtStatus] = useState<YouTubeAuthStatus | null>(null);
  const [ytConnecting, setYtConnecting] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiTestBusy, setGeminiTestBusy] = useState(false);
  const [geminiTestOk, setGeminiTestOk] = useState(false);
  const [geminiTestMsg, setGeminiTestMsg] = useState<string | null>(null);

  const ytCfg = draft.youtube ?? {
    clientId: "",
    clientSecret: "",
    defaultPrivacy: "private" as const,
    defaultTags: "ธรรมะ, เคสสตั๊ดดี้",
    defaultDescription: "",
  };
  const tiktokCfg = draft.tiktok ?? {
    defaultCaption: "",
    defaultHashtags: "#ธรรมะ #เคสสตั๊ดดี้",
  };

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
    if (tab === "advanced") {
      void refreshCtcEnv(draft.alignment.pythonPath);
    }
    if (tab === "accounts") {
      void youtubeAuthStatus().then(setYtStatus).catch(() => {});
    }
  }, [tab, draft.alignment.pythonPath, refreshCtcEnv]);

  const handleConnectYouTube = async () => {
    setYtConnecting(true);
    try {
      const st = await youtubeAuthStart(
        draft.alignment.pythonPath,
        ytCfg.clientId,
        ytCfg.clientSecret,
      );
      setYtStatus(st);
      toast.ok(
        st.channelTitle
          ? t("settings.ytConnected", { channel: st.channelTitle })
          : t("settings.ytConnectedPlain"),
      );
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    } finally {
      setYtConnecting(false);
    }
  };

  const handleLogoutYouTube = async () => {
    try {
      await youtubeAuthLogout();
      setYtStatus({ connected: false, channelTitle: "", channelId: "" });
      toast.info(t("settings.ytDisconnected"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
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

  const handleExportSettings = async () => {
    try {
      const path = await save({
        defaultPath: "soundsync-settings-backup.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      const payload = {
        app: "SoundSyncSub2Vdo",
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        settings: draft,
      };
      await saveTextFile(path, JSON.stringify(payload, null, 2));
      toast.ok(t("settings.exportOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  const handleImportSettings = async () => {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      const raw = await readTextFile(path);
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const incoming =
        parsed && typeof parsed === "object" && parsed.settings && typeof parsed.settings === "object"
          ? (parsed.settings as Partial<Settings>)
          : (parsed as Partial<Settings>);
      if (!incoming || typeof incoming !== "object") {
        throw new Error(t("settings.importBadJson"));
      }
      const merged = mergeSettings(DEFAULT_SETTINGS, incoming);
      setDraft(merged);
      toast.ok(t("settings.importOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDownloadCtc = async () => {
    setCtcDownloading(true);
    setCtcProgressMsg(t("settings.ctcDownloadingStart"));
    const unlisten = await listen<string>("ctc-download-progress", (e) => {
      setCtcProgressMsg(e.payload);
    });
    try {
      const res = await downloadCtcModel(draft.alignment.pythonPath);
      setCtcEnv(res);
      toast.ok(t("settings.ctcDownloadOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    } finally {
      unlisten();
      setCtcDownloading(false);
    }
  };
  const [stageUi, setStageUi] = useState<Record<Stage, StageUi>>({
    transcription: EMPTY_STAGE_UI,
    translation: EMPTY_STAGE_UI,
  });
  /** `null` until the one-shot probe for installed ACP agents has run. */
  const [acpAgents, setAcpAgents] = useState<AcpAgent[] | null>(null);

  const patch = (fields: Partial<Settings>) =>
    setDraft((d) => ({ ...d, ...fields }));
  const patchTranslation = (fields: Partial<TranslationSettings>) =>
    setDraft((d) => ({ ...d, translation: { ...d.translation, ...fields } }));
  const patchStage = useCallback(
    (stage: Stage, fields: Record<string, unknown>) =>
      setDraft((d) => ({ ...d, [stage]: { ...d[stage], ...fields } })),
    [],
  );
  const patchUi = useCallback(
    (stage: Stage, fields: Partial<StageUi>) =>
      setStageUi((s) => ({ ...s, [stage]: { ...s[stage], ...fields } })),
    [],
  );

  const detectStage = useCallback(
    async (
      stage: Stage,
      cfg: { provider: string; baseUrl: string; apiKey: string; model: string },
    ) => {
      patchUi(stage, { detecting: true, detectError: null });
      try {
        const found = await listModels(cfg.provider, cfg.baseUrl, cfg.apiKey);
        patchUi(stage, { detecting: false, models: found });
        // Nothing sensible was pre-filled — take the provider at its word.
        if (!cfg.model && found.length > 0) {
          patchStage(stage, { model: found[0].id });
        }
      } catch (e) {
        patchUi(stage, { detecting: false, models: [], detectError: String(e) });
      }
    },
    [patchStage, patchUi],
  );

  // A local server can be asked for its models straight away; a cloud one only
  // once there is a key to ask with.
  useEffect(() => {
    if (tab !== "transcription" && tab !== "translation") return;
    const cfg = draft[tab];
    // An ACP agent has no /models endpoint — nothing to list.
    if (providerApi(cfg.provider) === "acp") {
      patchUi(tab, { models: [] });
      return;
    }
    if (providerSpec(cfg.provider).needsKey && cfg.apiKey.trim() === "") {
      patchUi(tab, { models: [] });
      return;
    }
    void detectStage(tab, cfg);
    // Re-detecting on every keystroke of the URL or key would hammer the
    // endpoint; the Detect button covers those.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, draft.transcription.provider, draft.translation.provider]);

  // Probe once for installed agents, the first time the ACP provider is shown.
  useEffect(() => {
    if (
      tab !== "transcription" ||
      draft.transcription.provider !== "acp" ||
      acpAgents !== null
    )
      return;
    detectAcpAgents()
      .then(setAcpAgents)
      .catch(() => setAcpAgents([]));
  }, [tab, draft.transcription.provider, acpAgents]);

  const changeProvider = (stage: Stage, id: ProviderId) => {
    const known = stageUi[stage].models.map((m) => m.id);
    patchUi(stage, { ...EMPTY_STAGE_UI });
    setDraft((d) => ({ ...d, [stage]: applyProvider(d[stage], id, known) }));
  };

  const runTest = async (stage: Stage) => {
    patchUi(stage, { testBusy: true, testMessage: null, testOk: false });
    const { provider, baseUrl, apiKey, model } = draft[stage];
    try {
      if (providerApi(provider) === "acp") {
        const info = await pingAcpAgent(draft.transcription.agentCmd);
        patchUi(stage, {
          testBusy: false,
          testOk: true,
          testMessage: t(
            info.audio ? "settings.acpTestOkAudio" : "settings.acpTestOkFile",
          ),
        });
        return;
      }
      if (model.startsWith("gemini-transcribe")) {
        await listModels(provider, baseUrl, apiKey);
      } else {
        await pingProvider({ api: providerApi(provider), baseUrl, apiKey, model });
      }
      patchUi(stage, {
        testBusy: false,
        testOk: true,
        testMessage: t("settings.testOk", {
          model,
          url: baseUrl || providerSpec(provider).baseUrl,
        }),
      });
    } catch (e) {
      patchUi(stage, { testBusy: false, testOk: false, testMessage: String(e) });
    }
  };

  const saveProfile = () => {
    const name = profileName.trim();
    if (!name) return;
    setDraft((d) => ({
      ...d,
      profiles: [...d.profiles, profileFromSettings(name, d)],
    }));
    setProfileName("");
    toast.ok(t("profiles.saved", { name }));
  };

  const loadProfile = (id: string) => {
    const profile = draft.profiles.find((p) => p.id === id);
    if (!profile) return;
    setDraft((d) => applySettingsProfile(d, profile));
    toast.info(t("profiles.applied", { name: profile.name }));
  };

  const deleteProfile = (id: string) =>
    setDraft((d) => ({
      ...d,
      profiles: d.profiles.filter((p) => p.id !== id),
    }));

  // Anything worth previewing: a configured target, or a language the blocks
  // already carry from an earlier run or an imported project.
  const overlayChoices = [
    ...new Set([...draft.translation.targets, ...translatedLanguages(blocks)]),
  ];

  const toggleOverlay = (code: string) =>
    patch({
      overlayLanguages: draft.overlayLanguages.includes(code)
        ? draft.overlayLanguages.filter((c) => c !== code)
        : [...draft.overlayLanguages, code],
    });

  const toggleTarget = (code: string) =>
    patchTranslation({
      targets: draft.translation.targets.includes(code)
        ? draft.translation.targets.filter((c) => c !== code)
        : [...draft.translation.targets, code],
    });

  const apply = () => {
    saveSettings({
      ...draft,
      transcription: normalizeTranscription(draft.transcription),
      translation: normalizeTranslation(draft.translation),
    });
    appendLog(t("log.settingsSaved"), "ok");
    toast.ok(t("log.settingsSaved"));
    onClose();
  };

  const namePreview = buildExportName(draft.exportPrefix, draft.exportPattern, {
    mediaPath,
    projectName,
    lang: draft.translation.targets[0] ?? "",
  });

  /**
   * Provider + key + model + detect + test for one stage. A render helper, not
   * a component: mounting a fresh component type per render would remount the
   * inputs and drop focus on every keystroke.
   */
  const renderProviderFields = (
    stage: Stage,
    providers: { local: typeof LOCAL_PROVIDERS; cloud: typeof CLOUD_PROVIDERS },
  ) => {
    const cfg = draft[stage];
    const ui = stageUi[stage];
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
              onChange={(e) =>
                changeProvider(stage, e.target.value as ProviderId)
              }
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
                value={draft.transcription.agentCmd}
                spellCheck={false}
                placeholder="gemini --experimental-acp"
                onChange={(e) => patchStage(stage, { agentCmd: e.target.value })}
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
                    const active = draft.transcription.agentCmd === a.command;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={active ? "agent-choice current" : "agent-choice"}
                        aria-pressed={active}
                        title={a.installed ? a.command : t("settings.acpNpxHint")}
                        onClick={() => patchStage(stage, { agentCmd: a.command })}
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
              onChange={(e) => patchStage(stage, { baseUrl: e.target.value })}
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
              onChange={(e) => patchStage(stage, { apiKey: e.target.value })}
            />
            <button
              type="button"
              className="icon-only reveal"
              aria-pressed={ui.showKey}
              title={ui.showKey ? t("settings.hideKey") : t("settings.showKey")}
              aria-label={
                ui.showKey ? t("settings.hideKey") : t("settings.showKey")
              }
              onClick={() => patchUi(stage, { showKey: !ui.showKey })}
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
              onChange={(e) => patchStage(stage, { model: e.target.value })}
            />
            <button
              onClick={() => detectStage(stage, cfg)}
              disabled={ui.detecting}
            >
              {ui.detecting ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              {ui.detecting ? t("settings.detecting") : t("settings.detectModels")}
            </button>
          </span>
          {/* A select beside the field rather than a datalist on it:
              WKWebView gives a datalist no way to open, so the detected
              models were unreachable. The text field stays authoritative,
              because /models under-reports what a server will serve. */}
          {ui.models.length > 0 && (
            <select
              value={
                ui.models.some((m) => m.id === cfg.model) ? cfg.model : ""
              }
              onChange={(e) =>
                e.target.value && patchStage(stage, { model: e.target.value })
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
          <button onClick={() => runTest(stage)} disabled={ui.testBusy}>
            <Plug size={14} />
            {ui.testBusy ? t("settings.testing") : t("settings.testConnection")}
          </button>
        </div>
        {ui.testMessage && (
          <p className={ui.testOk ? "form-ok" : "form-error"}>{ui.testMessage}</p>
        )}
      </>
    );
  };

  return (
    <div className="modal-backdrop">
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <h2>
          {t("settings.title")}
          <span className="spacer" />
          <button className="icon-only" title={t("settings.close")} onClick={onClose}>
            <X size={14} />
          </button>
        </h2>

        <div className="tabs" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "tab current" : "tab"}
              onClick={() => setTab(item.id)}
            >
              {item.label ?? (item.labelKey ? t(item.labelKey) : "")}
            </button>
          ))}
        </div>

        <div className="tab-panel">
          {tab === "advanced" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
                <strong>{t("settings.advSec1")}</strong>
                <label>
                  <span>{t("settings.advProfile")}</span>
                  <select
                    value={matchGpuProfile(draft.alignment)}
                    onChange={(e) => {
                      const p = GPU_PROFILES.find((x) => x.id === e.target.value);
                      if (!p) return;
                      patch({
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
                        patch({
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
                        patch({
                          alignment: { ...draft.alignment, language: e.target.value },
                        })
                      }
                      placeholder="th"
                    />
                  </label>
                </div>
              </div>

              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                <strong>{t("settings.advSec2")}</strong>
                <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.7 }}>
                  <div>• <strong>{t("settings.advModelTxt")}</strong> <code>MahmoudAshraf/mms-300m-1130-forced-aligner</code></div>
                  <div>• <strong>{t("settings.advModelApi")}</strong> <code>gemini-transcribe-1</code> + <code>mms-300m-1130-forced-aligner</code></div>
                </div>
              </div>

              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong>{t("settings.advSec3")}</strong>
                  <button
                    type="button"
                    onClick={() => void refreshCtcEnv(draft.alignment.pythonPath)}
                    disabled={ctcChecking || ctcDownloading}
                  >
                    <RefreshCw size={13} className={ctcChecking ? "spin" : ""} /> {t("settings.advCheckStatus")}
                  </button>
                </div>
                {ctcEnv && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", fontSize: "var(--fs-sm)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {ctcEnv.pythonOk ? (
                        <CheckCircle2 size={15} style={{ color: "var(--ok)" }} />
                      ) : (
                        <AlertCircle size={15} style={{ color: "var(--err)" }} />
                      )}
                      <span>
                        <strong>Python &amp; PyTorch:</strong> {ctcEnv.pythonDetail || t("settings.advNotFound")}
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
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="primary"
                    disabled={ctcDownloading}
                    onClick={() => void handleDownloadCtc()}
                  >
                    {ctcDownloading ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                    {ctcEnv?.modelReady ? t("settings.advRedownload") : t("settings.advDownload")}
                  </button>
                  {ctcProgressMsg && (
                    <span className="muted" style={{ fontSize: "var(--fs-sm)" }}>{ctcProgressMsg}</span>
                  )}
                </div>
              </div>

              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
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
                          patch({
                            transcription: { ...draft.transcription, apiKey: e.target.value },
                          });
                        }}
                        placeholder="AIza..."
                      />
                      <button
                        type="button"
                        className="icon-only reveal"
                        aria-pressed={showGeminiKey}
                        title={showGeminiKey ? t("settings.hideKey") : t("settings.showKey")}
                        aria-label={showGeminiKey ? t("settings.hideKey") : t("settings.showKey")}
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
                      {geminiTestBusy ? <Loader2 size={14} className="spin" /> : <Plug size={14} />}
                      {geminiTestBusy ? t("settings.advTestingKey") : t("settings.advTestKey")}
                    </button>
                  </span>
                </label>
                {geminiTestMsg && (
                  <p className={geminiTestOk ? "form-ok" : "form-error"} style={{ margin: 0 }}>
                    {geminiTestMsg}
                  </p>
                )}
                <label>
                  <span>{t("settings.advVocabLabel")}</span>
                  <textarea
                    rows={3}
                    value={draft.transcription.vocabulary ?? ""}
                    onChange={(e) =>
                      patch({
                        transcription: { ...draft.transcription, vocabulary: e.target.value },
                      })
                    }
                    placeholder={t("settings.advVocabPlaceholder")}
                  />
                </label>
                <div className="muted" style={{ fontSize: "var(--fs-sm)", display: "flex", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap" }}>
                  <span>{t("settings.advMorePrompt")}</span>
                  <button type="button" onClick={() => setTab("transcription")}>
                    {t("settings.advGoTranscribe")}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "accounts" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
                <strong>{t("settings.accSec1")}</strong>
                <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
                  {t("settings.accYtHelp")}
                </div>
                <div className="align-grid">
                  <label>
                    <span>Google OAuth Client ID</span>
                    <input
                      type="text"
                      value={ytCfg.clientId}
                      onChange={(e) =>
                        patch({ youtube: { ...ytCfg, clientId: e.target.value } })
                      }
                      placeholder="xxxx.apps.googleusercontent.com"
                    />
                  </label>
                  <label>
                    <span>Google OAuth Client Secret</span>
                    <input
                      type="password"
                      value={ytCfg.clientSecret}
                      onChange={(e) =>
                        patch({ youtube: { ...ytCfg, clientSecret: e.target.value } })
                      }
                      placeholder="GOCSPX-..."
                    />
                  </label>
                </div>
                <div className="align-grid">
                  <label>
                    <span>{t("settings.accDefaultPrivacy")}</span>
                    <select
                      value={ytCfg.defaultPrivacy}
                      onChange={(e) =>
                        patch({
                          youtube: {
                            ...ytCfg,
                            defaultPrivacy: e.target.value as "private" | "unlisted" | "public",
                          },
                        })
                      }
                    >
                      <option value="private">{t("settings.accPrivacyPrivate")}</option>
                      <option value="unlisted">{t("settings.accPrivacyUnlisted")}</option>
                      <option value="public">{t("settings.accPrivacyPublic")}</option>
                    </select>
                  </label>
                  <label>
                    <span>{t("settings.accDefaultTags")}</span>
                    <input
                      type="text"
                      value={ytCfg.defaultTags}
                      onChange={(e) =>
                        patch({ youtube: { ...ytCfg, defaultTags: e.target.value } })
                      }
                    />
                  </label>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  {ytStatus?.connected ? (
                    <>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--fs-sm)", color: "var(--ok)" }}>
                        <CheckCircle2 size={15} /> {t("settings.accConnected")}{ytStatus.channelTitle ? `: ${ytStatus.channelTitle}` : ""}
                      </span>
                      <button type="button" onClick={() => void handleLogoutYouTube()}>
                        {t("settings.accDisconnect")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      disabled={ytConnecting || !ytCfg.clientId.trim() || !ytCfg.clientSecret.trim()}
                      onClick={() => void handleConnectYouTube()}
                    >
                      {ytConnecting ? <Loader2 size={14} className="spin" /> : <Plug size={14} />}
                      {ytConnecting ? t("settings.accWaitingAuth") : t("settings.accConnectYt")}
                    </button>
                  )}
                </div>
              </div>

              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
                <strong>{t("settings.accSec2")}</strong>
                <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
                  {t("settings.accTikTokHelp")}
                </div>
                <label>
                  <span>{t("settings.accTikTokCaption")}</span>
                  <textarea
                    rows={2}
                    value={tiktokCfg.defaultCaption}
                    onChange={(e) =>
                      patch({ tiktok: { ...tiktokCfg, defaultCaption: e.target.value } })
                    }
                    placeholder={t("settings.accTikTokCaptionPh")}
                  />
                </label>
                <label>
                  <span>{t("settings.accTikTokHashtags")}</span>
                  <input
                    type="text"
                    value={tiktokCfg.defaultHashtags}
                    onChange={(e) =>
                      patch({ tiktok: { ...tiktokCfg, defaultHashtags: e.target.value } })
                    }
                    placeholder={t("settings.accTikTokHashtagsPh")}
                  />
                </label>
              </div>
            </div>
          )}

          {tab === "general" && (
            <>
              <label>
                {t("settings.uiLanguage")}
                <select
                  value={draft.uiLanguage}
                  onChange={(e) =>
                    isUiLanguage(e.target.value) &&
                    patch({ uiLanguage: e.target.value })
                  }
                >
                  {UI_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("settings.theme")}
                <select
                  value={draft.theme}
                  onChange={(e) =>
                    isThemeMode(e.target.value) && patch({ theme: e.target.value })
                  }
                >
                  <option value="dark">{t("settings.themeDark")}</option>
                  <option value="light">{t("settings.themeLight")}</option>
                  <option value="system">{t("settings.themeSystem")}</option>
                </select>
              </label>
              <label>
                {t("settings.layout")}
                <select
                  value={draft.layout}
                  onChange={(e) =>
                    patch({ layout: e.target.value === "side" ? "side" : "top" })
                  }
                >
                  <option value="top">{t("settings.layoutTop")}</option>
                  <option value="side">{t("settings.layoutSide")}</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.showTranslations}
                  onChange={(e) => patch({ showTranslations: e.target.checked })}
                />
                {t("settings.showTranslations")}
              </label>
              <fieldset className="language-picker">
                <legend>{t("settings.overlayLanguages")}</legend>
                {overlayChoices.length === 0 ? (
                  <small className="muted">{t("settings.overlayNoLanguages")}</small>
                ) : (
                  <>
                    <div className="language-grid">
                      {overlayChoices.map((code) => (
                        <label key={code} className="check">
                          <input
                            type="checkbox"
                            checked={draft.overlayLanguages.includes(code)}
                            onChange={() => toggleOverlay(code)}
                          />
                          {languageLabel(code)}
                        </label>
                      ))}
                    </div>
                    <span className="field-row">
                      <button
                        onClick={() => patch({ overlayLanguages: overlayChoices })}
                      >
                        {t("settings.selectAll")}
                      </button>
                      <button onClick={() => patch({ overlayLanguages: [] })}>
                        {t("settings.selectNone")}
                      </button>
                    </span>
                  </>
                )}
                <small className="muted">{t("settings.overlayHint")}</small>
              </fieldset>
              <div className="ui-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 8, marginTop: 6 }}>
                <strong>{t("settings.backupTitle")}</strong>
                <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
                  {t("settings.backupHelp")}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => void handleExportSettings()}>
                    <Download size={14} /> {t("settings.backupExport")}
                  </button>
                  <button type="button" onClick={() => void handleImportSettings()}>
                    <Upload size={14} /> {t("settings.backupImport")}
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === "transcription" && (
            <>
              {renderProviderFields("transcription", {
                local: TRANSCRIBE_PROVIDERS.filter((p) => p.local),
                cloud: TRANSCRIBE_PROVIDERS.filter((p) => !p.local),
              })}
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
                  onChange={(e) =>
                    patchStage("transcription", {
                      chunkSecs: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label>
                {t("settings.prompt")}
                <textarea
                  rows={9}
                  value={draft.transcription.prompt}
                  onChange={(e) =>
                    patchStage("transcription", { prompt: e.target.value })
                  }
                />
              </label>
              <button
                onClick={() =>
                  patchStage("transcription", { prompt: DEFAULT_PROMPT })
                }
              >
                <RotateCcw size={14} /> {t("settings.resetPrompt")}
              </button>
            </>
          )}

          {tab === "translation" && (
            <>
              {renderProviderFields("translation", {
                local: LOCAL_PROVIDERS,
                cloud: CLOUD_PROVIDERS,
              })}

              <label>
                {t("settings.sourceLanguage")}
                <select
                  value={draft.translation.sourceLanguage}
                  onChange={(e) =>
                    patchTranslation({ sourceLanguage: e.target.value })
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
                    patchTranslation({ contextBlocks: Number(e.target.value) })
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
                    patchTranslation({ batchSize: Number(e.target.value) })
                  }
                />
              </label>

              <label>
                {t("settings.translationPrompt")}
                <textarea
                  rows={9}
                  value={draft.translation.prompt}
                  onChange={(e) => patchTranslation({ prompt: e.target.value })}
                />
              </label>
              <button
                onClick={() =>
                  patchTranslation({ prompt: DEFAULT_TRANSLATION_PROMPT })
                }
              >
                <RotateCcw size={14} /> {t("settings.resetPrompt")}
              </button>
            </>
          )}

          {tab === "profiles" && (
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
          )}

          {tab === "export" && (
            <>
              <label>
                {t("settings.exportPrefix")}
                <input
                  type="text"
                  value={draft.exportPrefix}
                  spellCheck={false}
                  onChange={(e) => patch({ exportPrefix: e.target.value })}
                />
                <small className="muted">{t("settings.exportPrefixHint")}</small>
              </label>
              <label>
                {t("settings.exportPattern")}
                <input
                  type="text"
                  value={draft.exportPattern}
                  spellCheck={false}
                  onChange={(e) => patch({ exportPattern: e.target.value })}
                />
                <small className="muted">{t("settings.exportPatternHint")}</small>
              </label>
              <p className="muted">
                {t("settings.exportPreview")}: <code>{namePreview}</code>
              </p>
            </>
          )}
        </div>

        <div className="modal-actions">
          <span className="spacer" />
          <span className="muted app-version">v{APP_VERSION}</span>
          <button onClick={onClose}>{t("settings.cancel")}</button>
          <button className="primary" onClick={apply}>
            <Save size={14} /> {t("settings.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
