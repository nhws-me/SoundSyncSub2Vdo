import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Headphones,
  Loader2,
  Merge,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { getMedia } from "../lib/player";
import { blocksToSrt } from "../lib/srt/generate";
import { blocksToParagraphs } from "../lib/srt/text";
import { saveTextFile } from "../lib/audio/tauri";
import { findActiveBlock } from "../lib/blocks/active";
import { computeBlockGap, formatBlockGap } from "../lib/blocks/timing";
import {
  analyzeBlocksQc,
  autoSplitLongDurationBlocks,
  DEFAULT_QC_MAX_DURATION_SEC,
  DEFAULT_QC_MAX_GAP_SEC,
  DEFAULT_SPLIT_GAP_SEC,
  type QcIssueKind,
} from "../lib/blocks/qc";
import { applyGlossaryToBlocks, parseGlossary } from "../lib/align/glossary";
import { AlignPanel } from "./AlignPanel";
import { PlayerPane } from "./PlayerPane";
import { TimeField } from "./TimeField";
import {
  buildClipRanges,
  buildMergedSubtitles,
  calculateTotalClipDuration,
  deriveMergedSrtPath,
  exportAudioClips,
  formatClipDurationSummary,
  type ClipExportMode,
  type ClipFormat,
  type ClipRange,
} from "../lib/audio/clips";

type QcFilterMode = "all" | "issues" | QcIssueKind;

function formatDur(sec: number): string {
  const s = Math.max(0, sec);
  return `${s.toFixed(1)}s`;
}

