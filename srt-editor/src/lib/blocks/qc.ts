import type { SubtitleBlock } from "./types";

export type QcIssueKind = "too-long" | "too-short" | "overlap";

export interface QcOptions {
  /** Maximum characters per block before flagging as too long (default 80). */
  maxChars?: number;
  /** Minimum block duration in seconds before flagging as too short (default 0.4). */
  minDurationSec?: number;
}

export interface QcSummary {
  issuesById: Record<string, QcIssueKind[]>;
  totalWithIssues: number;
  tooLong: number;
  tooShort: number;
  overlap: number;
}

export const DEFAULT_QC_MAX_CHARS = 80;
export const DEFAULT_QC_MIN_DURATION_SEC = 0.4;

/**
 * Inspect subtitle blocks for common quality issues:
 * - `too-long`: text length exceeds `maxChars`
 * - `too-short`: duration is shorter than `minDurationSec`
 * - `overlap`: block overlaps in time with its previous or next neighbour
 */
export function analyzeBlocksQc(
  blocks: SubtitleBlock[],
  opts: QcOptions = {},
): QcSummary {
  const maxChars = opts.maxChars ?? DEFAULT_QC_MAX_CHARS;
  const minDurationSec = opts.minDurationSec ?? DEFAULT_QC_MIN_DURATION_SEC;

  const issuesById: Record<string, QcIssueKind[]> = {};
  let totalWithIssues = 0;
  let tooLong = 0;
  let tooShort = 0;
  let overlap = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const issues: QcIssueKind[] = [];

    if (b.text.trim().length > maxChars) {
      issues.push("too-long");
      tooLong++;
    }

    const dur = b.end - b.start;
    if (dur < minDurationSec - 1e-6) {
      issues.push("too-short");
      tooShort++;
    }

    const overlapsPrev = i > 0 && b.start < blocks[i - 1].end - 0.001;
    const overlapsNext =
      i < blocks.length - 1 && b.end > blocks[i + 1].start + 0.001;
    if (overlapsPrev || overlapsNext) {
      issues.push("overlap");
      overlap++;
    }

    if (issues.length > 0) {
      issuesById[b.id] = issues;
      totalWithIssues++;
    }
  }

  return { issuesById, totalWithIssues, tooLong, tooShort, overlap };
}
