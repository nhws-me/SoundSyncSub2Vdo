import { newBlockId, type SubtitleBlock } from "./types";
import { MIN_BLOCK_DURATION } from "./ops";

export type QcIssueKind =
  | "too-long"
  | "too-long-duration"
  | "too-short"
  | "overlap"
  | "gap-long";

export interface QcOptions {
  /** Maximum characters per block before flagging as too long (default 42). */
  maxChars?: number;
  /** Maximum block duration in seconds before flagging as too-long-duration (default 20). */
  maxDurationSec?: number;
  /** Minimum block duration in seconds before flagging as too short (default 0.4). */
  minDurationSec?: number;
  /** Maximum gap in seconds to next block before flagging as gap-long (default 0.5). */
  maxGapSec?: number;
}

export interface QcSummary {
  issuesById: Record<string, QcIssueKind[]>;
  totalWithIssues: number;
  tooLong: number;
  tooLongDuration: number;
  tooShort: number;
  overlap: number;
  gapLong: number;
}

export const DEFAULT_QC_MAX_CHARS = 42;
export const DEFAULT_QC_MAX_DURATION_SEC = 20;
export const DEFAULT_SPLIT_GAP_SEC = 0.4;
export const DEFAULT_QC_MIN_DURATION_SEC = 0.4;
export const DEFAULT_QC_MAX_GAP_SEC = 0.5;

/**
 * Inspect subtitle blocks for common quality issues:
 * - `too-long`: text length exceeds `maxChars`
 * - `too-long-duration`: duration exceeds `maxDurationSec`
 * - `too-short`: duration is shorter than `minDurationSec`
 * - `overlap`: block overlaps in time with its previous or next neighbour
 * - `gap-long`: gap to next block's start exceeds `maxGapSec`
 */
