import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, LocateFixed, Scissors } from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { findActiveBlock } from "../lib/blocks/active";
import {
  analyzeBlocksQc,
  autoSplitLongBlocks,
  type QcIssueKind,
} from "../lib/blocks/qc";
import { BlockItem } from "./BlockItem";

type QcFilterMode = "all" | "issues" | QcIssueKind;

export function BlockList() {
  const blocks = useAppStore((s) => s.blocks);
  const currentTime = useAppStore((s) => s.currentTime);
  const applyBulkEdit = useAppStore((s) => s.applyBulkEdit);
  const activeId = findActiveBlock(blocks, currentTime)?.id;
  const t = useT();
  const [qcFilter, setQcFilter] = useState<QcFilterMode>("all");
  const [followPlayhead, setFollowPlayhead] = useState(true);
  const listRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!followPlayhead || !activeId || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(activeId)}"]`,
    );
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeId, followPlayhead]);

  const qc = useMemo(() => analyzeBlocksQc(blocks), [blocks]);

  const handleAutoSplitLong = () => {
    const { blocks: next, splitCount } = autoSplitLongBlocks(blocks);
    if (splitCount === 0) {
      toast.info(t("qc.noLongCues"));
      return;
    }
    applyBulkEdit(next, "history.cut");
    toast.ok(t("qc.autoSplitDone", { count: splitCount }));
  };

  const visibleEntries = useMemo(() => {
    return blocks
      .map((block, index) => ({
        block,
        index,
        issues: qc.issuesById[block.id] ?? [],
      }))
      .filter(({ issues }) => {
        if (qcFilter === "all") return true;
        if (qcFilter === "issues") return issues.length > 0;
        return issues.includes(qcFilter);
      });
  }, [blocks, qc.issuesById, qcFilter]);

  if (blocks.length === 0) {
    return (
      <main className="block-list empty">
        <p className="muted">{t("blocks.empty")}</p>
      </main>
    );
  }

  return (
    <main className="block-list" ref={listRef}>
      <div className="block-list-toolbar">
        <div className="qc-filter-group" role="group" aria-label={t("qc.filterLabel")}>
          <span className="qc-filter-label">
            <AlertTriangle size={13} /> QC:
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

        <div className="block-list-actions">
          {qc.tooLong > 0 && (
            <button
              type="button"
              className="qc-action-btn"
              onClick={handleAutoSplitLong}
              title={t("qc.autoSplitHint")}
            >
              <Scissors size={12} /> {t("qc.autoSplit", { count: qc.tooLong })}
            </button>
          )}
          <button
            type="button"
            className={followPlayhead ? "qc-pill active" : "qc-pill"}
            onClick={() => setFollowPlayhead((v) => !v)}
            title={t("player.followPlayheadHint")}
            aria-pressed={followPlayhead}
          >
            <LocateFixed size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            {t("player.followPlayhead")}
          </button>
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <p className="muted" style={{ textAlign: "center", padding: "24px 0" }}>
          {t("qc.noMatch")}
        </p>
      ) : (
        visibleEntries.map(({ block, index, issues }) => (
          <BlockItem
            key={block.id}
            block={block}
            index={index}
            isFirst={index === 0}
            isLast={index === blocks.length - 1}
            isActive={block.id === activeId}
            qcIssues={issues}
          />
        ))
      )}
    </main>
  );
}
