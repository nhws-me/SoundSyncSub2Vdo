/**
 * Application settings modal.
 * Sub-tabs live in `src/components/settings/`.
 */
import { useCallback, useEffect, useState } from "react";
import { Save, X } from "lucide-react";
import { useAppStore, type Settings } from "../state/store";
import { toast } from "../state/toasts";
import { useT } from "../state/useT";
import { normalizeTranscription } from "../lib/transcribe/types";
import { detectAcpAgents, pingAcpAgent, type AcpAgent } from "../lib/transcribe/acp";
import {
  applyProvider,
  normalizeTranslation,
  type TranslationSettings,
} from "../lib/translate/types";
import {
  providerApi,
  providerSpec,
  type ProviderId,
} from "../lib/translate/providers";
import { listModels, pingProvider } from "../lib/translate/client";
import type { TKey } from "../lib/i18n";
import { translatedLanguages } from "../lib/blocks/translations";
import { buildExportName } from "../lib/srt/naming";
import { APP_VERSION } from "../lib/version";
import { EMPTY_STAGE_UI, type Stage, type StageUi } from "./settings/ProviderFields";
import { SettingsAdvancedTab } from "./settings/SettingsAdvancedTab";
import { SettingsAccountsTab } from "./settings/SettingsAccountsTab";
import { SettingsGeneralTab } from "./settings/SettingsGeneralTab";
import {
  SettingsExportTab,
  SettingsProfilesTab,
  SettingsTranscriptionTab,
  SettingsTranslationTab,
} from "./settings/SettingsModelTabs";

export type SettingsTab =
  | "general"
  | "advanced"
  | "accounts"
  | "transcription"
  | "translation"
  | "profiles"
  | "export";

const TABS: { id: SettingsTab; labelKey?: TKey; label?: string }[] = [
  { id: "general", labelKey: "settings.tab.general" },
  { id: "advanced", labelKey: "settings.tabAdvanced" },
  { id: "accounts", labelKey: "settings.tabAccounts" },
  { id: "transcription", labelKey: "settings.tab.transcription" },
  { id: "translation", labelKey: "settings.tab.translation" },
  { id: "profiles", labelKey: "settings.tab.profiles" },
  { id: "export", labelKey: "settings.tab.export" },
];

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

  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draft, setDraft] = useState<Settings>(settings);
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
        if (!cfg.model && found.length > 0) {
          patchStage(stage, { model: found[0].id });
        }
      } catch (e) {
        patchUi(stage, { detecting: false, models: [], detectError: String(e) });
      }
    },
    [patchStage, patchUi],
  );

  useEffect(() => {
    if (tab !== "transcription" && tab !== "translation") return;
    const cfg = draft[tab];
    if (providerApi(cfg.provider) === "acp") {
      patchUi(tab, { models: [] });
      return;
    }
    if (providerSpec(cfg.provider).needsKey && cfg.apiKey.trim() === "") {
      patchUi(tab, { models: [] });
      return;
    }
    void detectStage(tab, cfg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, draft.transcription.provider, draft.translation.provider]);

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

  const overlayChoices = [
    ...new Set([...draft.translation.targets, ...translatedLanguages(blocks)]),
  ];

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
            <SettingsAdvancedTab
              draft={draft}
              onPatch={patch}
              onGoTranscription={() => setTab("transcription")}
            />
          )}

          {tab === "accounts" && (
            <SettingsAccountsTab draft={draft} onPatch={patch} />
          )}

          {tab === "general" && (
            <SettingsGeneralTab
              draft={draft}
              overlayChoices={overlayChoices}
              onPatch={patch}
              onReplaceDraft={setDraft}
            />
          )}

          {tab === "transcription" && (
            <SettingsTranscriptionTab
              draft={draft}
              ui={stageUi.transcription}
              acpAgents={acpAgents}
              onChangeProvider={(id) => changeProvider("transcription", id)}
              onPatchStage={(fields) => patchStage("transcription", fields)}
              onPatchUi={(fields) => patchUi("transcription", fields)}
              onDetect={() => void detectStage("transcription", draft.transcription)}
              onRunTest={() => void runTest("transcription")}
            />
          )}

          {tab === "translation" && (
            <SettingsTranslationTab
              draft={draft}
              ui={stageUi.translation}
              onChangeProvider={(id) => changeProvider("translation", id)}
              onPatchTranslation={patchTranslation}
              onPatchUi={(fields) => patchUi("translation", fields)}
              onDetect={() => void detectStage("translation", draft.translation)}
              onRunTest={() => void runTest("translation")}
            />
          )}

          {tab === "profiles" && (
            <SettingsProfilesTab draft={draft} onUpdateDraft={setDraft} />
          )}

          {tab === "export" && (
            <SettingsExportTab
              draft={draft}
              namePreview={namePreview}
              onPatch={patch}
            />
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