export function analyzeBlocksQc(
  blocks: SubtitleBlock[],
  opts: QcOptions = {},
): QcSummary {
  const maxChars = opts.maxChars ?? DEFAULT_QC_MAX_CHARS;
  const maxDurationSec = opts.maxDurationSec ?? DEFAULT_QC_MAX_DURATION_SEC;
  const minDurationSec = opts.minDurationSec ?? DEFAULT_QC_MIN_DURATION_SEC;
  const maxGapSec = opts.maxGapSec ?? DEFAULT_QC_MAX_GAP_SEC;

  const issuesById: Record<string, QcIssueKind[]> = {};
  let totalWithIssues = 0;
  let tooLong = 0;
  let tooLongDuration = 0;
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
    if (roundMs(dur) > maxDurationSec) {
      issues.push("too-long-duration");
      tooLongDuration++;
    }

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

  return {
    issuesById,
    totalWithIssues,
    tooLong,
    tooLongDuration,
    tooShort,
    overlap,
    gapLong,
  };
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

const thaiWordSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("th", { granularity: "word" })
    : null;

interface SplitCandidate {
  index: number;
  isSpace: boolean;
}

/**
 * Collect valid word/whitespace split indices inside `text` so we prefer
 * cutting at Thai word boundaries (`Intl.Segmenter`) or spaces rather than
 * mid-word.
 */
function collectWordBoundaries(text: string): SplitCandidate[] {
  const byIndex = new Map<number, boolean>();

  if (thaiWordSegmenter) {
    for (const seg of thaiWordSegmenter.segment(text)) {
      const start = seg.index;
      const end = seg.index + seg.segment.length;
      if (start > 0 && start < text.length) {
        const isSpace = /\s/.test(seg.segment[0]) || /\s/.test(text[start - 1]);
        byIndex.set(start, (byIndex.get(start) ?? false) || isSpace);
      }
      if (end > 0 && end < text.length) {
        const isSpace =
          /\s/.test(seg.segment[seg.segment.length - 1]) || /\s/.test(text[end]);
        byIndex.set(end, (byIndex.get(end) ?? false) || isSpace);
      }
    }
  } else {
    for (let i = 1; i < text.length - 1; i++) {
      if (/\s/.test(text[i])) {
        byIndex.set(i, true);
      }
    }
  }

  return Array.from(byIndex.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([index, isSpace]) => ({ index, isSpace }));
}

/**
 * Split `text` into `parts` balanced non-empty pieces (when `text.length >= parts`),
 * cutting at word/whitespace boundaries closest to even division points.
 */
function splitTextIntoBalancedParts(text: string, parts: number): string[] {
  if (parts <= 1) return [text];
  if (!text) return Array.from({ length: parts }, () => "");
  if (text.length < parts) {
    const chars = Array.from(text);
    while (chars.length < parts) chars.push("");
    return chars;
  }

  const candidates = collectWordBoundaries(text);
  const cuts: number[] = [];
  let prev = 0;

  for (let m = 1; m < parts; m++) {
    const target = (text.length * m) / parts;
    const minIdx = prev + 1;
    const maxIdx = text.length - (parts - m);

    let bestIdx = -1;
    let bestScore = Infinity;

    for (const c of candidates) {
      if (c.index < minIdx || c.index > maxIdx) continue;
      const head = text.slice(prev, c.index).trim();
      const tail = text.slice(c.index).trim();
      if (!head || !tail) continue;
      // Slightly prefer whitespace boundaries when nearly equidistant.
      const score = Math.abs(c.index - target) - (c.isSpace ? 1.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = c.index;
      }
    }

    if (bestIdx === -1) {
      bestIdx = Math.min(maxIdx, Math.max(minIdx, Math.round(target)));
    }
    cuts.push(bestIdx);
    prev = bestIdx;
  }

  const out: string[] = [];
  let start = 0;
  for (const cut of cuts) {
    out.push(text.slice(start, cut).trim());
    start = cut;
  }
  out.push(text.slice(start).trim());
  return out;
}

/**
 * Distribute `totalDur` across chunks proportionally to `weights`, clamping any
 * chunk that would exceed `maxDurationSec` and redistributing the excess so
 * every chunk stays `<= maxDurationSec`.
 */
function distributeProportionalDurations(
  totalDur: number,
  weights: number[],
  maxDurationSec: number,
): number[] {
  const n = weights.length;
  const safeWeights = weights.map((w) => Math.max(1, w));
  const sumW = safeWeights.reduce((a, b) => a + b, 0);
  const durs = safeWeights.map((w) => (totalDur * w) / sumW);

  // Clamp chunks above maxDurationSec and redistribute excess proportionally.
  for (let iter = 0; iter < n; iter++) {
    let excess = 0;
    let freeWeight = 0;
    for (let i = 0; i < n; i++) {
      if (durs[i] > maxDurationSec) {
        excess += durs[i] - maxDurationSec;
        durs[i] = maxDurationSec;
      } else if (durs[i] < maxDurationSec - 1e-9) {
        freeWeight += safeWeights[i];
      }
    }
    if (excess <= 1e-9 || freeWeight <= 0) break;
    for (let i = 0; i < n; i++) {
      if (durs[i] < maxDurationSec - 1e-9) {
        durs[i] += excess * (safeWeights[i] / freeWeight);
      }
    }
  }

  // Enforce MIN_BLOCK_DURATION when total duration allows it.
  if (totalDur >= n * MIN_BLOCK_DURATION) {
    for (let iter = 0; iter < n; iter++) {
      let deficit = 0;
      let slackTotal = 0;
      for (let i = 0; i < n; i++) {
        if (durs[i] < MIN_BLOCK_DURATION) {
          deficit += MIN_BLOCK_DURATION - durs[i];
          durs[i] = MIN_BLOCK_DURATION;
        } else {
          slackTotal += durs[i] - MIN_BLOCK_DURATION;
        }
      }
      if (deficit <= 1e-9 || slackTotal <= 0) break;
      for (let i = 0; i < n; i++) {
        const slack = durs[i] - MIN_BLOCK_DURATION;
        if (slack > 0) {
          durs[i] -= deficit * (slack / slackTotal);
        }
      }
    }
  }

  return durs;
}

/**
 * Split a single block whose duration exceeds `maxDurationSec` into balanced
 * chunks where every chunk is `<= maxDurationSec`. Cuts at Thai word
 * boundaries (`Intl.Segmenter`) or spaces, distributes time proportionally to
 * character length, shrinks each non-final chunk's `end` inward by `gapSec`
 * (default 0.40s) so consecutive split chunks have a clean gap, and clears
 * `translations` on every resulting chunk.
 */
export function splitBlockByMaxDuration(
  blocks: SubtitleBlock[],
  id: string,
  maxDurationSec = DEFAULT_QC_MAX_DURATION_SEC,
  gapSec = DEFAULT_SPLIT_GAP_SEC,
): { blocks: SubtitleBlock[]; splitParts: number } {
  const idx = blocks.findIndex((b) => b.id === id);
  if (idx < 0 || maxDurationSec <= 0) {
    return { blocks, splitParts: 0 };
  }

  const b = blocks[idx];
  const totalDur = roundMs(Math.max(0, b.end - b.start));
  if (totalDur <= maxDurationSec) {
    return { blocks, splitParts: 0 };
  }

  const partsCount = Math.max(2, Math.ceil(totalDur / maxDurationSec));
  const trimmed = b.text.trim();
  const textParts = splitTextIntoBalancedParts(trimmed, partsCount);
  const weights = textParts.map((part) => Math.max(1, part.length));
  const durs = distributeProportionalDurations(totalDur, weights, maxDurationSec);

  // Build exact millisecond-rounded slot boundaries, guaranteeing no slot exceeds maxDurationSec.
  const boundaries: number[] = new Array(partsCount + 1);
  boundaries[0] = b.start;
  boundaries[partsCount] = b.end;

  let acc = b.start;
  for (let i = 0; i < partsCount - 1; i++) {
    acc += durs[i];
    const minAllowed = roundMs(
      Math.max(
        boundaries[i] + MIN_BLOCK_DURATION,
        b.end - (partsCount - 1 - i) * maxDurationSec,
      ),
    );
    const maxAllowed = roundMs(
      Math.min(
        boundaries[i] + maxDurationSec,
        b.end - (partsCount - 1 - i) * MIN_BLOCK_DURATION,
      ),
    );
    const rounded = roundMs(acc);
    boundaries[i + 1] =
      minAllowed <= maxAllowed
        ? Math.min(maxAllowed, Math.max(minAllowed, rounded))
        : rounded;
  }

  const safeGap = Math.max(0, gapSec);
  const splitBlocks: SubtitleBlock[] = textParts.map((partText, i) => {
    const start = boundaries[i];
    const rawEnd = boundaries[i + 1];
    // Shrink non-final split chunks inward by `safeGap` (0.40s) to leave a clean gap before the next chunk.
    const end =
      i < partsCount - 1 && safeGap > 0
        ? Math.max(roundMs(start + MIN_BLOCK_DURATION), roundMs(rawEnd - safeGap))
        : rawEnd;

    return i === 0
      ? {
          ...b,
          start,
          end,
          text: partText,
          translations: undefined,
        }
      : {
          id: newBlockId(),
          start,
          end,
          text: partText,
          translations: undefined,
        };
  });

  const next = [
    ...blocks.slice(0, idx),
    ...splitBlocks,
    ...blocks.slice(idx + 1),
  ];

  return { blocks: next, splitParts: splitBlocks.length };
}

/**
 * Automatically split every block whose duration exceeds `maxDurationSec` into
 * balanced `<= maxDurationSec` chunks with `gapSec` (default 0.40s) between
 * split chunks, clearing translations on split blocks.
 */
export function autoSplitLongDurationBlocks(
  blocks: SubtitleBlock[],
  maxDurationSec = DEFAULT_QC_MAX_DURATION_SEC,
  gapSec = DEFAULT_SPLIT_GAP_SEC,
): { blocks: SubtitleBlock[]; splitCount: number; createdParts: number } {
  let current = blocks;
  let splitCount = 0;
  let createdParts = 0;

  // Snapshot ids to inspect so we only process original blocks.
  const targetIds = blocks
    .filter((b) => roundMs(Math.max(0, b.end - b.start)) > maxDurationSec)
    .map((b) => b.id);

  for (const id of targetIds) {
    const res = splitBlockByMaxDuration(current, id, maxDurationSec, gapSec);
    if (res.splitParts >= 2) {
      current = res.blocks;
      splitCount++;
      createdParts += res.splitParts;
    }
  }

  return { blocks: current, splitCount, createdParts };
}
