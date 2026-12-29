import { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  BookOpen,
  FileText,
  KeyRound,
  Loader2,
  Play,
  Square,
  User,
  Users,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { parseTranscriptLines } from "../lib/align/align";
import { checkCtcEnv } from "../lib/align/client";
import { playAlignNotificationSound } from "../lib/align/notify";
import type { AlignmentSettings } from "../lib/align/types";
import { useAlignRunner } from "./align/useAlignRunner";
import {
  AlignInlineStatus,
  AlignSavedSrtModal,
  AlignTranscriptModal,
  AlignVocabModal,
} from "./align/AlignModals";

export function AlignPanel() {
  const mediaPath = useAppStore((s) => s.mediaPath);
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const transcript = useAppStore((s) => s.alignTranscript);
  const setTranscript = useAppStore((s) => s.setAlignTranscript);
  const setAlignTxtPath = useAppStore((s) => s.setAlignTxtPath);
  const running = useAppStore((s) => s.alignRunning);
  const progress = useAppStore((s) => s.alignProgress);
  const batchAlignItems = useAppStore((s) => s.batchAlignItems);
  const batchAlignMode = useAppStore((s) => s.batchAlignMode);
  const batchAlignRunning = useAppStore((s) => s.batchAlignRunning);
  const t = useT();

  const [showTranscriptModal, setShowTranscriptModal] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showVocabModal, setShowVocabModal] = useState(false);
  const [alignSettings, setAlignSettings] = useState<AlignmentSettings>(
    settings.alignment,
  );
  const [ctcReady, setCtcReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    checkCtcEnv(alignSettings.pythonPath)
      .then((env) => {
        if (!cancelled) setCtcReady(env.pythonOk && env.modelReady);
      })
      .catch(() => {
        if (!cancelled) setCtcReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [alignSettings.pythonPath]);

  useEffect(() => {
    const onOpenVocab = () => setShowVocabModal(true);
    window.addEventListener("open-align-vocab", onOpenVocab);
    return () => window.removeEventListener("open-align-vocab", onOpenVocab);
  }, []);

  const vocabList = Array.from(
    new Set(
      (settings.transcription.vocabulary ?? "")
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  const saveVocabList = (nextList: string[]) => {
    const clean = Array.from(
      new Set(nextList.map((s) => s.trim()).filter(Boolean)),
    ).slice(0, 1000);
    void saveSettings({
      ...settings,
      transcription: {
        ...settings.transcription,
        vocabulary: clean.join(", "),
      },
    });
  };

  const geminiReady =
    settings.transcription.provider === "acp" ||
    settings.transcription.apiKey.trim().length > 0;

  const openSettingsAt = (tab: "advanced" | "transcription") => {
    window.dispatchEvent(new CustomEvent("open-settings", { detail: { tab } }));
  };

  const maxChars = 70;
  const linesCount = parseTranscriptLines(transcript, maxChars).length;
  const batchTxtCount =
    batchAlignMode === "txt2srt"
      ? batchAlignItems.filter(
          (item) => item.selected && item.hasTxt && item.status === "pending",
        ).length
      : 0;
  const batchApiCount =
    batchAlignMode === "mediaApi"
      ? batchAlignItems.filter(
          (item) => item.selected && item.status === "pending",
        ).length
      : 0;

  const {
    activeRun,
    savedSrtModalPath,
    setSavedSrtModalPath,
    runAlign,
    runBatchAlign,
    runApiTranscription,
    stopRun,
  } = useAlignRunner({
    alignSettings,
    linesCount,
    onRequireApiKey: () => setShowApiKey(true),
  });

  const notifyEnabled = alignSettings.notifySound ?? true;
  const isAlignRunning =
    activeRun === "align" ||
    (activeRun === "batchAlign" && batchAlignMode === "txt2srt");
  const isApiRunning =
    activeRun === "api" ||
    (activeRun === "batchAlign" && batchAlignMode === "mediaApi");

  return (
    <section className="align-panel dock-panel">
      <div className="dock-panel-head">
        <div className="dock-panel-title-wrap">
          <button
            className="dock-title-btn"
            onClick={() => setShowTranscriptModal(true)}
            type="button"
            title={t("alignPanel.openTranscript")}
          >
            <FileText size={14} className="dock-panel-icon" />
            <span className="dock-panel-title">{t("align.panelTitle")}</span>
            <span className="dock-badge">
              {t("align.linesCount", { count: linesCount })}
            </span>
          </button>
        </div>

        <div className="dock-panel-actions">
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => openSettingsAt("advanced")}
            aria-label={
              ctcReady === true
                ? t("alignPanel.ctcReady")
                : ctcReady === false
                  ? t("alignPanel.ctcNotReady")
                  : t("alignPanel.ctcChecking")
            }
            title={
              ctcReady === true
                ? t("alignPanel.ctcReadyHint")
                : ctcReady === false
                  ? t("alignPanel.ctcNotReadyHint")
                  : t("alignPanel.ctcCheckingHint")
            }
          >
            <span
              className={
                ctcReady === true
                  ? "status-dot ready"
                  : ctcReady === false
                    ? "status-dot warn"
                    : "status-dot pending"
              }
            />
          </button>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => openSettingsAt("advanced")}
            aria-label={
              geminiReady
                ? t("alignPanel.keyReady")
                : t("alignPanel.keyMissing")
            }
            title={
              geminiReady
                ? t("alignPanel.keyReadyHint")
                : t("alignPanel.keyMissingHint")
            }
          >
            <KeyRound size={12} />
            <span
              className={geminiReady ? "status-dot ready" : "status-dot warn"}
            />
          </button>

          <button
            type="button"
            className={`dock-icon-btn${notifyEnabled ? " is-active" : ""}`}
            aria-pressed={notifyEnabled}
            disabled={running}
            onClick={() => {
              const nextEnabled = !notifyEnabled;
              const next = { ...alignSettings, notifySound: nextEnabled };
              setAlignSettings(next);
              void saveSettings({ ...settings, alignment: next });
              if (nextEnabled) {
                playAlignNotificationSound(1);
              }
            }}
            title={t("align.notifySound")}
            aria-label={t("align.notifySound")}
          >
            {notifyEnabled ? <Bell size={12} /> : <BellOff size={12} />}
          </button>

          <button
            type="button"
            className="dock-chip-btn"
            onClick={() => setShowVocabModal(true)}
            disabled={running}
            title={t("alignPanel.vocabManageHint")}
          >
            <BookOpen size={12} />
            <span>{t("alignPanel.vocabShort", { count: vocabList.length })}</span>
          </button>
        </div>
      </div>

      <div className="dock-panel-body">
        <div
          className="align-segmented-control"
          role="group"
          aria-label={t("alignPanel.speakerModeLabel")}
        >
          <button
            type="button"
            disabled={running}
            className={
              (settings.transcription.diarizationMode ?? "narrator") === "narrator"
                ? "align-seg-btn active"
                : "align-seg-btn"
            }
            onClick={() => {
              void saveSettings({
                ...settings,
                transcription: {
                  ...settings.transcription,
                  diarizationMode: "narrator",
                },
              });
            }}
            title={t("alignPanel.speakerMainHint")}
          >
            <User size={12} />
            <span>{t("alignPanel.speakerMain")}</span>
          </button>
          <button
            type="button"
            disabled={running}
            className={
              settings.transcription.diarizationMode === "all"
                ? "align-seg-btn active"
                : "align-seg-btn"
            }
            onClick={() => {
              void saveSettings({
                ...settings,
                transcription: {
                  ...settings.transcription,
                  diarizationMode: "all",
                },
              });
            }}
            title={t("alignPanel.speakerAllHint")}
          >
            <Users size={12} />
            <span>{t("alignPanel.speakerAll")}</span>
          </button>
        </div>

        <div
          className="align-segmented-control"
          role="group"
          aria-label={t("alignPanel.endTimingLabel")}
        >
          <button
            type="button"
            disabled={running}
            className={
              (alignSettings.extendToNext ?? true)
                ? "align-seg-btn active"
                : "align-seg-btn"
            }
            onClick={() => {
              const next = { ...alignSettings, extendToNext: true };
              setAlignSettings(next);
              void saveSettings({ ...settings, alignment: next });
            }}
            title={t("alignPanel.endNextHint")}
          >
            {t("alignPanel.endNext")}
          </button>
          <button
            type="button"
            disabled={running}
            className={
              alignSettings.extendToNext === false
                ? "align-seg-btn active"
                : "align-seg-btn"
            }
            onClick={() => {
              const next = { ...alignSettings, extendToNext: false };
              setAlignSettings(next);
              void saveSettings({ ...settings, alignment: next });
            }}
            title={t("alignPanel.endSpeechHint")}
          >
            {t("alignPanel.endSpeech")}
          </button>
        </div>

        <div className="dock-cta-grid-2">
          <button
            type="button"
            className={isAlignRunning ? "danger dock-cta-btn" : "primary dock-cta-btn"}
            onClick={
              isAlignRunning
                ? stopRun
                : batchTxtCount > 0
                  ? () => void runBatchAlign("txt2srt")
                  : runAlign
            }
            disabled={
              (batchAlignRunning &&
                !(activeRun === "batchAlign" && batchAlignMode === "txt2srt")) ||
              activeRun === "api" ||
              (!mediaPath && batchTxtCount === 0 && activeRun !== "align") ||
              (batchTxtCount === 0 && activeRun !== "align" && linesCount === 0)
            }
            title={t("alignPanel.alignBtnHint")}
          >
            {isAlignRunning ? (
              <Square size={13} />
            ) : running ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Play size={14} />
            )}
            <span>
              {isAlignRunning
                ? t("toolbar.stop")
                : batchTxtCount > 0
                  ? `txt>srt (${batchTxtCount})`
                  : "txt>srt"}
            </span>
          </button>

          <button
            type="button"
            className={isApiRunning ? "danger dock-cta-btn" : "primary dock-cta-btn"}
            onClick={
              isApiRunning
                ? stopRun
                : batchApiCount > 0
                  ? () => void runBatchAlign("mediaApi")
                  : () => {
                      if (
                        settings.transcription.provider !== "acp" &&
                        settings.transcription.apiKey.trim() === ""
                      ) {
                        setShowApiKey(true);
                        toast.err(t("align.enterApiKey"));
                        return;
                      }
                      void runApiTranscription();
                    }
            }
            disabled={
              activeRun === "align" ||
              (batchAlignRunning &&
                !(activeRun === "batchAlign" && batchAlignMode === "mediaApi")) ||
              (!mediaPath && batchApiCount === 0 && activeRun !== "api")
            }
            title={t("alignPanel.apiBtnHint")}
          >
            {isApiRunning ? (
              <Square size={13} />
            ) : running ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <KeyRound size={14} />
            )}
            <span>
              {isApiRunning
                ? t("toolbar.stop")
                : batchApiCount > 0
                  ? `Media>txt&srt (${batchApiCount})`
                  : "Media>txt&srt"}
            </span>
          </button>
        </div>

        <AlignInlineStatus
          showApiKey={showApiKey}
          apiKey={settings.transcription.apiKey}
          running={running}
          progress={progress}
          onChangeApiKey={(apiKey) => {
            void saveSettings({
              ...settings,
              transcription: { ...settings.transcription, apiKey },
            });
          }}
          onSubmitApiKey={() => {
            setShowApiKey(false);
            void runApiTranscription();
          }}
        />
      </div>

      {showTranscriptModal && (
        <AlignTranscriptModal
          transcript={transcript}
          linesCount={linesCount}
          running={running}
          onChangeTranscript={setTranscript}
          onClearTranscript={() => {
            setTranscript("");
            setAlignTxtPath(null);
          }}
          onClose={() => setShowTranscriptModal(false)}
        />
      )}

      {savedSrtModalPath && (
        <AlignSavedSrtModal
          path={savedSrtModalPath}
          onClose={() => setSavedSrtModalPath(null)}
        />
      )}

      {showVocabModal && (
        <AlignVocabModal
          vocabList={vocabList}
          onSaveVocabList={saveVocabList}
          onClose={() => setShowVocabModal(false)}
        />
      )}
    </section>
  );
}
