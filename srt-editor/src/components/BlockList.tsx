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
      toast.info("ไม่มีท่อนซับที่ยาวเกินกำหนด");
      return;
    }
    applyBulkEdit(next, "history.cut");
    toast.ok(`แบ่งท่อนซับที่ยาวเกินอัตโนมัติ ${splitCount} ท่อนแล้ว`);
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
        <div className="qc-filter-group" role="group" aria-label="ตัวกรองคุณภาพซับ">
          <span className="qc-filter-label">
            <AlertTriangle size={13} /> QC:
          </span>
          <button
            type="button"
            className={qcFilter === "all" ? "qc-pill active" : "qc-pill"}
            onClick={() => setQcFilter("all")}
          >
            ทั้งหมด ({blocks.length})
          </button>
          <button
            type="button"
            className={qcFilter === "issues" ? "qc-pill warn active" : "qc-pill warn"}
            onClick={() => setQcFilter("issues")}
            disabled={qc.totalWithIssues === 0}
          >
            มีปัญหา ({qc.totalWithIssues})
          </button>
          {qc.tooLong > 0 && (
            <button
              type="button"
              className={qcFilter === "too-long" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => setQcFilter("too-long")}
            >
              ยาวเกิน ({qc.tooLong})
            </button>
          )}
          {qc.tooShort > 0 && (
            <button
              type="button"
              className={qcFilter === "too-short" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => setQcFilter("too-short")}
            >
              สั้นเกิน ({qc.tooShort})
            </button>
          )}
          {qc.overlap > 0 && (
            <button
              type="button"
              className={qcFilter === "overlap" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => setQcFilter("overlap")}
            >
              ซ้อนทับ ({qc.overlap})
            </button>
          )}
          {qc.gapLong > 0 && (
            <button
              type="button"
              className={qcFilter === "gap-long" ? "qc-pill warn active" : "qc-pill warn"}
              onClick={() => setQcFilter("gap-long")}
            >
              ห่างเกิน ({qc.gapLong})
            </button>
          )}
        </div>

        <div className="block-list-actions">
          {qc.tooLong > 0 && (
            <button
              type="button"
              className="qc-action-btn"
              onClick={handleAutoSplitLong}
              title="แบ่งท่อนซับที่ยาวเกิน 42 ตัวอักษรออกเป็น 2 ท่อนตามวรรคพร้อมเฉลี่ยเวลาอัตโนมัติ"
            >
              <Scissors size={12} /> แบ่งท่อนยาวอัตโนมัติ ({qc.tooLong})
            </button>
          )}
          <button
            type="button"
            className={followPlayhead ? "qc-pill active" : "qc-pill"}
            onClick={() => setFollowPlayhead((v) => !v)}
            title="เปิด/ปิดการเลื่อนรายการซับอัตโนมัติตามตำแหน่งเสียงที่กำลังเล่น"
            aria-pressed={followPlayhead}
          >
            <LocateFixed size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            เลื่อนตามเสียง
          </button>
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <p className="muted" style={{ textAlign: "center", padding: "24px 0" }}>
          ไม่พบท่อนซับที่ตรงกับตัวกรองนี้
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
