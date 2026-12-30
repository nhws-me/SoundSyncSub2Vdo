import { useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import { saveTextFile } from "../../lib/audio/tauri";
import { segmentsToBlocks } from "../../lib/audio/merge";
import { blocksToSrt } from "../../lib/srt/generate";
import {
  applyAlignEndTiming,
  checkSyncQuality,
  mergeShortBlocksWithNext,
} from "../../lib/align/align";
import {
  applyGlossaryReplacements,
  parseGlossary,
} from "../../lib/align/glossary";
import {
  addThaiInlineSpacing,
  applyThaiInlineSpacingToBlocks,
} from "../../lib/align/spacing";
import { autoSplitLongDurationBlocks } from "../../lib/blocks/qc";
import {
  cancelAlignment,
  checkCtcEnv,
  geminiTranscribe1,
} from "../../lib/align/client";
import { playAlignNotificationSound } from "../../lib/align/notify";
import {
  createMediaApiChecklist,
  estimateMediaApiProgressPct,
  getBaseFileName,
  humanizeAlignError,
  humanizeMediaApiStatus,
  updateMediaApiChecklist,
} from "../../lib/align/progress";
import type { AlignmentSettings } from "../../lib/align/types";
import { runForcedAlignment } from "../../lib/pipeline/align";
import { generateBlocks } from "../../lib/pipeline/generate";
import { executeBatchAlign } from "./batchAlignRunner";

export type AlignRunKind = "align" | "api" | "batchAlign" | null;

interface UseAlignRunnerOptions {
  alignSettings: AlignmentSettings;
  linesCount: number;
  onRequireApiKey: () => void;
}

export function useAlignRunner({
  alignSettings,
  linesCount,
  onRequireApiKey,
}: UseAlignRunnerOptions) {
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
  const setProgress = useAppStore((s) => s.setAlignProgress);
  const batchAlignMode = useAppStore((s) => s.batchAlignMode);
  const setBatchField = useAppStore((s) => s.setBatchField);
  const t = useT();

  const [activeRun, setActiveRun] = useState<AlignRunKind>(null);
  const [savedSrtModalPath, setSavedSrtModalPath] = useState<string | null>(null);
  const apiStopRef = useRef(false);
  const batchAlignStopRef = useRef(false);

  const alignAndSaveSrt = async (path: string, transcriptText: string) => {
    const effective = { ...alignSettings, maxCharsPerCue: 70 };
    await saveSettings({ ...settings, alignment: effective });
    const mergedGlossary = [
      settings.transcription.vocabulary,
      alignSettings.glossary,
    ]
      .filter(Boolean)
      .join("\n");
    const blocks = await runForcedAlignment(
      path,
      transcriptText,
      { ...effective, glossary: mergedGlossary },
      {
        log: appendLog,
        onProgress: (p) => setProgress(p),
      },
    );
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

  const runBatchAlign = (modeOverride?: "txt2srt" | "mediaApi") =>
    executeBatchAlign({
      mode: modeOverride ?? batchAlignMode,
      alignSettings,
      stopRef: batchAlignStopRef,
      onRequireApiKey,
      onStart: () => setActiveRun("batchAlign"),
      onFinish: () => setActiveRun(null),
      t,
    });

  const runApiTranscription = async () => {
    if (!mediaPath || running) return;
    if (
      settings.transcription.provider !== "acp" &&
      settings.transcription.apiKey.trim() === ""
    ) {
      onRequireApiKey();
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
        blocks = applyThaiInlineSpacingToBlocks(
          await generateBlocks(mediaPath, settings, {
            log: appendLog,
            progress: (done, total) =>
              setProgress({
                pct: total > 0 ? Math.round((done / total) * 100) : 0,
                label: `${t("align.transcribing")} ${done}/${total}`,
              }),
            shouldStop: () => apiStopRef.current,
          }),
        );
      } else {
        const parsedGlossary = parseGlossary(
          [settings.transcription.vocabulary, settings.alignment.glossary]
            .filter(Boolean)
            .join("\n"),
        );
        const vocab = parsedGlossary.vocabTerms;

        let lastPct = 10;
        let checklist = createMediaApiChecklist(getBaseFileName(mediaPath));
        setProgress({
          pct: lastPct,
          label: checklist.steps[0].label,
          checklist,
        });
        const unlisten = await listen<string>("align-progress", (e) => {
          const msg = humanizeMediaApiStatus(e.payload);
          lastPct = estimateMediaApiProgressPct(e.payload, lastPct);
          checklist = updateMediaApiChecklist(checklist, e.payload);
          appendLog(`[Gemini Transcribe 1] ${msg}`, "info");
          setProgress({
            pct: lastPct,
            label: msg,
            checklist,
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
          const correctedSegments = out.segments.map((s) => ({
            ...s,
            text: addThaiInlineSpacing(
              parsedGlossary.rules.length > 0
                ? applyGlossaryReplacements(s.text, parsedGlossary.rules)
                : s.text,
            ),
          }));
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
            applyAlignEndTiming(
              mergeShortBlocksWithNext(segmentsToBlocks(correctedSegments), 0.21),
              alignSettings.extendToNext ?? true,
              0.4,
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
      const msg = humanizeAlignError(e instanceof Error ? e.message : String(e));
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
    if (activeRun === "batchAlign" || useAppStore.getState().batchAlignRunning) {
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

  return {
    activeRun,
    savedSrtModalPath,
    setSavedSrtModalPath,
    runAlign,
    runBatchAlign,
    runApiTranscription,
    stopRun,
  };
}
