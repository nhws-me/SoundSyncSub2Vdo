import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { findActiveBlock } from "../lib/blocks/active";
import {
  analyzeBlocksQc,
  autoSplitLongDurationBlocks,
  DEFAULT_QC_MAX_DURATION_SEC,
  DEFAULT_SPLIT_GAP_SEC,
} from "../lib/blocks/qc";
import { applyGlossaryToBlocks, parseGlossary } from "../lib/align/glossary";
import { calculateTotalClipDuration } from "../lib/audio/clips";
import { AlignPanel } from "./AlignPanel";
import { useClipPreview } from "./sound/useClipPreview";
import { useSoundSidebarResize } from "./sound/useSoundSidebarResize";
import { SoundSubToolbar, type QcFilterMode } from "./sound/SoundSubToolbar";
import { SoundSubTable } from "./sound/SoundSubTable";
import { SoundSubMediaPanel } from "./sound/SoundSubMediaPanel";
import { SoundSubExportPanel } from "./sound/SoundSubExportPanel";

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
  const t = useT();

  const [qcFilter, setQcFilter] = useState<QcFilterMode>("all");
  const [followPlayhead, setFollowPlayhead] = useState(true);
  const [search, setSearch] = useState("");
  const [tableFontPx, setTableFontPx] = useState(14);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const padStart = 0.1;
  const padEnd = 0.2;

  const { rightOpen, rightWidth, startResizeRight } = useSoundSidebarResize();
  const gridRef = useRef<HTMLDivElement | null>(null);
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
        if (
          qcFilter !== "all" &&
          qcFilter !== "issues" &&
          !issues.includes(qcFilter)
        ) {
          return false;
        }
        if (q && !block.text.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [blocks, qc.issuesById, qcFilter, search]);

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

  const preview = useClipPreview({
    blocks,
    selectedBlockIds,
    activeBlock,
    padStart,
    padEnd,
  });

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
      setHighlightedIds(blocks.slice(lo, hi + 1).map((b) => b.id));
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
      const curPos = visibleEntries.findIndex(
        (x) => x.block.id === activeBlock?.id,
      );
      const nextPos =
        e.key === "ArrowDown"
          ? Math.min(visibleEntries.length - 1, curPos + 1)
          : Math.max(0, curPos - 1);
      const nextBlock = visibleEntries[nextPos]?.block;
      if (nextBlock) {
        setActiveId(nextBlock.id);
        const gIdx = blocks.findIndex((b) => b.id === nextBlock.id);
        if (!e.shiftKey) {
          setHighlightedIds([nextBlock.id]);
          anchorIdxRef.current = gIdx;
        } else if (anchorIdxRef.current !== null && gIdx >= 0) {
          const lo = Math.min(anchorIdxRef.current, gIdx);
          const hi = Math.max(anchorIdxRef.current, gIdx);
          setHighlightedIds(blocks.slice(lo, hi + 1).map((b) => b.id));
        }
      }
    }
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

  const openVocabModal = () => {
    window.dispatchEvent(new CustomEvent("open-align-vocab"));
  };

  const applyGlossaryToSubtitles = () => {
    if (glossaryRules.length === 0) {
      openVocabModal();
      toast.info(t("soundSub.applyGlossaryNoRules"));
      return;
    }
    if (blocks.length === 0) {
      openVocabModal();
      return;
    }
    const { blocks: nextBlocks, replacedCount } = applyGlossaryToBlocks(
      blocks,
      glossaryRules,
    );
    if (replacedCount === 0) {
      toast.info(t("soundSub.applyGlossaryNoMatch"), {
        label: t("soundSub.openVocabBtn"),
        onClick: openVocabModal,
      });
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
      setActiveId(
        blocks[nextIdx === activeIdx ? activeIdx + 1 : nextIdx]?.id ?? null,
      );
    }
  };

  const nudgeStart = (delta: number) => {
    if (!activeBlock) return;
    const nextStart = Math.max(
      0,
      Math.round((activeBlock.start + delta) * 100) / 100,
    );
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

  return (
    <div className="sound-sub-tab">
      <div
        ref={gridRef}
        className={`sound-sub-grid${rightOpen ? "" : " right-collapsed"}`}
        style={
          rightOpen
            ? ({ "--sermon-right-width": `${rightWidth}px` } as React.CSSProperties)
            : undefined
        }
      >
        <div className="sermon-left">
          <SoundSubToolbar
            blocksCount={blocks.length}
            visibleCount={visibleEntries.length}
            selectedCount={selectedBlockIds.length}
            selectedTotalSec={selectedTotalSec}
            exportTotalSec={exportTotalSec}
            activeBlock={activeBlock}
            canExtendTargets={canExtendTargets}
            qc={qc}
            qcFilter={qcFilter}
            onQcFilterChange={setQcFilter}
            onAutoSplitAllLongDuration={handleAutoSplitAllLongDuration}
            search={search}
            onSearchChange={setSearch}
            onFontDec={() => setTableFontPx((v) => Math.max(11, v - 1))}
            onFontInc={() => setTableFontPx((v) => Math.min(24, v + 1))}
            onSelectAll={selectAllBlocks}
            onClearSelection={clearBlockSelection}
            onInvertSelection={invertBlockSelection}
            onAddRow={addSegmentAfterActive}
            glossaryRulesCount={glossaryRules.length}
            onApplyGlossary={applyGlossaryToSubtitles}
            onMergeSelected={mergeSelectedRows}
            onNudgeStart={nudgeStart}
            onNudgeEnd={nudgeEnd}
            onExtendToNext={extendToNextSegment}
            onDeleteActive={deleteActiveSegment}
          />

          <SoundSubTable
            blocks={blocks}
            visibleEntries={visibleEntries}
            selectedSet={selectedSet}
            activeBlockId={activeBlock?.id ?? null}
            playheadActiveId={playheadActiveId}
            highlightedIds={highlightedIds}
            tableFontPx={tableFontPx}
            tableWrapRef={tableWrapRef}
            padStart={padStart}
            padEnd={padEnd}
            onTableKeyDown={handleTableKeyDown}
            onRowClick={handleRowClick}
            onSetActiveId={setActiveId}
            onSetHighlightedIds={setHighlightedIds}
            onToggleBlockSelected={toggleBlockSelected}
            onSetTimes={setTimes}
            onEditText={editText}
            onMergeNext={mergeNext}
            onPlayRanges={preview.playRanges}
          />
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

        <div
          className="sermon-right"
          style={rightOpen ? undefined : { display: "none" }}
        >
          <AlignPanel />

          <SoundSubMediaPanel
            mediaPath={mediaPath}
            mediaFileName={mediaFileName}
            hasBlocks={blocks.length > 0}
            hasActiveBlock={Boolean(activeBlock)}
            followPlayhead={followPlayhead}
            onToggleFollowPlayhead={() => setFollowPlayhead((v) => !v)}
            previewing={preview.previewing}
            paused={preview.paused}
            previewIdx={preview.previewIdx}
            previewTotal={preview.previewTotal}
            onStartPreviewChecked={preview.startPreviewChecked}
            onStartPreviewSelectedRow={preview.startPreviewSelectedRow}
            onJumpPreviewStep={preview.jumpPreviewStep}
            onTogglePauseResume={preview.togglePauseResume}
            onStopPreview={preview.stopPreview}
          />

          <SoundSubExportPanel
            mediaPath={mediaPath}
            blocks={blocks}
            selectedBlockIds={selectedBlockIds}
            selectedSet={selectedSet}
            exportCount={exportCount}
            exportTotalSec={exportTotalSec}
            padStart={padStart}
            padEnd={padEnd}
          />
        </div>
      </div>
    </div>
  );
}
