import { newBlockId, type SubtitleBlock } from "./types";
import { MIN_BLOCK_DURATION } from "./ops";

export type QcIssueKind = "too-long" | "too-short" | "overlap" | "gap-long";

export interface QcOptions {
  /** Maximum characters per block before flagging as too long (default 42). */
  maxChars?: number;
  /** Minimum block duration in seconds before flagging as too short (default 0.4). */
  minDurationSec?: number;
  /** Maximum gap in seconds to next block before flagging as gap-long (default 0.5). */
  maxGapSec?: number;
}

export interface QcSummary {
  issuesById: Record<string, QcIssueKind[]>;
  totalWithIssues: number;
  tooLong: number;
  tooShort: number;
  overlap: number;
  gapLong: number;
}

export const DEFAULT_QC_MAX_CHARS = 42;
export const DEFAULT_QC_MIN_DURATION_SEC = 0.4;
export const DEFAULT_QC_MAX_GAP_SEC = 0.5;

/**
 * Inspect subtitle blocks for common quality issues:
 * - `too-long`: text length exceeds `maxChars`
 * - `too-short`: duration is shorter than `minDurationSec`
 * - `overlap`: block overlaps in time with its previous or next neighbour
 * - `gap-long`: gap to next block's start exceeds `maxGapSec`
 */
export function analyzeBlocksQc(
  blocks: SubtitleBlock[],
  opts: QcOptions = {},
): QcSummary {
  const maxChars = opts.maxChars ?? DEFAULT_QC_MAX_CHARS;
  const minDurationSec = opts.minDurationSec ?? DEFAULT_QC_MIN_DURATION_SEC;
  const maxGapSec = opts.maxGapSec ?? DEFAULT_QC_MAX_GAP_SEC;

  const issuesById: Record<string, QcIssueKind[]> = {};
  let totalWithIssues = 0;
  let tooLong = 0;
  let tooShort = 0;
  let overlap = 0;
  let gapLong = 0;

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

    if (i < blocks.length - 1 && roundMs(blocks[i + 1].start - b.end) > maxGapSec) {
      issues.push("gap-long");
      gapLong++;
    }

    if (issues.length > 0) {
      issuesById[b.id] = issues;
      totalWithIssues++;
    }
  }

  return { issuesById, totalWithIssues, tooLong, tooShort, overlap, gapLong };
}

const roundMs = (seconds: number) => Math.round(seconds * 1000) / 1000;

/**
 * Find the best character index to split `text` into two balanced halves.
 * Prefers a whitespace boundary closest to the midpoint; falls back to the
 * exact midpoint when there is no internal whitespace (e.g. continuous Thai).
 */
function findBalancedSplitIndex(text: string): number {
  const mid = Math.floor(text.length / 2);
  let best = -1;
  let bestDist = Infinity;

  for (let i = 1; i < text.length - 1; i++) {
    if (/\s/.test(text[i])) {
      const dist = Math.abs(i - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
  }

  return best !== -1 ? best : mid;
}

/**
 * Split every block whose trimmed text exceeds `maxChars` into 2 halves at a
 * balanced whitespace boundary (or midpoint), distributing duration
 * proportionally to character length and clearing translations on split halves.
 */
export function autoSplitLongBlocks(
  blocks: SubtitleBlock[],
  maxChars = DEFAULT_QC_MAX_CHARS,
): { blocks: SubtitleBlock[]; splitCount: number } {
  const out: SubtitleBlock[] = [];
  let splitCount = 0;

  for (const b of blocks) {
    const trimmed = b.text.trim();
    if (trimmed.length <= maxChars) {
      out.push(b);
      continue;
    }

    const splitAt = findBalancedSplitIndex(trimmed);
    const firstText = trimmed.slice(0, splitAt).trim();
    const secondText = trimmed.slice(splitAt).trim();
    if (!firstText || !secondText) {
      out.push(b);
      continue;
    }

    const dur = Math.max(0, b.end - b.start);
    const ratio = firstText.length / (firstText.length + secondText.length);
    let cutTime = roundMs(b.start + dur * ratio);
    if (dur >= MIN_BLOCK_DURATION * 2) {
      cutTime = Math.min(
        Math.max(cutTime, roundMs(b.start + MIN_BLOCK_DURATION)),
        roundMs(b.end - MIN_BLOCK_DURATION),
      );
    }

    out.push({
      ...b,
      end: cutTime,
      text: firstText,
      translations: undefined,
    });
    out.push({
      id: newBlockId(),
      start: cutTime,
      end: b.end,
      text: secondText,
    });
    splitCount++;
  }

  return { blocks: out, splitCount };
}
