import { Fragment, type RefObject } from "react";
import { Merge } from "lucide-react";
import { useT } from "../../state/useT";
import { getMedia } from "../../lib/player";
import { computeBlockGap, formatBlockGap } from "../../lib/blocks/timing";
import { DEFAULT_QC_MAX_GAP_SEC, type QcIssueKind } from "../../lib/blocks/qc";
import type { SubtitleBlock } from "../../lib/blocks/types";
import type { ClipRange } from "../../lib/audio/clips";
import { TimeField } from "../TimeField";
import {
  useResizableColumns,
  type ResizableColumnDef,
} from "../useResizableColumns";

const SOUND_TABLE_COLUMNS: readonly ResizableColumnDef[] = [
  { key: "check", defaultWidth: 34, minWidth: 30, maxWidth: 100 },
  { key: "index", defaultWidth: 46, minWidth: 36, maxWidth: 120 },
  { key: "start", defaultWidth: 92, minWidth: 74, maxWidth: 180 },
  { key: "end", defaultWidth: 92, minWidth: 74, maxWidth: 180 },
  { key: "len", defaultWidth: 64, minWidth: 48, maxWidth: 160 },
  { key: "gap", defaultWidth: 64, minWidth: 48, maxWidth: 160 },
  { key: "text", minWidth: 160, maxWidth: 1400 },
];

const SOUND_TABLE_STORAGE_KEY = "soundsyncsub2vdo.tableCols.soundSub";

export interface VisibleBlockEntry {
  block: SubtitleBlock;
  index: number;
  issues: QcIssueKind[];
}

function formatDur(sec: number): string {
  const s = Math.max(0, sec);
  return `${s.toFixed(1)}s`;
}

interface SoundSubTableProps {
  blocks: SubtitleBlock[];
  visibleEntries: VisibleBlockEntry[];
  selectedSet: Set<string>;
  activeBlockId: string | null;
  playheadActiveId: string | undefined;
  highlightedIds: string[];
  tableFontPx: number;
  tableWrapRef: RefObject<HTMLDivElement | null>;
  padStart: number;
  padEnd: number;
  onTableKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onRowClick: (e: React.MouseEvent, blockId: string, globalIdx: number) => void;
  onSetActiveId: (id: string) => void;
  onSetHighlightedIds: (ids: string[]) => void;
  onToggleBlockSelected: (id: string) => void;
  onSetTimes: (id: string, start: number, end: number) => void;
  onEditText: (id: string, text: string) => void;
  onMergeNext: (id: string) => void;
  onPlayRanges: (ranges: ClipRange[]) => void;
}

export function SoundSubTable({
  blocks,
  visibleEntries,
  selectedSet,
  activeBlockId,
  playheadActiveId,
  highlightedIds,
  tableFontPx,
  tableWrapRef,
  padStart,
  padEnd,
  onTableKeyDown,
  onRowClick,
  onSetActiveId,
  onSetHighlightedIds,
  onToggleBlockSelected,
  onSetTimes,
  onEditText,
  onMergeNext,
  onPlayRanges,
}: SoundSubTableProps) {
  const t = useT();
  const { getColStyle, getResizerProps } = useResizableColumns(
    SOUND_TABLE_STORAGE_KEY,
    SOUND_TABLE_COLUMNS,
  );
  const resizeHint = t("table.resizeColHint");

  if (blocks.length === 0) {
    return (
      <div className="sermon-table-wrap">
        <p className="muted" style={{ padding: 24, textAlign: "center" }}>
          {t("blocks.empty")}
        </p>
      </div>
    );
  }

  if (visibleEntries.length === 0) {
    return (
      <div className="sermon-table-wrap">
        <p className="muted" style={{ padding: 24, textAlign: "center" }}>
          {t("qc.noMatch")}
        </p>
      </div>
    );
  }

  return (
    <div
      className="sermon-table-wrap"
      style={{ fontSize: tableFontPx }}
      tabIndex={0}
      ref={tableWrapRef}
      onKeyDown={onTableKeyDown}
      title={t("soundSub.tableSelectHint")}
    >
      <table className="sermon-table">
        <thead>
          <tr>
            <th className="col-resizable-th" style={getColStyle("check")}>
              ✓
              <span {...getResizerProps("check", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("index")}>
              #
              <span {...getResizerProps("index", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("start")}>
              {t("soundSub.colStart")}
              <span {...getResizerProps("start", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("end")}>
              {t("soundSub.colEnd")}
              <span {...getResizerProps("end", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("len")}>
              {t("soundSub.colLen")}
              <span {...getResizerProps("len", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("gap")}>
              {t("soundSub.colGap")}
              <span {...getResizerProps("gap", resizeHint)} />
            </th>
            <th className="col-resizable-th" style={getColStyle("text")}>
              {t("soundSub.colText")}
              <span {...getResizerProps("text", resizeHint)} />
            </th>
          </tr>
        </thead>
        <tbody>
          {visibleEntries.map(({ block: b, index: globalIdx, issues }, visIdx) => {
            const checked = selectedSet.has(b.id);
            const isActive = activeBlockId === b.id;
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
                  onClick={(e) => onRowClick(e, b.id, globalIdx)}
                  onDoubleClick={() => {
                    onSetActiveId(b.id);
                    const media = getMedia();
                    if (media) {
                      onPlayRanges([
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
                        onRowClick(e, b.id, globalIdx);
                        return;
                      }
                      onToggleBlockSelected(b.id);
                      onSetActiveId(b.id);
                      onSetHighlightedIds([b.id]);
                      tableWrapRef.current?.focus();
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      aria-label={t("soundSub.rowSelectLabel", {
                        index: globalIdx + 1,
                      })}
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
                      onCommit={(sec) => onSetTimes(b.id, sec, b.end)}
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
                      onCommit={(sec) => onSetTimes(b.id, b.start, sec)}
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
                    style={
                      isLargeGap
                        ? { color: "var(--accent)", fontWeight: 700 }
                        : undefined
                    }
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
                      onFocus={() => onSetActiveId(b.id)}
                      onChange={(e) => onEditText(b.id, e.target.value)}
                      aria-label={t("soundSub.rowTextLabel", {
                        index: globalIdx + 1,
                      })}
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
                          onMergeNext(b.id);
                          onSetActiveId(b.id);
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
  );
}