export function SoundSubTab() {
  const mediaPath = useAppStore((s) => s.mediaPath);
  const blocks = useAppStore((s) => s.blocks);
  const currentTime = useAppStore((s) => s.currentTime);
  const selectedBlockIds = useAppStore((s) => s.selectedBlockIds);
  const toggleBlockSelected = useAppStore((s) => s.toggleBlockSelected);
  const selectAllBlocks = useAppStore((s) => s.selectAllBlocks);
  const clearBlockSelection = useAppStore((s) => s.clearBlockSelection);
  const invertBlockSelection = useAppStore((s) => s.invertBlockSelection);
  const setTimes = useAppStore((s) => s.setTimes);
  const editText = useAppStore((s) => s.editText);
  const mergeNext = useAppStore((s) => s.mergeNext);
  const removeBlock = useAppStore((s) => s.remove);
  const setBlocks = useAppStore((s) => s.setBlocks);
  const applyBulkEdit = useAppStore((s) => s.applyBulkEdit);
  const settings = useAppStore((s) => s.settings);
  const appendLog = useAppStore((s) => s.appendLog);
  const t = useT();

  const [qcFilter, setQcFilter] = useState<QcFilterMode>("all");
  const [followPlayhead, setFollowPlayhead] = useState(true);

  const [search, setSearch] = useState("");
  const [tableFontPx, setTableFontPx] = useState(14);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [format, setFormat] = useState<ClipFormat>("mp3");
  const [mode, setMode] = useState<ClipExportMode>("merge");
  const padStart = 0.1;
  const padEnd = 0.2;
  const fadeEdges = true;
  const normalizeAudio = false;
  const [autoExportSrt, setAutoExportSrt] = useState(true);
  const [exportBaseName, setExportBaseName] = useState("");
  const [rightOpen, setRightOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sound-sub-right-open") !== "false";
    } catch {
      return true;
    }
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("sound-sub-right-width"));
      return Number.isFinite(saved) && saved >= 280 && saved <= 700 ? saved : 380;
    } catch {
      return 380;
    }
  });
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem("sound-sub-right-open", String(rightOpen));
    } catch {
      // ignore storage errors
    }
  }, [rightOpen]);

  useEffect(() => {
    try {
      localStorage.setItem("sound-sub-right-width", String(rightWidth));
    } catch {
      // ignore storage errors
    }
  }, [rightWidth]);

  const startResizeRight = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const wasOpen = rightOpen;
    const startWidth = wasOpen ? rightWidth : 0;
    let didDrag = false;
    const COLLAPSE_THRESHOLD = 180;

    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) > 3) {
        didDrag = true;
      }
      const rawWidth = startWidth + (startX - ev.clientX);
      if (wasOpen) {
        if (rawWidth < COLLAPSE_THRESHOLD) {
          setRightOpen(false);
        } else {
          setRightOpen(true);
          setRightWidth(Math.min(700, Math.max(280, rawWidth)));
        }
      } else if (rawWidth > 24) {
        setRightOpen(true);
        setRightWidth(Math.min(700, Math.max(280, rawWidth)));
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!wasOpen && !didDrag) {
        setRightOpen(true);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const [outDir, setOutDir] = useState("");
  const [running, setRunning] = useState(false);
  const [copiedTxt, setCopiedTxt] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Queue / segment preview player state
  const [previewing, setPreviewing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(-1);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const previewRangesRef = useRef<ClipRange[]>([]);
  const previewStepRef = useRef(0);
  const anchorIdxRef = useRef<number | null>(null);
  const tableWrapRef = useRef<HTMLDivElement>(null);

  const playheadActiveId = findActiveBlock(blocks, currentTime)?.id;
  const selectedSet = useMemo(() => new Set(selectedBlockIds), [selectedBlockIds]);
  const qc = useMemo(() => analyzeBlocksQc(blocks), [blocks]);
  const glossaryRules = useMemo(
    () =>
      parseGlossary(
        [settings.transcription.vocabulary, settings.alignment.glossary]
          .filter(Boolean)
          .join("\n"),
      ).rules,
    [settings.transcription.vocabulary, settings.alignment.glossary],
  );

  useEffect(() => {
    if (!followPlayhead || !playheadActiveId) return;
    const container = tableWrapRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(playheadActiveId)}"]`,
    );
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [playheadActiveId, followPlayhead]);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return blocks
      .map((block, index) => ({
        block,
        index,
        issues: qc.issuesById[block.id] ?? [],
      }))
      .filter(({ block, issues }) => {
        if (qcFilter === "issues" && issues.length === 0) return false;
        if (qcFilter !== "all" && qcFilter !== "issues" && !issues.includes(qcFilter)) {
          return false;
        }
        if (q && !block.text.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [blocks, qc.issuesById, qcFilter, search]);

  const handleRowClick = (
    e: React.MouseEvent,
    blockId: string,
    globalIdx: number,
  ) => {
    setActiveId(blockId);
    tableWrapRef.current?.focus();
    if (e.shiftKey && anchorIdxRef.current !== null) {
      const lo = Math.min(anchorIdxRef.current, globalIdx);
      const hi = Math.max(anchorIdxRef.current, globalIdx);
      const rangeIds = blocks.slice(lo, hi + 1).map((b) => b.id);
      setHighlightedIds(rangeIds);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setHighlightedIds((current) =>
        current.includes(blockId)
          ? current.filter((id) => id !== blockId)
          : [...current, blockId],
      );
      anchorIdxRef.current = globalIdx;
      return;
    }
    setHighlightedIds([blockId]);
    anchorIdxRef.current = globalIdx;
  };

  const toggleHighlightedSelection = () => {
    const targets =
      highlightedIds.length > 0
        ? highlightedIds
        : activeBlock
          ? [activeBlock.id]
          : [];
    if (targets.length === 0) return;
    const current = useAppStore.getState().selectedBlockIds;
    const selected = new Set(current);
    const allSelected = targets.every((id) => selected.has(id));
    useAppStore.setState({
      selectedBlockIds: allSelected
        ? current.filter((id) => !targets.includes(id))
        : Array.from(new Set([...current, ...targets])),
    });
  };

  const handleTableKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (visibleEntries.length === 0) return;
    if (e.code === "Space") {
      e.preventDefault();
      e.stopPropagation();
      toggleHighlightedSelection();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const curPos = visibleEntries.findIndex((x) => x.block.id === activeBlock?.id);
      const nextPos =
        e.key === "ArrowDown"
          ? Math.min(visibleEntries.length - 1, curPos + 1)
          : Math.max(0, curPos - 1);
      const target = visibleEntries[nextPos]?.block;
      if (target) {
        setActiveId(target.id);
        const gIdx = blocks.findIndex((b) => b.id === target.id);
        if (!e.shiftKey) {
          setHighlightedIds([target.id]);
          anchorIdxRef.current = gIdx;
        } else if (anchorIdxRef.current !== null && gIdx >= 0) {
          const lo = Math.min(anchorIdxRef.current, gIdx);
          const hi = Math.max(anchorIdxRef.current, gIdx);
          const rangeIds = blocks.slice(lo, hi + 1).map((b) => b.id);
          setHighlightedIds(rangeIds);
        }
      }
    }
  };

  const activeIdx = useMemo(() => {
    if (!activeId) return blocks.length > 0 ? 0 : -1;
    const idx = blocks.findIndex((b) => b.id === activeId);
    return idx >= 0 ? idx : blocks.length > 0 ? 0 : -1;
  }, [blocks, activeId]);

  const activeBlock = activeIdx >= 0 ? blocks[activeIdx] : null;
  const exportCount =
    selectedBlockIds.length > 0 ? selectedBlockIds.length : blocks.length;
  const selectedTotalSec = useMemo(
    () =>
      selectedBlockIds.length > 0
        ? calculateTotalClipDuration(blocks, selectedBlockIds, padStart, padEnd)
        : 0,
    [blocks, selectedBlockIds, padStart, padEnd],
  );
  const exportTotalSec = useMemo(
    () => calculateTotalClipDuration(blocks, selectedBlockIds, padStart, padEnd),
    [blocks, selectedBlockIds, padStart, padEnd],
  );
  const extendTargets =
    selectedBlockIds.length > 0
      ? selectedBlockIds
      : activeBlock
        ? [activeBlock.id]
        : [];
  const canExtendTargets = extendTargets.some((id) => {
    const index = blocks.findIndex((block) => block.id === id);
    return index >= 0 && index < blocks.length - 1;
  });

  const mediaFileName = useMemo(() => {
    if (!mediaPath) return "";
    return mediaPath.split(/[\\/]/).pop() || "";
  }, [mediaPath]);

  const defaultBaseName = useMemo(() => {
    if (!mediaPath) return "clips";
    return mediaPath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "clips";
  }, [mediaPath]);

  useEffect(() => {
    if (mediaPath) {
      setExportBaseName(defaultBaseName);
    }
  }, [mediaPath, defaultBaseName]);

  useEffect(() => {
    if (mediaPath && !outDir) {
      const dir = mediaPath.replace(/[\\/][^\\/]+$/, "");
      if (dir && dir !== mediaPath) setOutDir(dir);
    }
  }, [mediaPath, outDir]);

  const stopPreview = () => {
    const media = getMedia();
    if (media && !media.paused) media.pause();
    setPreviewing(false);
    setPaused(false);
    setPreviewIdx(-1);
  };

  const playRanges = (ranges: ClipRange[]) => {
    const media = getMedia();
    if (!media || ranges.length === 0) return;
    previewRangesRef.current = ranges;
    previewStepRef.current = 0;
    setPreviewIdx(0);
    setPreviewing(true);
    setPaused(false);
    media.currentTime = ranges[0].startSec;
    void media.play().catch(() => {});
  };

  const startPreviewChecked = () => {
    const media = getMedia();
    if (!media || blocks.length === 0) return;
    const ranges = buildClipRanges(
      blocks,
      selectedBlockIds,
      padStart,
      padEnd,
      Number.isFinite(media.duration) ? media.duration : undefined,
    );
    playRanges(ranges);
  };

  const startPreviewSelectedRow = () => {
    const media = getMedia();
    if (!media || !activeBlock) return;
    const ranges = buildClipRanges(
      blocks,
      [activeBlock.id],
      padStart,
      padEnd,
      Number.isFinite(media.duration) ? media.duration : undefined,
    );
    playRanges(ranges);
  };

  const jumpPreviewStep = (delta: number) => {
    const media = getMedia();
    const ranges = previewRangesRef.current;
    if (!media || ranges.length === 0) return;
    const next = Math.max(0, Math.min(ranges.length - 1, previewStepRef.current + delta));
    previewStepRef.current = next;
    setPreviewIdx(next);
    setPaused(false);
    media.currentTime = ranges[next].startSec;
    void media.play().catch(() => {});
  };

  const togglePauseResume = () => {
    const media = getMedia();
    if (!media || !previewing) return;
    if (media.paused) {
      setPaused(false);
      void media.play().catch(() => {});
    } else {
      media.pause();
      setPaused(true);
    }
  };

  useEffect(() => {
    if (!previewing || paused) return;
    const timer = window.setInterval(() => {
      const media = getMedia();
      const ranges = previewRangesRef.current;
      const step = previewStepRef.current;
      if (!media || step >= ranges.length) {
        stopPreview();
        return;
      }
      if (media.currentTime >= ranges[step].endSec) {
        const next = step + 1;
        if (next >= ranges.length) {
          stopPreview();
        } else {
          previewStepRef.current = next;
          setPreviewIdx(next);
          media.currentTime = ranges[next].startSec;
        }
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [previewing, paused]);

  const pickOutFolder = async () => {
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked === "string") setOutDir(picked);
  };

  const mergeSelectedRows = () => {
    const indices = blocks
      .map((b, i) => (selectedSet.has(b.id) ? i : -1))
      .filter((i) => i >= 0);
    if (indices.length < 2) return;
    const firstId = blocks[indices[0]].id;
    for (let k = indices.length - 1; k >= 1; k--) {
      const curBlocks = useAppStore.getState().blocks;
      const prevIdx = indices[k - 1];
      if (prevIdx < curBlocks.length - 1) {
        mergeNext(curBlocks[prevIdx].id);
      }
    }
    setActiveId(firstId);
  };

  const applyGlossaryToSubtitles = () => {
    if (blocks.length === 0) return;
    if (glossaryRules.length === 0) {
      toast.info(t("soundSub.applyGlossaryNoRules"));
      return;
    }
    const { blocks: nextBlocks, replacedCount } = applyGlossaryToBlocks(
      blocks,
      glossaryRules,
    );
    if (replacedCount === 0) {
      toast.info(t("soundSub.applyGlossaryNoMatch"));
      return;
    }
    applyBulkEdit(nextBlocks, "history.applyGlossary");
    toast.ok(t("soundSub.applyGlossaryDone", { count: replacedCount }));
  };

  const handleAutoSplitAllLongDuration = () => {
    const { blocks: nextBlocks, splitCount, createdParts } =
      autoSplitLongDurationBlocks(
        blocks,
        DEFAULT_QC_MAX_DURATION_SEC,
        DEFAULT_SPLIT_GAP_SEC,
      );
    if (splitCount === 0) return;
    applyBulkEdit(nextBlocks, "history.splitLongDuration");
    toast.ok(
      t("qc.splitAllLongDurationDone", {
        count: splitCount,
        parts: createdParts,
      }),
    );
  };

  const addSegmentAfterActive = () => {
    const base = activeBlock;
    const idx = activeIdx >= 0 ? activeIdx : blocks.length - 1;
    const start = base ? base.end : 0;
    const nextStart =
      idx >= 0 && idx + 1 < blocks.length ? blocks[idx + 1].start : start + 3;
    const end = Math.max(start + 0.5, Math.min(start + 2.0, nextStart));
    const newId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `seg-${Date.now()}`;
    const next = [
      ...blocks.slice(0, idx + 1),
      { id: newId, start, end, text: t("soundSub.newBlockText") },
      ...blocks.slice(idx + 1),
    ];
    setBlocks(next);
    setActiveId(newId);
  };

  const deleteActiveSegment = () => {
    if (!activeBlock) return;
    const nextIdx = Math.min(activeIdx, blocks.length - 2);
    removeBlock(activeBlock.id);
    if (nextIdx >= 0 && blocks[nextIdx]) {
      setActiveId(blocks[nextIdx === activeIdx ? activeIdx + 1 : nextIdx]?.id ?? null);
    }
  };

  const nudgeStart = (delta: number) => {
    if (!activeBlock) return;
    const nextStart = Math.max(0, Math.round((activeBlock.start + delta) * 100) / 100);
    if (nextStart < activeBlock.end - 0.1) {
      setTimes(activeBlock.id, nextStart, activeBlock.end);
    }
  };

  const nudgeEnd = (delta: number) => {
    if (!activeBlock) return;
    const nextEnd = Math.max(
      activeBlock.start + 0.1,
      Math.round((activeBlock.end + delta) * 100) / 100,
    );
    setTimes(activeBlock.id, activeBlock.start, nextEnd);
  };

  const extendToNextSegment = () => {
    const indices = extendTargets
      .map((id) => blocks.findIndex((block) => block.id === id))
      .filter((index) => index >= 0 && index < blocks.length - 1)
      .sort((a, b) => b - a);
    for (const index of indices) {
      const current = useAppStore.getState().blocks;
      const block = current[index];
      const next = current[index + 1];
      if (!block || !next) continue;
      const targetEnd = Math.round((next.start - 0.4) * 100) / 100;
      if (targetEnd > block.end) {
        setTimes(block.id, block.start, targetEnd);
      }
    }
  };

  const runExport = async () => {
    if (!mediaPath || blocks.length === 0 || running) return;
    let targetDir = outDir.trim();
    if (!targetDir) {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked !== "string") return;
      targetDir = picked;
      setOutDir(picked);
    }

    setRunning(true);
    const unlisten = await listen<string>("clips-progress", (e) => {
      appendLog(`[Clips] ${e.payload}`, "info");
    });

    try {
      const media = getMedia();
      const ranges = buildClipRanges(
        blocks,
        selectedBlockIds,
        padStart,
        padEnd,
        media && Number.isFinite(media.duration) ? media.duration : undefined,
      );
      if (ranges.length === 0) {
        toast.err(t("soundSub.noExportSelection"));
        return;
      }
      const baseName = exportBaseName.trim() || defaultBaseName;
      const res = await exportAudioClips({
        mediaPath,
        outDir: targetDir,
        baseName,
        format,
        mode,
        ranges,
        fadeSec: fadeEdges ? 0.05 : 0,
        normalize: normalizeAudio,
      });
      let srtSaved = false;
      if (autoExportSrt && (mode === "merge" || mode === "both")) {
        const mergedSubs = buildMergedSubtitles(
          blocks,
          selectedBlockIds,
          padStart,
          padEnd,
          media && Number.isFinite(media.duration) ? media.duration : undefined,
        );
        if (mergedSubs.length > 0) {
          const srtPath = deriveMergedSrtPath(res.files, targetDir, baseName);
          await saveTextFile(srtPath, blocksToSrt(mergedSubs));
          appendLog(`Exported synced .srt to ${srtPath}`, "ok");
          srtSaved = true;
        }
      }
      appendLog(`Exported ${res.files.length} audio file(s) to ${targetDir}`, "ok");
      toast.ok(
        srtSaved
          ? t("soundSub.exportOkWithSrt", { count: res.files.length })
          : t("soundSub.exportOk", { count: res.files.length }),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      appendLog(`Audio export failed: ${msg}`, "err");
      toast.err(t("soundSub.exportFailed", { msg }));
    } finally {
      unlisten();
      setRunning(false);
    }
  };

  const exportTextSrt = async () => {
    if (blocks.length === 0) return;
    const target =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id))
        : blocks;
    const path = await saveDialog({
      defaultPath: mediaPath
        ? mediaPath.replace(/\.[^.]+$/, ".srt")
        : "sermon_clips.srt",
      filters: [{ name: "SubRip (.srt)", extensions: ["srt"] }],
    });
    if (!path) return;
    await saveTextFile(path, blocksToSrt(target));
    toast.ok(t("soundSub.savedSrt", { count: target.length }));
  };

  const exportTextTxt = async () => {
    if (blocks.length === 0) return;
    const target =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id))
        : blocks;
    const content = blocksToParagraphs(blocks, selectedBlockIds);
    if (!content) return;
    const path = await saveDialog({
      defaultPath: mediaPath
        ? mediaPath.replace(/\.[^.]+$/, ".txt")
        : "sermon_clips.txt",
      filters: [{ name: "Plain Text (.txt)", extensions: ["txt"] }],
    });
    if (!path) return;
    await saveTextFile(path, content);
    toast.ok(t("soundSub.savedTxt", { count: target.length }));
  };

  const copyTextParagraphs = async () => {
    if (blocks.length === 0) return;
    const targetCount =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id)).length
        : blocks.length;
    const content = blocksToParagraphs(blocks, selectedBlockIds);
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTxt(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTxt(false);
        copyTimerRef.current = null;
      }, 1500);
      toast.ok(t("soundSub.copiedTxt", { count: targetCount }));
    } catch {
      toast.err(t("soundSub.copyFailed"));
    }
  };

  return (
    <div className="sound-sub-tab">
      {/* Unified Sound | Sub workspace */}
      <div
        ref={gridRef}
        className={`sound-sub-grid${rightOpen ? "" : " right-collapsed"}`}
        style={
          rightOpen
            ? ({ "--sermon-right-width": `${rightWidth}px` } as React.CSSProperties)
            : undefined
        }
      >
        {/* Left pane: Single-row [QC + Search + Font + Follow] + Compact Contextual Actions + Table */}
        <div className="sermon-left">
          <div className="sermon-toolbar-row sound-sub-unified-row">

            <div className="qc-filter-group" role="group" aria-label={t("qc.filterLabel")}>
              <span className="qc-filter-label" title={t("qc.filterLabel")}>
                <AlertTriangle size={12} /> QC:
              </span>
              <button
                type="button"
                className={qcFilter === "all" ? "qc-pill active" : "qc-pill"}
                onClick={() => setQcFilter("all")}
              >
                {t("qc.all", { count: blocks.length })}
              </button>
              <button
                type="button"
                className={qcFilter === "issues" ? "qc-pill warn active" : "qc-pill warn"}
                onClick={() => setQcFilter("issues")}
                disabled={qc.totalWithIssues === 0}
              >
                {t("qc.issues", { count: qc.totalWithIssues })}
              </button>
              {qc.tooLong > 0 && (
                <button
                  type="button"
                  className={qcFilter === "too-long" ? "qc-pill warn active" : "qc-pill warn"}
                  onClick={() => setQcFilter("too-long")}
                >
                  {t("qc.tooLong")} ({qc.tooLong})
                </button>
              )}
              {qc.tooLongDuration > 0 && (
                <>
                  <button
                    type="button"
                    className={
                      qcFilter === "too-long-duration"
                        ? "qc-pill warn active"
                        : "qc-pill warn"
                    }
                    onClick={() => setQcFilter("too-long-duration")}
                  >
                    {t("qc.tooLongDuration")} ({qc.tooLongDuration})
                  </button>
                  <button
                    type="button"
                    className="qc-pill warn sermon-split-dur-btn"
                    onClick={handleAutoSplitAllLongDuration}
                    title={t("qc.splitAllLongDurationHint")}
                  >
                    <Scissors size={12} /> {t("qc.splitAllLongDurationBtn", { count: qc.tooLongDuration })}
                  </button>
                </>
              )}
              {qc.tooShort > 0 && (
                <button
                  type="button"
                  className={qcFilter === "too-short" ? "qc-pill warn active" : "qc-pill warn"}
                  onClick={() => setQcFilter("too-short")}
                >
                  {t("qc.tooShort")} ({qc.tooShort})
                </button>
              )}
              {qc.overlap > 0 && (
                <button
                  type="button"
                  className={qcFilter === "overlap" ? "qc-pill warn active" : "qc-pill warn"}
                  onClick={() => setQcFilter("overlap")}
                >
                  {t("qc.overlap")} ({qc.overlap})
                </button>
              )}
              {qc.gapLong > 0 && (
                <button
                  type="button"
                  className={qcFilter === "gap-long" ? "qc-pill warn active" : "qc-pill warn"}
                  onClick={() => setQcFilter("gap-long")}
                >
                  {t("qc.gapLong")} ({qc.gapLong})
                </button>
              )}
            </div>

            <div className="sermon-search-wrap">
              <input
                type="text"
                className="sermon-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("soundSub.searchPlaceholder")}
              />
              {search && (
                <button
                  type="button"
                  className="sermon-search-clear"
                  onClick={() => setSearch("")}
                  title={t("soundSub.clearSearch")}
                  aria-label={t("soundSub.clearSearch")}
                >
                  ×
                </button>
              )}
            </div>

            {(search.trim() || qcFilter !== "all") && (
              <span className="sermon-search-count" aria-live="polite">
                {visibleEntries.length}/{blocks.length}
              </span>
            )}

            <div className="sound-sub-row-tail">
              <button
                type="button"
                className="sound-sub-font-btn"
                onClick={() => setTableFontPx((v) => Math.max(11, v - 1))}
                title={t("soundSub.fontDec")}
              >
                {t("soundSub.fontDecLabel")}
              </button>
              <button
                type="button"
                className="sound-sub-font-btn"
                onClick={() => setTableFontPx((v) => Math.min(24, v + 1))}
                title={t("soundSub.fontInc")}
              >
                {t("soundSub.fontIncLabel")}
              </button>
            </div>
          </div>

          <div className="sermon-toolbar-row sermon-actions-single sermon-actions-compact">
            <div className="sermon-tool-group" aria-label={t("soundSub.selectGroupLabel")}>
              <button type="button" onClick={selectAllBlocks} disabled={blocks.length === 0}>
                {t("soundSub.selectAll")}
              </button>
              {selectedBlockIds.length > 0 && (
                <button type="button" onClick={clearBlockSelection}>
                  {t("soundSub.clearSelection")}
                </button>
              )}
              <button
                type="button"
                onClick={invertBlockSelection}
                disabled={blocks.length === 0}
                title={t("soundSub.invertSelectionHint")}
              >
                {t("soundSub.invertSelection")}
              </button>
              <button
                type="button"
                onClick={addSegmentAfterActive}
                title={t("soundSub.addRowHint")}
              >
                <Plus size={12} /> {t("soundSub.addRow")}
              </button>
              <button
                type="button"
                onClick={applyGlossaryToSubtitles}
                disabled={blocks.length === 0}
                title={t("soundSub.applyGlossaryHint")}
              >
                <BookOpen size={12} /> {t("soundSub.applyGlossary")}
              </button>
            </div>

            {(selectedBlockIds.length >= 3 || activeBlock) && (
              <>
                <span className="toolbar-sep" aria-hidden="true" />
                <div className="sermon-tool-group sermon-contextual-group" aria-label={t("soundSub.manageSelectedLabel")}>
                  {selectedBlockIds.length >= 3 && (
                    <button
                      type="button"
                      className="sermon-ctx-accent"
                      onClick={mergeSelectedRows}
                    >
                      {t("soundSub.mergeSelected", { count: selectedBlockIds.length })}
                    </button>
                  )}
                  {activeBlock && (
                    <>
                      <span className="muted">{t("soundSub.startLabel")}</span>
                      <button type="button" onClick={() => nudgeStart(-0.1)} title={t("soundSub.startDecHint")}>
                        -0.1
                      </button>
                      <button type="button" onClick={() => nudgeStart(0.1)} title={t("soundSub.startIncHint")}>
                        +0.1
                      </button>
                      <span className="muted">{t("soundSub.endLabel")}</span>
                      <button type="button" onClick={() => nudgeEnd(-0.1)} title={t("soundSub.endDecHint")}>
                        -0.1
                      </button>
                      <button type="button" onClick={() => nudgeEnd(0.1)} title={t("soundSub.endIncHint")}>
                        +0.1
                      </button>
                      {canExtendTargets && (
                        <button
                          type="button"
                          onClick={extendToNextSegment}
                          title={t("soundSub.flushNextHint")}
                        >
                          {t("soundSub.flushNext")}{selectedBlockIds.length > 1 ? ` (${selectedBlockIds.length})` : ""}
                        </button>
                      )}
                      <button
                        type="button"
                        className="sermon-danger-btn"
                        onClick={deleteActiveSegment}
                        title={t("soundSub.deleteSelectedHint")}
                      >
                        <Trash2 size={12} /> {t("soundSub.deleteSelected")}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}

            <span className="spacer" />
            <span className="muted sermon-selection-summary">
              {t("soundSub.selectedCount", { selected: selectedBlockIds.length, total: blocks.length })}
              {selectedBlockIds.length > 0
                ? t("soundSub.durationUnit", { dur: formatClipDurationSummary(selectedTotalSec) })
                : blocks.length > 0
                  ? t("soundSub.durationUnit", { dur: formatClipDurationSummary(exportTotalSec) })
                  : ""}
            </span>
          </div>

          {blocks.length === 0 ? (
            <div className="sermon-table-wrap">
              <p className="muted" style={{ padding: 24, textAlign: "center" }}>
                {t("blocks.empty")}
              </p>
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="sermon-table-wrap">
              <p className="muted" style={{ padding: 24, textAlign: "center" }}>
                {t("qc.noMatch")}
              </p>
            </div>
          ) : (
            <div
              className="sermon-table-wrap"
              style={{ fontSize: tableFontPx }}
              tabIndex={0}
              ref={tableWrapRef}
              onKeyDown={handleTableKeyDown}
              title={t("soundSub.tableSelectHint")}
            >
              <table className="sermon-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>✓</th>
                    <th style={{ width: 46 }}>#</th>
                    <th style={{ width: 92 }}>{t("soundSub.colStart")}</th>
                    <th style={{ width: 92 }}>{t("soundSub.colEnd")}</th>
                    <th style={{ width: 64 }}>{t("soundSub.colLen")}</th>
                    <th style={{ width: 64 }}>{t("soundSub.colGap")}</th>
                    <th>{t("soundSub.colText")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map(({ block: b, index: globalIdx, issues }, visIdx) => {
                    const checked = selectedSet.has(b.id);
                    const isActive = activeBlock?.id === b.id;
                    const isPlayhead = playheadActiveId === b.id;
                    const gapSecs = computeBlockGap(blocks, globalIdx);
                    const isLargeGap = gapSecs !== null && gapSecs > DEFAULT_QC_MAX_GAP_SEC;
                    const isTooLongDuration = issues.includes("too-long-duration");
                    const nextEntry = visibleEntries[visIdx + 1];
                    const canMergeSeam = Boolean(nextEntry && nextEntry.index === globalIdx + 1);
                    return (
                      <Fragment key={b.id}>
                      <tr
                        data-block-id={b.id}
                        className={`${checked ? "is-checked" : ""} ${isActive || isPlayhead ? "is-active" : ""} ${highlightedIds.includes(b.id) ? "is-highlighted" : ""}`}
                        onClick={(e) => handleRowClick(e, b.id, globalIdx)}
                        onDoubleClick={() => {
                          setActiveId(b.id);
                          const media = getMedia();
                          if (media) {
                            playRanges([
                              {
                                index: globalIdx + 1,
                                startSec: Math.max(0, b.start - padStart),
                                endSec: b.end + padEnd,
                                text: b.text,
                              },
                            ]);
                          }
                        }}
                      >
                        <td
                          onClick={(e) => {
                            e.stopPropagation();
                            if (e.shiftKey || e.ctrlKey || e.metaKey) {
                              handleRowClick(e, b.id, globalIdx);
                              return;
                            }
                            toggleBlockSelected(b.id);
                            setActiveId(b.id);
                            setHighlightedIds([b.id]);
                            tableWrapRef.current?.focus();
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            aria-label={t("soundSub.rowSelectLabel", { index: globalIdx + 1 })}
                          />
                        </td>
                        <td className="muted">{globalIdx + 1}</td>
                        <td
                          className="mono"
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <TimeField
                            value={b.start}
                            title={t("blocks.start")}
                            onCommit={(sec) => setTimes(b.id, sec, b.end)}
                          />
                        </td>
                        <td
                          className="mono"
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <TimeField
                            value={b.end}
                            title={t("blocks.end")}
                            onCommit={(sec) => setTimes(b.id, b.start, sec)}
                          />
                        </td>
                        <td
                          className={isTooLongDuration ? "mono" : "muted"}
                          style={
                            isTooLongDuration
                              ? { color: "var(--accent)", fontWeight: 700 }
                              : undefined
                          }
                        >
                          {formatDur(b.end - b.start)}
                        </td>
                        <td
                          className={isLargeGap ? "mono" : "muted mono"}
                          style={isLargeGap ? { color: "var(--accent)", fontWeight: 700 } : undefined}
                        >
                          {formatBlockGap(gapSecs)}
                        </td>
                        <td
                          className="sermon-text-cell"
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            className="sermon-inline-text"
                            value={b.text}
                            onFocus={() => setActiveId(b.id)}
                            onChange={(e) => editText(b.id, e.target.value)}
                            aria-label={t("soundSub.rowTextLabel", { index: globalIdx + 1 })}
                          />
                        </td>
                      </tr>
                      {canMergeSeam && (
                        <tr className="sermon-merge-seam-row">
                          <td colSpan={7} className="sermon-merge-seam-cell">
                            <button
                              type="button"
                              className="sermon-merge-seam-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                mergeNext(b.id);
                                setActiveId(b.id);
                              }}
                              title={t("soundSub.mergeBetweenHint", {
                                from: globalIdx + 1,
                                to: globalIdx + 2,
                              })}
                              aria-label={t("soundSub.mergeBetweenHint", {
                                from: globalIdx + 1,
                                to: globalIdx + 2,
                              })}
                            >
                              <Merge size={11} />
                            </button>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div
          className={`sermon-resizer${rightOpen ? "" : " is-collapsed"}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("soundSub.resizerLabel")}
          title={rightOpen ? t("soundSub.resizerHint") : t("soundSub.showSidebar")}
          onPointerDown={startResizeRight}
        >
          <span className="sermon-resizer-grip" aria-hidden="true" />
        </div>

        {/* Right pane: Unified Sidebar — 3 Compact Docked Panels */}
        <div className="sermon-right" style={rightOpen ? undefined : { display: "none" }}>
          <AlignPanel />

          <section className="dock-panel">
            <div className="dock-panel-head">
              <div className="dock-panel-title-wrap">
                <Headphones size={14} className="dock-panel-icon" />
                <span className="dock-panel-title">{t("soundSub.mediaPanelTitle")}</span>
              </div>
              <div className="dock-panel-actions">
                {previewing && previewIdx >= 0 ? (
                  <span className="dock-badge is-active">
                    {t("soundSub.previewProgress", {
                      current: previewIdx + 1,
                      total: previewRangesRef.current.length,
                    })}
                  </span>
                ) : mediaFileName ? (
                  <span className="dock-badge is-ready dock-badge-truncate" title={mediaFileName}>
                    <span className="status-dot ready" />
                    <span>{mediaFileName}</span>
                  </span>
                ) : (
                  <span className="dock-badge">{t("soundSub.noMediaBadge")}</span>
                )}
              </div>
            </div>

            <div className="dock-panel-body">
              <div className="sound-sub-sidebar-player">
                <PlayerPane
                  followPlayhead={followPlayhead}
                  onToggleFollowPlayhead={() => setFollowPlayhead((v) => !v)}
                />
              </div>
              <div className="dock-cta-grid-2">
                <button
                  type="button"
                  className="primary dock-cta-btn"
                  onClick={startPreviewChecked}
                  disabled={!mediaPath || blocks.length === 0}
                >
                  <Play size={13} /> <span>{t("soundSub.listenChecked")}</span>
                </button>
                <button
                  type="button"
                  className="dock-secondary-btn"
                  onClick={startPreviewSelectedRow}
                  disabled={!mediaPath || !activeBlock}
                >
                  <Play size={13} /> <span>{t("soundSub.listenHighlighted")}</span>
                </button>
              </div>
              {previewing && (
                <div className="sermon-transport-bar" aria-label={t("soundSub.transportLabel")}>
                  <div className="sermon-transport-btns">
                    <button
                      type="button"
                      onClick={() => jumpPreviewStep(-1)}
                      title={t("soundSub.prevCue")}
                      aria-label={t("soundSub.prevCue")}
                    >
                      <SkipBack size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={togglePauseResume}
                      title={paused ? t("soundSub.resumeHint") : t("soundSub.pauseHint")}
                    >
                      {paused ? <Play size={13} /> : <Pause size={13} />}{" "}
                      {paused ? t("soundSub.resume") : t("soundSub.pause")}
                    </button>
                    <button type="button" onClick={stopPreview} title={t("soundSub.stopHint")}>
                      <Square size={13} /> {t("soundSub.stop")}
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpPreviewStep(1)}
                      title={t("soundSub.nextCue")}
                      aria-label={t("soundSub.nextCue")}
                    >
                      <SkipForward size={13} />
                    </button>
                  </div>
                  {previewIdx >= 0 && (
                    <span className="sermon-transport-status">
                      {t("soundSub.previewProgress", { current: previewIdx + 1, total: previewRangesRef.current.length })}
                    </span>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="dock-panel">
            <div className="dock-panel-head">
              <div className="dock-panel-title-wrap">
                <Download size={14} className="dock-panel-icon" />
                <span className="dock-panel-title">{t("soundSub.exportPanelTitle")}</span>
              </div>
              <div className="dock-panel-actions">
                <span className={`dock-badge${exportCount > 0 ? " is-ready" : ""}`}>
                  {t("soundSub.exportBadgeCount", { count: exportCount })}
                  {exportTotalSec > 0 ? ` · ${formatClipDurationSummary(exportTotalSec)}m` : ""}
                </span>
              </div>
            </div>

            <div className="dock-panel-body">
              <div className="dock-export-pair">
                <div className="dock-seg-group" role="radiogroup" aria-label={t("soundSub.formatLabel")}>
                  {(["mp3", "m4a", "wav"] as ClipFormat[]).map((fmt) => (
                    <label key={fmt} className={`dock-seg-pill ${format === fmt ? "checked" : ""}`}>
                      <input
                        type="radio"
                        name="clip-fmt"
                        checked={format === fmt}
                        onChange={() => setFormat(fmt)}
                      />
                      .{fmt}
                    </label>
                  ))}
                </div>

                <div className="dock-seg-group" role="radiogroup" aria-label={t("soundSub.exportModeLabel")}>
                  <label
                    className={`dock-seg-pill ${mode === "merge" ? "checked" : ""}`}
                    title={t("soundSub.modeMerged")}
                  >
                    <input
                      type="radio"
                      name="clip-mode"
                      checked={mode === "merge"}
                      onChange={() => setMode("merge")}
                    />
                    {t("soundSub.modeMergedShort")}
                  </label>
                  <label
                    className={`dock-seg-pill ${mode === "split" ? "checked" : ""}`}
                    title={t("soundSub.modeSplit")}
                  >
                    <input
                      type="radio"
                      name="clip-mode"
                      checked={mode === "split"}
                      onChange={() => setMode("split")}
                    />
                    {t("soundSub.modeSplitShort")}
                  </label>
                  <label
                    className={`dock-seg-pill ${mode === "both" ? "checked" : ""}`}
                    title={t("soundSub.modeBoth")}
                  >
                    <input
                      type="radio"
                      name="clip-mode"
                      checked={mode === "both"}
                      onChange={() => setMode("both")}
                    />
                    {t("soundSub.modeBothShort")}
                  </label>
                </div>
              </div>

              {(mode === "merge" || mode === "both") && (
                <label className="dock-check">
                  <input
                    type="checkbox"
                    checked={autoExportSrt}
                    onChange={(e) => setAutoExportSrt(e.target.checked)}
                  />
                  <span>{t("soundSub.alsoExportSrt")}</span>
                </label>
              )}

              <div className="dock-field-row">
                <label className="dock-field-label" htmlFor="sermon-export-name">
                  {t("soundSub.outputNameLabel")}
                </label>
                <input
                  id="sermon-export-name"
                  type="text"
                  className="dock-text-input"
                  value={exportBaseName}
                  onChange={(e) => setExportBaseName(e.target.value)}
                  placeholder={defaultBaseName}
                />
              </div>

              <div className="dock-folder-row">
                <button
                  type="button"
                  className="dock-secondary-btn dock-folder-btn"
                  onClick={pickOutFolder}
                  title={t("soundSub.pickFolder")}
                >
                  <FolderOpen size={13} /> <span>{t("soundSub.folderBtnShort")}</span>
                </button>
                <span className="muted sermon-path dock-path-text" title={outDir || t("soundSub.noFolder")}>
                  {outDir || t("soundSub.noFolder")}
                </span>
              </div>

              <div className="sermon-export-row">
                <button
                  type="button"
                  className="primary dock-cta-btn sermon-export-btn"
                  disabled={!mediaPath || blocks.length === 0 || running}
                  onClick={runExport}
                >
                  {running ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                  <span>{t("soundSub.exportAudioBtn", { count: exportCount })}</span>
                </button>

                <button
                  type="button"
                  className="dock-secondary-btn sermon-export-srt-btn"
                  onClick={exportTextSrt}
                  disabled={blocks.length === 0}
                  title={t("soundSub.exportSrtHint")}
                >
                  <FileText size={13} />
                  <span>Export .srt</span>
                </button>

                <button
                  type="button"
                  className="dock-secondary-btn sermon-export-txt-btn"
                  onClick={exportTextTxt}
                  disabled={blocks.length === 0}
                  title={t("soundSub.exportTxtHint")}
                >
                  <FileText size={13} />
                  <span>{t("soundSub.exportTxtBtn")}</span>
                </button>

                <button
                  type="button"
                  className="dock-secondary-btn icon-only sermon-export-copy-btn"
                  onClick={copyTextParagraphs}
                  disabled={blocks.length === 0}
                  title={t("soundSub.copyTxtHint")}
                  aria-label={t("soundSub.copyTxtHint")}
                >
                  {copiedTxt ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
