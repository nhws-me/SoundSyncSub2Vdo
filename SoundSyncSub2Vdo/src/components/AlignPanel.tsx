import { useEffect, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  Bell,
  BellOff,
  BookOpen,
  CheckCircle2,
  FileText,
  FolderOpen,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  User,
  Users,
  WrapText,
  X,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { readTextFile, saveTextFile } from "../lib/audio/tauri";
import { segmentsToBlocks } from "../lib/audio/merge";
import { blocksToSrt } from "../lib/srt/generate";
import {
  checkSyncQuality,
  formatTranscriptLines,
  mergeShortBlocksWithNext,
  parseTranscriptLines,
  setBlockGapBeforeNext,
} from "../lib/align/align";
import {
  applyGlossaryReplacements,
  parseGlossary,
} from "../lib/align/glossary";
import { autoSplitLongDurationBlocks } from "../lib/blocks/qc";
import { listen } from "@tauri-apps/api/event";
import {
  cancelAlignment,
  checkCtcEnv,
  geminiTranscribe1,
} from "../lib/align/client";
import { playAlignNotificationSound } from "../lib/align/notify";
import { type AlignmentSettings } from "../lib/align/types";
import { runForcedAlignment } from "../lib/pipeline/align";
import { generateBlocks } from "../lib/pipeline/generate";

export function AlignPanel() {
  const mediaPath = useAppStore((s) => s.mediaPath);
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const setBlocks = useAppStore((s) => s.setBlocks);
  const setSubtitlePath = useAppStore((s) => s.setSubtitlePath);
  const setGenerating = useAppStore((s) => s.setGenerating);
  const appendLog = useAppStore((s) => s.appendLog);
  const transcript = useAppStore((s) => s.alignTranscript);
  const setTranscript = useAppStore((s) => s.setAlignTranscript);
  const setAlignTxtPath = useAppStore((s) => s.setAlignTxtPath);
  const running = useAppStore((s) => s.alignRunning);
  const setRunning = useAppStore((s) => s.setAlignRunning);
  const progress = useAppStore((s) => s.alignProgress);
  const setProgress = useAppStore((s) => s.setAlignProgress);
  const batchAlignItems = useAppStore((s) => s.batchAlignItems);
  const batchAlignMode = useAppStore((s) => s.batchAlignMode);
  const batchAlignDelaySec = useAppStore((s) => s.batchAlignDelaySec);
  const batchAlignRunning = useAppStore((s) => s.batchAlignRunning);
  const setBatchField = useAppStore((s) => s.setBatchField);
  const t = useT();

  const [showTranscriptModal, setShowTranscriptModal] = useState(false);
  const [savedSrtModalPath, setSavedSrtModalPath] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<"align" | "api" | "batchAlign" | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showVocabModal, setShowVocabModal] = useState(false);
  const [newVocabInput, setNewVocabInput] = useState("");
  const apiStopRef = useRef(false);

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

  const addVocabWords = () => {
    const incoming = newVocabInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    saveVocabList([...vocabList, ...incoming]);
    setNewVocabInput("");
  };
  const batchAlignStopRef = useRef(false);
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
      ? batchAlignItems.filter((item) => item.selected && item.hasTxt && item.status === "pending").length
      : 0;
  const batchApiCount =
    batchAlignMode === "mediaApi"
      ? batchAlignItems.filter((item) => item.selected && item.status === "pending").length
      : 0;

  const alignAndSaveSrt = async (path: string, transcriptText: string) => {
    const effective = { ...alignSettings, maxCharsPerCue: 70 };
    await saveSettings({ ...settings, alignment: effective });
    const blocks = await runForcedAlignment(path, transcriptText, effective, {
      log: appendLog,
      onProgress: (p) => setProgress(p),
    });
    setBlocks(blocks);
    const autoSrtPath = path.replace(/\.[^.\\/]+$/, "") + ".srt";
    try {
      await saveTextFile(autoSrtPath, blocksToSrt(blocks));
      setSubtitlePath(autoSrtPath);
      appendLog(`Auto-saved ${autoSrtPath} (${blocks.length} blocks)`, "ok");
      setSavedSrtModalPath(autoSrtPath);
    } catch (saveErr) {
      const saveMsg =
        saveErr instanceof Error ? saveErr.message : String(saveErr);
      appendLog(`Auto-save .srt failed: ${saveMsg}`, "err");
    }
    if (useAppStore.getState().settings.alignment?.notifySound ?? true) {
      playAlignNotificationSound();
    }
    toast.ok(t("toast.alignDone", { count: blocks.length }));
  };

  const runAlign = async () => {
    if (!mediaPath || running || linesCount === 0) return;
    try {
      const env = await checkCtcEnv(alignSettings.pythonPath);
      if (!env.pythonOk) {
        toast.err(t("alignPanel.pythonNotReady", { detail: env.pythonDetail }));
        return;
      }
      if (!env.modelReady) {
        toast.err(t("alignPanel.modelMissing"));
        return;
      }
    } catch {
      // Fallback: let alignment run if check fails unexpectedly
    }
    setActiveRun("align");
    setRunning(true);
    setGenerating(true);
    setProgress({ pct: 0, label: t("alignPanel.starting") });
    try {
      await alignAndSaveSrt(mediaPath, transcript);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("Stopped by user")) {
        appendLog(t("align.stopped"), "info");
      } else {
        appendLog(`Alignment failed: ${msg}`, "err");
        toast.err(t("toast.alignFailed", { error: msg }));
      }
    } finally {
      setActiveRun(null);
      setRunning(false);
      setGenerating(false);
      setProgress(null);
    }
  };

  const runBatchAlign = async (modeOverride?: "txt2srt" | "mediaApi") => {
    const mode = modeOverride ?? batchAlignMode;
    const targets = batchAlignItems.filter((item) =>
      mode === "mediaApi" ? item.selected && item.status === "pending" : item.selected && item.hasTxt && item.status === "pending",
    );
    if (targets.length === 0 || running || batchAlignRunning) return;

    if (mode === "mediaApi" && settings.transcription.apiKey.trim() === "") {
      setShowApiKey(true);
      toast.err(t("align.enterApiKey"));
      return;
    }

    batchAlignStopRef.current = false;
    setActiveRun("batchAlign");
    setRunning(true);
    setGenerating(true);
    setBatchField({ batchAlignRunning: true, batchAlignStopping: false });
    let doneCount = 0;
    let errorCount = 0;

    const parsedGlossary = parseGlossary(
      [settings.transcription.vocabulary, settings.alignment.glossary]
        .filter(Boolean)
        .join("\n"),
    );
    const vocab = parsedGlossary.vocabTerms;

    let processed = 0;
    for (let i = 0; i < batchAlignItems.length; i++) {
      if (batchAlignStopRef.current) break;
      const item = batchAlignItems[i];
      const isTarget = mode === "mediaApi" ? item.selected && item.status === "pending" : item.selected && item.hasTxt && item.status === "pending";
      if (!isTarget) continue;

      processed++;
      setProgress({
        pct: Math.round(((processed - 1) / targets.length) * 100),
        label: t("alignPanel.batchProgress", { done: processed, total: targets.length, name: item.name }),
      });

      setBatchField({
        batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
          idx === i ? { ...it, status: "running", pct: 0, error: undefined } : it,
        ),
      });

      appendLog(
        t("alignPanel.batchItemLog", { mode: mode === "mediaApi" ? "API" : "txt>srt", done: processed, total: targets.length, name: item.name }),
        "run",
      );

      try {
        let blocks;
        if (mode === "mediaApi") {
          const out = await geminiTranscribe1(
            item.path,
            alignSettings.pythonPath,
            settings.transcription.apiKey,
            vocab,
            alignSettings.language || "th",
          );
          if (!out.segments || out.segments.length === 0) {
            throw new Error(t("alignPanel.noSpeech"));
          }
          const correctedSegments =
            parsedGlossary.rules.length > 0
              ? out.segments.map((s) => ({
                  ...s,
                  text: applyGlossaryReplacements(s.text, parsedGlossary.rules),
                }))
              : out.segments;
          const txtContent = correctedSegments
            .map((s) => s.text.trim())
            .filter(Boolean)
            .join("\n");
          const txtOutPath = item.path.replace(/\.[^.\\/]+$/, "") + ".txt";
          await saveTextFile(txtOutPath, txtContent);
          blocks = autoSplitLongDurationBlocks(
            setBlockGapBeforeNext(
              mergeShortBlocksWithNext(segmentsToBlocks(correctedSegments), 0.21),
              0.4,
              0.25,
            ),
          ).blocks;
        } else {
          const transcriptText = await readTextFile(item.txtPath);
          blocks = await runForcedAlignment(
            item.path,
            transcriptText,
            { ...alignSettings, maxCharsPerCue: 70 },
            {
              log: (msg, status) =>
                appendLog(`[Batch ${item.name}] ${msg}`, status),
              onProgress: (p) => {
                setProgress({
                  pct: p.pct,
                  label: t("alignPanel.batchAlignProgress", { done: processed, total: targets.length, name: item.name, pct: p.pct }),
                });
              },
            },
          );
        }
        await saveTextFile(item.srtPath, blocksToSrt(blocks));
        const qc = checkSyncQuality(blocks);
        appendLog(
          `[Batch ${item.name}] ${qc.summary}`,
          qc.ok ? "ok" : "err",
        );
        doneCount++;
        setBatchField({
          batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: "done",
                  pct: 100,
                  hasSrt: true,
                  hasTxt: mode === "mediaApi" ? true : it.hasTxt,
                  blocksCount: blocks.length,
                }
              : it,
          ),
        });
        setProgress({
          pct: Math.round((doneCount / targets.length) * 100),
          label: t("alignPanel.batchDoneItem", { done: doneCount, total: targets.length, name: item.name }),
        });
        appendLog(
          `[Batch ${doneCount}/${targets.length}] Saved ${item.srtPath} (${blocks.length} blocks)`,
          "ok",
        );
        if ((useAppStore.getState().settings.alignment?.notifySound ?? true) && processed < targets.length) {
          playAlignNotificationSound(1);
        }

        if (mode === "mediaApi" && processed < targets.length && batchAlignDelaySec > 0 && !batchAlignStopRef.current) {
          for (let rem = batchAlignDelaySec; rem > 0; rem--) {
            if (batchAlignStopRef.current) break;
            setProgress({
              pct: Math.round((doneCount / targets.length) * 100),
              label: t("alignPanel.quotaWait", { sec: rem, done: doneCount, total: targets.length }),
            });
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
      } catch (e) {
        errorCount++;
        const msg = e instanceof Error ? e.message : String(e);
        setBatchField({
          batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
            idx === i ? { ...it, status: "error", error: msg, pct: 0 } : it,
          ),
        });
        appendLog(
          `[Batch ${processed}/${targets.length}] Failed ${item.name}: ${msg}`,
          "err",
        );
      }
    }

    setActiveRun(null);
    setRunning(false);
    setGenerating(false);
    setProgress(null);
    setBatchField({ batchAlignRunning: false, batchAlignStopping: false });
    appendLog(
      `Batch alignment finished: ${doneCount}/${targets.length} done, ${errorCount} failed`,
      errorCount > 0 ? "err" : "ok",
    );
    if (
      !batchAlignStopRef.current &&
      doneCount > 0 &&
      (useAppStore.getState().settings.alignment?.notifySound ?? true)
    ) {
      playAlignNotificationSound(2);
    }
  };

  const runApiTranscription = async () => {
    if (!mediaPath || running) return;
    if (
      settings.transcription.provider !== "acp" &&
      settings.transcription.apiKey.trim() === ""
    ) {
      setShowApiKey(true);
      toast.err(t("align.enterApiKey"));
      return;
    }
    apiStopRef.current = false;
    setActiveRun("api");
    setRunning(true);
    setGenerating(true);
    setProgress({ pct: 10, label: t("align.transcribing") });
    try {
      let blocks;
      if (settings.transcription.provider === "acp") {
        blocks = await generateBlocks(mediaPath, settings, {
          log: appendLog,
          progress: (done, total) =>
            setProgress({
              pct: total > 0 ? Math.round((done / total) * 100) : 0,
              label: `${t("align.transcribing")} ${done}/${total}`,
            }),
          shouldStop: () => apiStopRef.current,
        });
      } else {
        const parsedGlossary = parseGlossary(
          [settings.transcription.vocabulary, settings.alignment.glossary]
            .filter(Boolean)
            .join("\n"),
        );
        const vocab = parsedGlossary.vocabTerms;

        const unlisten = await listen<string>("align-progress", (e) => {
          appendLog(`[Gemini Transcribe 1] ${e.payload}`, "info");
          setProgress({
            pct: e.payload.includes("ถอดเสียง") ? 55 : 25,
            label: e.payload,
          });
        });
        try {
          const out = await geminiTranscribe1(
            mediaPath,
            alignSettings.pythonPath,
            settings.transcription.apiKey,
            vocab,
            alignSettings.language || "th",
          );
          if (!out.segments || out.segments.length === 0) {
            throw new Error(t("alignPanel.noSpeech"));
          }
          const correctedSegments =
            parsedGlossary.rules.length > 0
              ? out.segments.map((s) => ({
                  ...s,
                  text: applyGlossaryReplacements(s.text, parsedGlossary.rules),
                }))
              : out.segments;
          const txtContent = correctedSegments
            .map((s) => s.text.trim())
            .filter(Boolean)
            .join("\n");
          setTranscript(txtContent);
          const autoTxtPath = mediaPath.replace(/\.[^.\\/]+$/, "") + ".txt";
          try {
            await saveTextFile(autoTxtPath, txtContent);
            setAlignTxtPath(autoTxtPath);
            appendLog(`Auto-saved ${autoTxtPath}`, "ok");
          } catch (saveErr) {
            const saveMsg =
              saveErr instanceof Error ? saveErr.message : String(saveErr);
            appendLog(`Auto-save .txt failed: ${saveMsg}`, "err");
          }
          blocks = autoSplitLongDurationBlocks(
            setBlockGapBeforeNext(
              mergeShortBlocksWithNext(segmentsToBlocks(correctedSegments), 0.21),
              0.4,
              0.25,
            ),
          ).blocks;
        } finally {
          unlisten();
        }
      }

      if (apiStopRef.current) {
        appendLog(t("align.stopped"), "info");
        return;
      }
      setBlocks(blocks);
      const qc = checkSyncQuality(blocks);
      appendLog(qc.summary, qc.ok ? "ok" : "err");
      if (!qc.ok) {
        toast.info(qc.summary);
      }
      const autoSrtPath = mediaPath.replace(/\.[^.\\/]+$/, "") + ".srt";
      try {
        await saveTextFile(autoSrtPath, blocksToSrt(blocks));
        setSubtitlePath(autoSrtPath);
        appendLog(`Auto-saved ${autoSrtPath} (${blocks.length} blocks)`, "ok");
        setSavedSrtModalPath(autoSrtPath);
      } catch (saveErr) {
        const saveMsg =
          saveErr instanceof Error ? saveErr.message : String(saveErr);
        appendLog(`Auto-save .srt failed: ${saveMsg}`, "err");
      }
      if (useAppStore.getState().settings.alignment?.notifySound ?? true) {
        playAlignNotificationSound();
      }
      toast.ok(t("toast.alignDone", { count: blocks.length }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (apiStopRef.current || msg.includes("Stopped by user")) {
        appendLog(t("align.stopped"), "info");
      } else {
        appendLog(`API transcription failed: ${msg}`, "err");
        toast.err(t("toast.transcribeFailed", { error: msg }));
      }
    } finally {
      setActiveRun(null);
      setRunning(false);
      setGenerating(false);
      setProgress(null);
    }
  };

  const stopRun = async () => {
    if (activeRun === "api") {
      apiStopRef.current = true;
      await cancelAlignment().catch(() => {});
      appendLog(t("align.stopRequested"), "info");
      return;
    }
    if (activeRun === "batchAlign") {
      batchAlignStopRef.current = true;
      setBatchField({ batchAlignStopping: true });
      try {
        await cancelAlignment();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        appendLog(`Could not stop batch alignment: ${message}`, "err");
      }
      appendLog(t("align.stopRequested"), "info");
      return;
    }
    if (activeRun === "align") {
      try {
        await cancelAlignment();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        appendLog(`Could not stop alignment: ${message}`, "err");
        toast.err(message);
      }
      appendLog(t("align.stopRequested"), "info");
    }
  };

  const notifyEnabled = alignSettings.notifySound ?? true;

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
            className={(activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt")) ? "danger dock-cta-btn" : "primary dock-cta-btn"}
            onClick={
              activeRun === "batchAlign" && batchAlignMode === "txt2srt"
                ? stopRun
                : batchTxtCount > 0
                  ? () => void runBatchAlign("txt2srt")
                  : activeRun === "align"
                    ? stopRun
                    : runAlign
            }
            disabled={
              (batchAlignRunning && !(activeRun === "batchAlign" && batchAlignMode === "txt2srt")) ||
              activeRun === "api" ||
              (!mediaPath &&
                batchTxtCount === 0 &&
                activeRun !== "align") ||
              (batchTxtCount === 0 &&
                activeRun !== "align" &&
                linesCount === 0)
            }
            title={t("alignPanel.alignBtnHint")}
          >
            {activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt") ? (
              <Square size={13} />
            ) : running ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Play size={14} />
            )}
            <span>
              {activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt")
                ? t("toolbar.stop")
                : batchTxtCount > 0
                  ? `txt>srt (${batchTxtCount})`
                  : "txt>srt"}
            </span>
          </button>

          <button
            type="button"
            className={(activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi")) ? "danger dock-cta-btn" : "primary dock-cta-btn"}
            onClick={
              activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi")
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
              (batchAlignRunning && !(activeRun === "batchAlign" && batchAlignMode === "mediaApi")) ||
              (!mediaPath && batchApiCount === 0 && activeRun !== "api")
            }
            title={t("alignPanel.apiBtnHint")}
          >
            {activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi") ? (
              <Square size={13} />
            ) : running ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <KeyRound size={14} />
            )}
            <span>
              {activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi")
                ? t("toolbar.stop")
                : batchApiCount > 0
                  ? `Media>txt&srt (${batchApiCount})`
                  : "Media>txt&srt"}
            </span>
          </button>
        </div>

        {(showApiKey || (running && progress)) && (
          <div className="dock-inline-status">
            {showApiKey && (
              <div className="align-api-key-row">
                <label>
                  <span>{t("settings.apiKey")}</span>
                  <input
                    type="password"
                    value={settings.transcription.apiKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      void saveSettings({
                        ...settings,
                        transcription: {
                          ...settings.transcription,
                          apiKey: e.target.value,
                        },
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && settings.transcription.apiKey.trim()) {
                        setShowApiKey(false);
                        void runApiTranscription();
                      }
                    }}
                    disabled={running}
                  />
                </label>
                <button
                  type="button"
                  className="primary dock-cta-btn"
                  disabled={running || settings.transcription.apiKey.trim() === ""}
                  onClick={() => {
                    setShowApiKey(false);
                    void runApiTranscription();
                  }}
                >
                  {t("align.transcribeApi")}
                </button>
              </div>
            )}

            {running && progress && (
              <div className="pct-progress-wrap">
                <div className="pct-progress-bar">
                  <div
                    className="pct-progress-fill"
                    style={{ width: `${progress.pct}%` }}
                  />
                </div>
                <span className="pct-progress-text">
                  {progress.pct}% · {progress.label}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {showTranscriptModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowTranscriptModal(false)}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 680, width: "min(680px, 92vw)" }}
          >
            <h2>
              <FileText size={16} /> {t("align.panelTitle")}{" "}
              <span className="muted" style={{ fontWeight: 400, fontSize: "var(--fs-md)" }}>
                ({t("align.linesCount", { count: linesCount })})
              </span>
              <span className="spacer" />
              <button
                type="button"
                className="icon-only"
                onClick={() => setShowTranscriptModal(false)}
                aria-label={t("alignPanel.close")}
              >
                <X size={14} />
              </button>
            </h2>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
              <button
                type="button"
                disabled={running || transcript.trim().length === 0}
                onClick={() => {
                  const formatted = formatTranscriptLines(transcript, 42);
                  setTranscript(formatted);
                  toast.ok(t("alignPanel.autoWrapDone", { lines: formatted ? formatted.split("\n").length : 0 }));
                }}
                title={t("alignPanel.autoWrapHint")}
              >
                <WrapText size={13} /> {t("alignPanel.autoWrap")}
              </button>
              <button
                type="button"
                disabled={running || transcript.length === 0}
                onClick={() => {
                  setTranscript("");
                  setAlignTxtPath(null);
                  toast.info(t("alignPanel.cleared"));
                }}
                title={t("alignPanel.clearHint")}
              >
                <Trash2 size={13} /> {t("alignPanel.clear")}
              </button>
            </div>

            <textarea
              rows={12}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              disabled={running}
              placeholder={t("alignPanel.placeholder")}
              style={{
                width: "100%",
                minHeight: 220,
                fontSize: "var(--fs-md)",
                lineHeight: 1.5,
                resize: "vertical",
                marginTop: 10,
              }}
            />

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <span className="spacer" />
              <button
                type="button"
                className="primary"
                onClick={() => setShowTranscriptModal(false)}
              >
                {t("alignPanel.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {savedSrtModalPath && (
        <div className="modal-backdrop">
          <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()}>
            <h2>
              <CheckCircle2 size={18} style={{ color: "var(--ok)" }} />{" "}
              {t("align.completedTitle")}
            </h2>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                margin: "8px 0 14px",
                padding: "var(--space-3) var(--space-4)",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border)",
                background: "var(--bg-raised)",
                fontSize: "var(--fs-md)",
              }}
            >
              <div>
                <strong>{t("align.fileLabel")}</strong>{" "}
                {savedSrtModalPath.split(/[\\/]/).pop()}
              </div>
              <div className="muted" style={{ wordBreak: "break-all" }}>
                <strong>{t("align.folderLabel")}</strong>{" "}
                {savedSrtModalPath.replace(/[\\/][^\\/]+$/, "")}
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => void revealItemInDir(savedSrtModalPath)}
              >
                <FolderOpen size={14} /> {t("align.openFolder")}
              </button>
              <span className="spacer" />
              <button
                type="button"
                className="primary"
                onClick={() => setSavedSrtModalPath(null)}
              >
                {t("alignPanel.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showVocabModal && (
        <div className="modal-backdrop">
          <div
            className="modal modal-narrow"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 520 }}
          >
            <h2>
              <Plus size={16} /> {t("alignPanel.vocabModalTitle", { count: vocabList.length })}
              <span className="spacer" />
              <button
                type="button"
                className="icon-only"
                onClick={() => setShowVocabModal(false)}
                aria-label={t("alignPanel.close")}
              >
                <X size={14} />
              </button>
            </h2>

            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input
                type="text"
                style={{ flex: 1 }}
                value={newVocabInput}
                onChange={(e) => setNewVocabInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addVocabWords();
                  }
                }}
                placeholder={t("alignPanel.vocabPlaceholder")}
              />
              <button
                type="button"
                className="primary"
                onClick={addVocabWords}
                disabled={!newVocabInput.trim()}
              >
                <Plus size={14} /> {t("alignPanel.vocabAdd")}
              </button>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                marginTop: 12,
                maxHeight: 320,
                overflowY: "auto",
                paddingRight: 2,
              }}
            >
              {vocabList.length === 0 ? (
                <p className="muted" style={{ textAlign: "center", padding: "var(--space-6) 0", fontSize: "var(--fs-md)" }}>
                  {t("alignPanel.vocabEmpty")}
                </p>
              ) : (
                vocabList.map((word, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span
                      className="muted"
                      style={{ width: 32, textAlign: "right", fontSize: "var(--fs-md)", flexShrink: 0 }}
                    >
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      style={{ flex: 1 }}
                      value={word}
                      onChange={(e) => {
                        const next = [...vocabList];
                        next[idx] = e.target.value;
                        saveVocabList(next);
                      }}
                    />
                    <button
                      type="button"
                      className="icon-only"
                      title={t("alignPanel.vocabDeleteHint")}
                      onClick={() => {
                        const next = vocabList.filter((_, i) => i !== idx);
                        saveVocabList(next);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <span className="spacer" />
              <button
                type="button"
                className="primary"
                onClick={() => setShowVocabModal(false)}
              >
                {t("alignPanel.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
