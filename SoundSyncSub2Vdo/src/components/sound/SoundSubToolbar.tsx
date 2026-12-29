import { AlertTriangle, BookOpen, Plus, Scissors, Trash2 } from "lucide-react";
import { useT } from "../../state/useT";
import type { QcIssueKind, QcSummary } from "../../lib/blocks/qc";
import { formatClipDurationSummary } from "../../lib/audio/clips";
import type { SubtitleBlock } from "../../lib/blocks/types";

export type QcFilterMode = "all" | "issues" | QcIssueKind;

interface SoundSubToolbarProps {
  blocksCount: number;
  visibleCount: number;
  selectedCount: number;
  selectedTotalSec: number;
  exportTotalSec: number;
  activeBlock: SubtitleBlock | null;
  canExtendTargets: boolean;
  qc: QcSummary;
  qcFilter: QcFilterMode;
  onQcFilterChange: (mode: QcFilterMode) => void;
  onAutoSplitAllLongDuration: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  onFontDec: () => void;
  onFontInc: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onInvertSelection: () => void;
  onAddRow: () => void;
  glossaryRulesCount: number;
  onApplyGlossary: () => void;
  onMergeSelected: () => void;
  onNudgeStart: (delta: number) => void;
  onNudgeEnd: (delta: number) => void;
  onExtendToNext: () => void;
  onDeleteActive: () => void;
}

