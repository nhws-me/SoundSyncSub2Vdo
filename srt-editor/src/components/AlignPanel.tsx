import { useEffect, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
  parseTranscriptLines,
  setBlockGapBeforeNext,
} from "../lib/align/align";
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
  const hasBlocks = useAppStore((s) => s.blocks.length > 0);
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

  const [expanded, setExpanded] = useState(
    () => useAppStore.getState().blocks.length === 0,
  );
  const prevHasBlocksRef = useRef(hasBlocks);
  useEffect(() => {
    if (!prevHasBlocksRef.current && hasBlocks) {
      setExpanded(false);
    }
    prevHasBlocksRef.current = hasBlocks;
  }, [hasBlocks]);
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
    if (alignSettings.notifySound ?? true) {
      playAlignNotificationSound();
    }
    toast.ok(t("toast.alignDone", { count: blocks.length }));
  };

  const runAlign = async () => {
    if (!mediaPath || running || linesCount === 0) return;
    try {
      const env = await checkCtcEnv(alignSettings.pythonPath);
      if (!env.pythonOk) {
        toast.err(`ยังไม่ได้ตั้งค่า Python สำหรับจัดเวลาซับ: ${env.pythonDetail}`);
        return;
      }
      if (!env.modelReady) {
        toast.err("ยังไม่พบโมเดล CTC Forced Aligner — กรุณาเปิดตั้งค่า (⚙) มุมบนขวา → แท็บ 'ตั้งค่าขั้นสูง' เพื่อดาวน์โหลดโมเดล");
        return;
      }
    } catch {
      // Fallback: let alignment run if check fails unexpectedly
    }
    setActiveRun("align");
    setRunning(true);
    setGenerating(true);
    setProgress({ pct: 0, label: "กำลังเริ่มต้น…" });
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

    const vocab = Array.from(
      new Set(
        (settings.transcription.vocabulary ?? "")
          .split(/[\n,;]+/)
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );

    let processed = 0;
    for (let i = 0; i < batchAlignItems.length; i++) {
      if (batchAlignStopRef.current) break;
      const item = batchAlignItems[i];
      const isTarget = mode === "mediaApi" ? item.selected && item.status === "pending" : item.selected && item.hasTxt && item.status === "pending";
      if (!isTarget) continue;

      processed++;
      setProgress({
        pct: Math.round(((processed - 1) / targets.length) * 100),
        label: `กำลังทำทั้งโฟลเดอร์ ${processed}/${targets.length}: ${item.name}`,
      });

      setBatchField({
        batchAlignItems: useAppStore.getState().batchAlignItems.map((it, idx) =>
          idx === i ? { ...it, status: "running", pct: 0, error: undefined } : it,
        ),
      });

      appendLog(
        `กำลังทำทั้งโฟลเดอร์ (${mode === "mediaApi" ? "API" : "txt>srt"}) ${processed}/${targets.length}: ${item.name}`,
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
            throw new Error("gemini-transcribe-1 ไม่พบเสียงพูดในไฟล์นี้");
          }
          const txtContent = out.segments
            .map((s) => s.text.trim())
            .filter(Boolean)
            .join("\n");
          const txtOutPath = item.path.replace(/\.[^.\\/]+$/, "") + ".txt";
          await saveTextFile(txtOutPath, txtContent);
          blocks = setBlockGapBeforeNext(segmentsToBlocks(out.segments), 0.4, 0.25);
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
                  label: `กำลังจัดเวลาทั้งโฟลเดอร์ ${processed}/${targets.length}: ${item.name} (${p.pct}%)`,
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
          label: `เสร็จสิ้น ${doneCount}/${targets.length}: ${item.name}`,
        });
        appendLog(
          `[Batch ${doneCount}/${targets.length}] Saved ${item.srtPath} (${blocks.length} blocks)`,
          "ok",
        );

        if (mode === "mediaApi" && processed < targets.length && batchAlignDelaySec > 0 && !batchAlignStopRef.current) {
          for (let rem = batchAlignDelaySec; rem > 0; rem--) {
            if (batchAlignStopRef.current) break;
            setProgress({
              pct: Math.round((doneCount / targets.length) * 100),
              label: `พักรอโควตา API ${rem} วินาที ก่อนเริ่มไฟล์ถัดไป (${doneCount}/${targets.length})…`,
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
        const vocab = Array.from(
          new Set(
            (settings.transcription.vocabulary ?? "")
              .split(/[\n,;]+/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        );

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
            throw new Error("gemini-transcribe-1 ไม่พบเสียงพูดในไฟล์นี้");
          }
          const txtContent = out.segments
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
          blocks = setBlockGapBeforeNext(segmentsToBlocks(out.segments), 0.4, 0.25);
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
      if (alignSettings.notifySound ?? true) {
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

  return (
    <section className="align-panel">
      {/* Action Card (Layout 2) */}
      <div className="ui-toolbar-stack" style={{ paddingTop: 2 }}>
        <div className="ui-card">
          <div className="ui-card-group">
            <button
              className="align-collapse-btn"
              onClick={() => setExpanded((v) => !v)}
              type="button"
              style={{ boxShadow: "none", border: "none", background: "transparent", padding: "2px 4px" }}
            >
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <FileText size={14} />
              <strong>{t("align.panelTitle")}</strong>
              <span className="muted" style={{ fontWeight: 400 }}>
                ({t("align.linesCount", { count: linesCount })})
              </span>
            </button>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={alignSettings.notifySound ?? true}
                onChange={(e) => {
                  const next = { ...alignSettings, notifySound: e.target.checked };
                  setAlignSettings(next);
                  void saveSettings({ ...settings, alignment: next });
                }}
                disabled={running}
              />
              {t("align.notifySound")}
            </label>

            <button
              type="button"
              onClick={() => setShowVocabModal(true)}
              disabled={running}
              title="จัดการคลังคำศัพท์เฉพาะทาง (สูงสุด 1,000 คำ)"
              style={{ padding: "4px 10px", fontSize: 12 }}
            >
              <Plus size={13} /> เพิ่มศัพท์เฉพาะทาง ({vocabList.length})
            </button>

            <div
              className="qc-filter-group"
              role="group"
              aria-label="โหมดผู้พูด"
              style={{ gap: 4 }}
            >
              <button
                type="button"
                disabled={running}
                className={
                  (settings.transcription.diarizationMode ?? "narrator") === "narrator"
                    ? "qc-pill active"
                    : "qc-pill"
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
                title="ถอดเสียงเฉพาะผู้บรรยายหลัก"
              >
                <User size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />
                เฉพาะผู้บรรยายหลัก
              </button>
              <button
                type="button"
                disabled={running}
                className={
                  settings.transcription.diarizationMode === "all"
                    ? "qc-pill active"
                    : "qc-pill"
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
                title="เก็บทุกเสียงสนทนาในคลิป"
              >
                <Users size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />
                เก็บทุกเสียงสนทนา
              </button>
            </div>
          </div>

          <div className="ui-card-group">
            <button
              type="button"
              className="status-dot-btn"
              onClick={() => openSettingsAt("advanced")}
              title={
                ctcReady === true
                  ? "ระบบจัดเวลาซับอัตโนมัติ (CTC Forced Aligner) ทำงานปกติ พร้อมใช้งานทันที — คลิกเพื่อดูการตั้งค่า"
                  : ctcReady === false
                    ? "ระบบจัดเวลาซับอัตโนมัติยังไม่ได้ติดตั้งหรือดาวน์โหลดโมเดล — คลิกที่นี่เพื่อเปิดหน้าตั้งค่าและกดดาวน์โหลดได้เลย"
                    : "กำลังตรวจสอบความพร้อมของระบบจัดเวลาซับอัตโนมัติ…"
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
              {ctcReady === true
                ? "ระบบจัดเวลาซับ: พร้อม"
                : ctcReady === false
                  ? "ระบบจัดเวลาซับ: ยังไม่พร้อม (คลิกตั้งค่า)"
                  : "ระบบจัดเวลาซับ: กำลังเช็ก…"}
            </button>

            <button
              type="button"
              className="status-dot-btn"
              onClick={() => openSettingsAt("advanced")}
              title={
                geminiReady
                  ? "รหัส Gemini API Key สำหรับถอดเสียงอัตโนมัติตั้งค่าเรียบร้อย พร้อมใช้งาน — คลิกเพื่อแก้ไขหรือทดสอบคีย์"
                  : "ยังไม่ได้ใส่รหัส Gemini API Key (ต้องใส่ก่อนกดถอดเสียงจากไฟล์สื่อ) — คลิกที่นี่เพื่อกรอกคีย์ได้เลย"
              }
            >
              <span
                className={geminiReady ? "status-dot ready" : "status-dot warn"}
              />
              {geminiReady
                ? "คีย์ AI ถอดเสียง: พร้อม"
                : "คีย์ AI ถอดเสียง: ยังไม่ใส่คีย์ (คลิกตั้งค่า)"}
            </button>

            <button
              type="button"
              className={(activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt")) ? "danger" : "primary"}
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
              title="นำบทพูด .txt ที่มีอยู่มาซิงค์เวลาเป็น .srt"
            >
              {activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt") ? (
                <Square size={13} />
              ) : running ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Play size={14} />
              )}
              {activeRun === "align" || (activeRun === "batchAlign" && batchAlignMode === "txt2srt")
                ? t("toolbar.stop")
                : batchTxtCount > 0
                  ? `txt>srt (${batchTxtCount})`
                  : "txt>srt"}
            </button>

            <button
              type="button"
              className={(activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi")) ? "danger" : "primary"}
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
              title="ถอดเสียงและสร้าง .txt + .srt ด้วย Gemini Transcribe 1 API"
            >
              {activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi") ? (
                <Square size={13} />
              ) : running ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <KeyRound size={14} />
              )}
              {activeRun === "api" || (activeRun === "batchAlign" && batchAlignMode === "mediaApi")
                ? t("toolbar.stop")
                : batchApiCount > 0
                  ? `Media>txt&srt (${batchApiCount})`
                  : "Media>txt&srt"}
            </button>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="align-panel-body">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={running || transcript.trim().length === 0}
                onClick={() => {
                  const formatted = formatTranscriptLines(transcript, 42);
                  setTranscript(formatted);
                  toast.ok(`จัดบรรทัดอัตโนมัติแล้ว (${formatted ? formatted.split("\n").length : 0} บรรทัด)`);
                }}
                title="จัดแบ่งบรรทัดบทพูดยาวๆ ตามวรรค/ประโยค (ไม่เกิน 42 ตัวอักษร) และลบช่องว่างซ้ำ"
                style={{ padding: "3px 9px", fontSize: 12 }}
              >
                <WrapText size={13} /> จัดบรรทัดอัตโนมัติ
              </button>
              <button
                type="button"
                disabled={running || transcript.length === 0}
                onClick={() => {
                  setTranscript("");
                  setAlignTxtPath(null);
                  toast.info("ล้างข้อความบทพูดแล้ว");
                }}
                title="ล้างข้อความบทพูดทั้งหมด"
                style={{ padding: "3px 9px", fontSize: 12 }}
              >
                <Trash2 size={13} /> ล้างข้อความ
              </button>
            </div>
            <textarea
              rows={4}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              disabled={running}
              placeholder="วางหรือเปิดไฟล์บทพูด (.txt) ที่นี่ก่อนกด txt>srt…"
              style={{ width: "100%", fontSize: 12.5, resize: "vertical" }}
            />
          </div>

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
                className="primary"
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
                padding: "10px 12px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--bg-raised)",
                fontSize: 13,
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
                ปิด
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
              <Plus size={16} /> คลังคำศัพท์เฉพาะทาง ({vocabList.length} / 1,000 คำ)
              <span className="spacer" />
              <button
                type="button"
                className="icon-only"
                onClick={() => setShowVocabModal(false)}
                aria-label="ปิด"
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
                placeholder="พิมพ์คำศัพท์ใหม่ (เพิ่มหลายคำคั่นด้วย , ได้)"
              />
              <button
                type="button"
                className="primary"
                onClick={addVocabWords}
                disabled={!newVocabInput.trim()}
              >
                <Plus size={14} /> เพิ่มคำ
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
                <p className="muted" style={{ textAlign: "center", padding: "20px 0", fontSize: 12.5 }}>
                  ยังไม่มีคำศัพท์ในคลัง — พิมพ์คำด้านบนเพื่อเพิ่มได้เลยครับ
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
                      style={{ width: 32, textAlign: "right", fontSize: 12.5, flexShrink: 0 }}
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
                      title="ลบคำนี้"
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
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
