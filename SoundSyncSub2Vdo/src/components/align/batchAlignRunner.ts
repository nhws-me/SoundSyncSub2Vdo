import type { MutableRefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import { useAppStore } from "../../state/store";
import { toast } from "../../state/toasts";
import { readTextFile, saveTextFile } from "../../lib/audio/tauri";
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
import { addThaiInlineSpacing } from "../../lib/align/spacing";
import { autoSplitLongDurationBlocks } from "../../lib/blocks/qc";
import {
  geminiTranscribeBatchRun,
  geminiTranscribeBatchStop,
} from "../../lib/align/client";
import { playAlignNotificationSound } from "../../lib/align/notify";
import {
  createMediaApiChecklist,
  estimateMediaApiProgressPct,
  humanizeAlignError,
  humanizeMediaApiStatus,
  updateMediaApiChecklist,
} from "../../lib/align/progress";
import type { AlignmentSettings } from "../../lib/align/types";
import { runForcedAlignment } from "../../lib/pipeline/align";
import type { TKey } from "../../lib/i18n";

export interface BatchAlignRunParams {
  mode: "txt2srt" | "mediaApi";
  alignSettings: AlignmentSettings;
  stopRef: MutableRefObject<boolean>;
  onRequireApiKey: () => void;
  onStart: () => void;
  onFinish: () => void;
  t: (key: TKey, params?: Record<string, string | number>) => string;
}

export async function executeBatchAlign({
  mode,
  alignSettings,
  stopRef,
  onRequireApiKey,
  onStart,
  onFinish,
  t,
}: BatchAlignRunParams): Promise<void> {
  const state = useAppStore.getState();
  const {
    batchAlignItems,
    batchAlignDelaySec,
    alignRunning,
    batchAlignRunning,
    settings,
    appendLog,
    setAlignRunning,
    setGenerating,
    setAlignProgress,
    setBatchField,
  } = state;

  const targets = batchAlignItems.filter((item) =>
    mode === "mediaApi"
      ? item.selected && item.status === "pending"
      : item.selected && item.hasTxt && item.status === "pending",
  );
  if (targets.length === 0 || alignRunning || batchAlignRunning) return;

  if (mode === "mediaApi" && settings.transcription.apiKey.trim() === "") {
    onRequireApiKey();
    toast.err(t("align.enterApiKey"));
    return;
  }

  stopRef.current = false;
  onStart();
  setAlignRunning(true);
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

  const targetIndices: number[] = [];
  for (let idx = 0; idx < batchAlignItems.length; idx++) {
    const item = batchAlignItems[idx];
    const isTarget =
      mode === "mediaApi"
        ? item.selected && item.status === "pending"
        : item.selected && item.hasTxt && item.status === "pending";
    if (isTarget) targetIndices.push(idx);
  }

  const isStopRequested = () =>
    stopRef.current || useAppStore.getState().batchAlignStopping;

  let processed = 0;
  try {
    for (let tIdx = 0; tIdx < targetIndices.length; tIdx++) {
      if (isStopRequested()) break;
      const i = targetIndices[tIdx];
      const item = batchAlignItems[i];
      const nextItem =
        tIdx + 1 < targetIndices.length
          ? batchAlignItems[targetIndices[tIdx + 1]]
          : null;

      processed++;
    setAlignProgress({
      pct: Math.round(((processed - 1) / targets.length) * 100),
      label: t("alignPanel.batchProgress", {
        done: processed,
        total: targets.length,
        name: item.name,
      }),
    });

    setBatchField({
      batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
        idx === i
          ? { ...it, status: "running", pct: 0, statusText: undefined, error: undefined }
          : it,
      ),
    });

    appendLog(
      t("alignPanel.batchItemLog", {
        mode: mode === "mediaApi" ? "API" : "txt>srt",
        done: processed,
        total: targets.length,
        name: item.name,
      }),
      "run",
    );

    try {
      let blocks;
      if (mode === "mediaApi") {
        let lastItemPct = 0;
        let checklist = createMediaApiChecklist(item.name, processed, targets.length);
        setAlignProgress({
          pct: lastItemPct,
          label: checklist.steps[0].label,
          checklist,
        });
        const unlisten = await listen<string>("align-progress", (e) => {
          const msg = humanizeMediaApiStatus(e.payload);
          lastItemPct = estimateMediaApiProgressPct(e.payload, lastItemPct);
          checklist = updateMediaApiChecklist(checklist, e.payload);
          appendLog(`[Batch ${item.name}] ${msg}`, "info");
          setAlignProgress({
            pct: lastItemPct,
            label: `[${processed}/${targets.length}] ${item.name} — ${msg}`,
            checklist,
          });
          setBatchField({
            batchAlignItems: useAppStore
              .getState()
              .batchAlignItems.map((it, idx) =>
                idx === i
                  ? { ...it, status: "running", pct: lastItemPct, statusText: msg }
                  : it,
              ),
          });
        });
        let out;
        try {
          out = await geminiTranscribeBatchRun(
            item.path,
            nextItem?.path ?? null,
            alignSettings.pythonPath,
            settings.transcription.apiKey,
            vocab,
            alignSettings.language || "th",
          );
        } finally {
          unlisten();
        }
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
        const txtOutPath = item.path.replace(/\.[^.\\/]+$/, "") + ".txt";
        await saveTextFile(txtOutPath, txtContent);
        blocks = autoSplitLongDurationBlocks(
          applyAlignEndTiming(
            mergeShortBlocksWithNext(segmentsToBlocks(correctedSegments), 0.21),
            alignSettings.extendToNext ?? true,
            0.4,
          ),
        ).blocks;
      } else {
        const transcriptText = await readTextFile(item.txtPath);
        const mergedGlossary = [
          settings.transcription.vocabulary,
          alignSettings.glossary,
        ]
          .filter(Boolean)
          .join("\n");
        blocks = await runForcedAlignment(
          item.path,
          transcriptText,
          { ...alignSettings, maxCharsPerCue: 70, glossary: mergedGlossary },
          {
            log: (msg, status) =>
              appendLog(`[Batch ${item.name}] ${msg}`, status),
            onProgress: (p) => {
              setAlignProgress({
                pct: p.pct,
                label: t("alignPanel.batchAlignProgress", {
                  done: processed,
                  total: targets.length,
                  name: item.name,
                  pct: p.pct,
                }),
              });
              setBatchField({
                batchAlignItems: useAppStore
                  .getState()
                  .batchAlignItems.map((it, idx) =>
                    idx === i
                      ? { ...it, status: "running", pct: p.pct, statusText: p.label }
                      : it,
                  ),
              });
            },
          },
        );
      }
      await saveTextFile(item.srtPath, blocksToSrt(blocks));
      const qc = checkSyncQuality(blocks);
      appendLog(`[Batch ${item.name}] ${qc.summary}`, qc.ok ? "ok" : "err");
      doneCount++;
      setBatchField({
        batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
          idx === i
            ? {
                ...it,
                status: "done",
                pct: 100,
                statusText: undefined,
                hasSrt: true,
                hasTxt: mode === "mediaApi" ? true : it.hasTxt,
                blocksCount: blocks.length,
              }
            : it,
        ),
      });
      setAlignProgress({
        pct: Math.round((doneCount / targets.length) * 100),
        label: t("alignPanel.batchDoneItem", {
          done: doneCount,
          total: targets.length,
          name: item.name,
        }),
      });
      appendLog(
        `[Batch ${doneCount}/${targets.length}] Saved ${item.srtPath} (${blocks.length} blocks)`,
        "ok",
      );
      if (
        (useAppStore.getState().settings.alignment?.notifySound ?? true) &&
        processed < targets.length
      ) {
        playAlignNotificationSound(1);
      }

      if (
        mode === "mediaApi" &&
        processed < targets.length &&
        batchAlignDelaySec > 0 &&
        !isStopRequested()
      ) {
        for (let rem = batchAlignDelaySec; rem > 0; rem--) {
          if (isStopRequested()) break;
          setAlignProgress({
            pct: Math.round((doneCount / targets.length) * 100),
            label: t("alignPanel.quotaWait", {
              sec: rem,
              done: doneCount,
              total: targets.length,
            }),
          });
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    } catch (e) {
      const rawMsg = e instanceof Error ? e.message : String(e);
      if (isStopRequested() || rawMsg.includes("Stopped by user")) {
        setBatchField({
          batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
            idx === i
              ? { ...it, status: "pending", error: undefined, pct: 0, statusText: undefined }
              : it,
          ),
        });
        appendLog(t("align.stopped"), "info");
        break;
      }
      errorCount++;
      const msg = humanizeAlignError(rawMsg);
      setBatchField({
        batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
          idx === i
            ? { ...it, status: "error", error: msg, pct: 0, statusText: undefined }
            : it,
        ),
      });
      appendLog(
        `[Batch ${processed}/${targets.length}] Failed ${item.name}: ${msg}`,
        "err",
      );
    }
    }
  } finally {
    if (mode === "mediaApi") {
      await geminiTranscribeBatchStop().catch(() => {});
    }
  }

  onFinish();
  setAlignRunning(false);
  setGenerating(false);
  setAlignProgress(null);
  setBatchField({ batchAlignRunning: false, batchAlignStopping: false });
  appendLog(
    `Batch alignment finished: ${doneCount}/${targets.length} done, ${errorCount} failed`,
    errorCount > 0 ? "err" : "ok",
  );
  if (
    !isStopRequested() &&
    doneCount > 0 &&
    (useAppStore.getState().settings.alignment?.notifySound ?? true)
  ) {
    playAlignNotificationSound(2);
  }
}