export function SoundSubToolbar({
  blocksCount,
  visibleCount,
  selectedCount,
  selectedTotalSec,
  exportTotalSec,
  activeBlock,
  canExtendTargets,
  qc,
  qcFilter,
  onQcFilterChange,
  onAutoSplitAllLongDuration,
  search,
  onSearchChange,
  onFontDec,
  onFontInc,
  onSelectAll,
  onClearSelection,
  onInvertSelection,
  onAddRow,
  glossaryRulesCount,
  onApplyGlossary,
  onMergeSelected,
  onNudgeStart,
  onNudgeEnd,
  onExtendToNext,
  onDeleteActive,
}: SoundSubToolbarProps) {
  const t = useT();

  return (
    <>
      <div className="sermon-toolbar-row sound-sub-unified-row">
        <div className="qc-filter-group" role="group" aria-label={t("qc.filterLabel")}>
          <span className="qc-filter-label" title={t("qc.filterLabel")}>
            <AlertTriangle size={12} /> QC:
          </span>
          <button
            type="button"
            className={qcFilter === "all" ? "qc-pill active" : "qc-pill"}
            onClick={() => onQcFilterChange("all")}
          >
            {t("qc.all", { count: blocksCount })}
          </button>
          <button
            type="button"
            className={qcFilter === "issues" ? "qc-pill warn active" : "qc-pill warn"}
            onClick={() => onQcFilterChange("issues")}
            disabled={qc.totalWithIssues === 0}
          >
            {t("qc.issues", { count: qc.totalWithIssues })}
          </button>
          {qc.tooLong > 0 && (
            <button
              type="button"
              className={qcFilter === "too-long" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => onQcFilterChange("too-long")}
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
                onClick={() => onQcFilterChange("too-long-duration")}
              >
                {t("qc.tooLongDuration")} ({qc.tooLongDuration})
              </button>
              <button
                type="button"
                className="qc-pill warn sermon-split-dur-btn"
                onClick={onAutoSplitAllLongDuration}
                title={t("qc.splitAllLongDurationHint")}
              >
                <Scissors size={12} />{" "}
                {t("qc.splitAllLongDurationBtn", { count: qc.tooLongDuration })}
              </button>
            </>
          )}
          {qc.tooShort > 0 && (
            <button
              type="button"
              className={qcFilter === "too-short" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => onQcFilterChange("too-short")}
            >
              {t("qc.tooShort")} ({qc.tooShort})
            </button>
          )}
          {qc.overlap > 0 && (
            <button
              type="button"
              className={qcFilter === "overlap" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => onQcFilterChange("overlap")}
            >
              {t("qc.overlap")} ({qc.overlap})
            </button>
          )}
          {qc.gapLong > 0 && (
            <button
              type="button"
              className={qcFilter === "gap-long" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => onQcFilterChange("gap-long")}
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
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("soundSub.searchPlaceholder")}
          />
          {search && (
            <button
              type="button"
              className="sermon-search-clear"
              onClick={() => onSearchChange("")}
              title={t("soundSub.clearSearch")}
              aria-label={t("soundSub.clearSearch")}
            >
              ×
            </button>
          )}
        </div>

        {(search.trim() || qcFilter !== "all") && (
          <span className="sermon-search-count" aria-live="polite">
            {visibleCount}/{blocksCount}
          </span>
        )}

        <div className="sound-sub-row-tail">
          <button
            type="button"
            className="sound-sub-font-btn"
            onClick={onFontDec}
            title={t("soundSub.fontDec")}
          >
            {t("soundSub.fontDecLabel")}
          </button>
          <button
            type="button"
            className="sound-sub-font-btn"
            onClick={onFontInc}
            title={t("soundSub.fontInc")}
          >
            {t("soundSub.fontIncLabel")}
          </button>
        </div>
      </div>

      <div className="sermon-toolbar-row sermon-actions-single sermon-actions-compact">
        <div className="sermon-tool-group" aria-label={t("soundSub.selectGroupLabel")}>
          <button type="button" onClick={onSelectAll} disabled={blocksCount === 0}>
            {t("soundSub.selectAll")}
          </button>
          {selectedCount > 0 && (
            <button type="button" onClick={onClearSelection}>
              {t("soundSub.clearSelection")}
            </button>
          )}
          <button
            type="button"
            onClick={onInvertSelection}
            disabled={blocksCount === 0}
            title={t("soundSub.invertSelectionHint")}
          >
            {t("soundSub.invertSelection")}
          </button>
          <button
            type="button"
            onClick={onAddRow}
            title={t("soundSub.addRowHint")}
          >
            <Plus size={12} /> {t("soundSub.addRow")}
          </button>
          <button
            type="button"
            onClick={onApplyGlossary}
            title={t("soundSub.applyGlossaryHint")}
          >
            <BookOpen size={12} /> {t("soundSub.applyGlossary")} (
            {glossaryRulesCount})
          </button>
        </div>

        {(selectedCount >= 3 || activeBlock) && (
          <>
            <span className="toolbar-sep" aria-hidden="true" />
            <div
              className="sermon-tool-group sermon-contextual-group"
              aria-label={t("soundSub.manageSelectedLabel")}
            >
              {selectedCount >= 3 && (
                <button
                  type="button"
                  className="sermon-ctx-accent"
                  onClick={onMergeSelected}
                >
                  {t("soundSub.mergeSelected", { count: selectedCount })}
                </button>
              )}
              {activeBlock && (
                <>
                  <span className="muted">{t("soundSub.startLabel")}</span>
                  <button
                    type="button"
                    onClick={() => onNudgeStart(-0.1)}
                    title={t("soundSub.startDecHint")}
                  >
                    -0.1
                  </button>
                  <button
                    type="button"
                    onClick={() => onNudgeStart(0.1)}
                    title={t("soundSub.startIncHint")}
                  >
                    +0.1
                  </button>
                  <span className="muted">{t("soundSub.endLabel")}</span>
                  <button
                    type="button"
                    onClick={() => onNudgeEnd(-0.1)}
                    title={t("soundSub.endDecHint")}
                  >
                    -0.1
                  </button>
                  <button
                    type="button"
                    onClick={() => onNudgeEnd(0.1)}
                    title={t("soundSub.endIncHint")}
                  >
                    +0.1
                  </button>
                  {canExtendTargets && (
                    <button
                      type="button"
                      onClick={onExtendToNext}
                      title={t("soundSub.flushNextHint")}
                    >
                      {t("soundSub.flushNext")}
                      {selectedCount > 1 ? ` (${selectedCount})` : ""}
                    </button>
                  )}
                  <button
                    type="button"
                    className="sermon-danger-btn"
                    onClick={onDeleteActive}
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
          {t("soundSub.selectedCount", { selected: selectedCount, total: blocksCount })}
          {selectedCount > 0
            ? t("soundSub.durationUnit", {
                dur: formatClipDurationSummary(selectedTotalSec),
              })
            : blocksCount > 0
              ? t("soundSub.durationUnit", {
                  dur: formatClipDurationSummary(exportTotalSec),
                })
              : ""}
        </span>
      </div>
    </>
  );
}
