import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { findActiveBlock } from "../lib/blocks/active";
import { analyzeBlocksQc, type QcIssueKind } from "../lib/blocks/qc";
import { BlockItem } from "./BlockItem";

type QcFilterMode = "all" | "issues" | QcIssueKind;

export function BlockList() {
  const blocks = useAppStore((s) => s.blocks);
  const currentTime = useAppStore((s) => s.currentTime);
  const activeId = findActiveBlock(blocks, currentTime)?.id;
  const t = useT();
  const [qcFilter, setQcFilter] = useState<QcFilterMode>("all");

  const qc = useMemo(() => analyzeBlocksQc(blocks), [blocks]);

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
    <main className="block-list">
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
