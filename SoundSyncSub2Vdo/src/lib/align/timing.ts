import { MIN_BLOCK_DURATION, setBlockTimes } from "../blocks/ops";
import type { SubtitleBlock } from "../blocks/types";

/**
 * Extend each block's `end` up to `next.start - gapSec` (default 0.1s) so
 * subtitles stay on screen until right before the next sentence begins,
 * without ever shrinking existing cues or overlapping the next cue.
 */
export function extendBlocksToNextStart(
  blocks: SubtitleBlock[],
  gapSec = 0.1,
): SubtitleBlock[] {
  if (blocks.length <= 1) return blocks;
  const safeGap = Math.max(0, gapSec);
  return blocks.map((b, i) => {
    if (i >= blocks.length - 1) return b;
    const nextStart = blocks[i + 1].start;
    const targetEnd = Math.round((nextStart - safeGap) * 1000) / 1000;
    if (targetEnd > b.end && targetEnd <= nextStart) {
      return { ...b, end: targetEnd };
    }
    return b;
  });
}

function joinMergedCueText(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  if (!left) return right;
  if (!right) return left;
  const isThaiJoin =
    /[\u0E00-\u0E7F]$/.test(left) && /^[\u0E00-\u0E7F]/.test(right);
  return isThaiJoin ? `${left}${right}` : `${left} ${right}`;
}

function mergeBlockTranslations(
  a: SubtitleBlock,
  b: SubtitleBlock,
): Record<string, string> | undefined {
  const codes = new Set([
    ...Object.keys(a.translations ?? {}),
    ...Object.keys(b.translations ?? {}),
  ]);
  if (codes.size === 0) return undefined;
  const merged: Record<string, string> = {};
  for (const code of codes) {
    merged[code] = `${a.translations?.[code]?.trim() ?? ""} ${
      b.translations?.[code]?.trim() ?? ""
    }`.trim();
  }
  return merged;
}

/**
 * Merge consecutive subtitle blocks whose inter-cue gap (`next.start - curr.end`)
 * is less than or equal to `maxMergeGapSec` (default `0.21s`) into a single block.
 * Adjacent Thai text is joined without inserting an extra space so split Thai
 * words (e.g. `ภาย` + `ใน`) reunite cleanly.
 */
export function mergeShortBlocksWithNext(
  blocks: SubtitleBlock[],
  maxMergeGapSec = 0.21,
): SubtitleBlock[] {
  if (blocks.length <= 1 || maxMergeGapSec < 0) return blocks;
  const result: SubtitleBlock[] = [{ ...blocks[0] }];
  for (let i = 1; i < blocks.length; i++) {
    const prev = result[result.length - 1];
    const next = blocks[i];
    const gap = Math.round((next.start - prev.end) * 1000) / 1000;
    if (gap <= maxMergeGapSec) {
      result[result.length - 1] = {
        ...prev,
        end: Math.max(prev.end, next.end),
        text: joinMergedCueText(prev.text, next.text),
        translations: mergeBlockTranslations(prev, next),
      };
    } else {
      result.push({ ...next });
    }
  }
  return result;
}

/**
 * Apply the forced-alignment end-timing mode:
 * - `extendToNext = true` ("ชนถัดไป (-0.4 วิ)"):
 *   - extend each block's `end` to `next.start - gapSec` when gap > `gapSec`,
 *   - normalize gaps in `(minShrinkGapSec, gapSec)` (default `0.22..0.39s`) to
 *     `gapSec` (`0.40s`) via `setBlockTimes` (clamped to `>= start + MIN_BLOCK_DURATION`),
 *   - leave gaps `<= minShrinkGapSec` untouched if called standalone.
 * - `extendToNext = false` ("พอดีคำพูด"): keep exact speech-aligned end times.
 */
export function applyAlignEndTiming(
  blocks: SubtitleBlock[],
  extendToNext: boolean,
  gapSec = 0.4,
  minShrinkGapSec = 0.21,
): SubtitleBlock[] {
  if (!extendToNext || blocks.length <= 1) return blocks;
  const safeGap = Math.max(MIN_BLOCK_DURATION, gapSec);
  let result = blocks;
  for (let i = result.length - 2; i >= 0; i--) {
    const curr = result[i];
    const next = result[i + 1];
    const gap = Math.round((next.start - curr.end) * 1000) / 1000;
    const targetEnd = Math.round((next.start - safeGap) * 1000) / 1000;
    if (targetEnd > curr.end) {
      result = setBlockTimes(result, curr.id, curr.start, targetEnd);
    } else if (gap > minShrinkGapSec && gap < safeGap) {
      const minEnd = Math.round((curr.start + MIN_BLOCK_DURATION) * 1000) / 1000;
      const clampedEnd = Math.max(minEnd, targetEnd);
      if (clampedEnd !== curr.end && clampedEnd <= next.start) {
        result = setBlockTimes(result, curr.id, curr.start, clampedEnd);
      }
    }
  }
  return result;
}

/**
 * Set each block's `end` to leave at least `gapSec` before `next.start` without
 * extending far beyond the actual spoken end when `maxExtendSec` is set.
 */
export function setBlockGapBeforeNext(
  blocks: SubtitleBlock[],
  gapSec = 0.3,
  maxExtendSec?: number,
): SubtitleBlock[] {
  if (blocks.length <= 1) return blocks;
  const safeGap = Math.max(0.05, gapSec);
  return blocks.map((b, i) => {
    if (i >= blocks.length - 1) return b;
    const nextStart = blocks[i + 1].start;
    const targetEnd = Math.round((nextStart - safeGap) * 1000) / 1000;
    const minEnd = Math.round((b.start + 0.15) * 1000) / 1000;
    const maxAllowedByGap = Math.round((nextStart - 0.05) * 1000) / 1000;
    if (maxAllowedByGap <= b.start) return b;
    const cappedTarget =
      maxExtendSec !== undefined && targetEnd > b.end
        ? Math.min(targetEnd, Math.round((b.end + maxExtendSec) * 1000) / 1000)
        : targetEnd;
    return {
      ...b,
      end: Math.min(maxAllowedByGap, Math.max(minEnd, cappedTarget)),
    };
  });
}

export interface SyncQualityReport {
  ok: boolean;
  suspectIndices: number[];
  summary: string;
}

/**
 * Flags blocks whose speaking rate looks anomalous (e.g. > 35 chars/sec or
 * very short text stretched > 12s), helping users spot sync drift quickly.
 */
export function checkSyncQuality(blocks: SubtitleBlock[]): SyncQualityReport {
  const suspectIndices: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const dur = Math.max(0.05, b.end - b.start);
    const len = b.text.replace(/\s+/g, "").length;
    if (len === 0) continue;
    const cps = len / dur;
    if ((len >= 12 && cps > 35) || (len <= 10 && dur > 12)) {
      suspectIndices.push(i + 1);
    }
  }
  return {
    ok: suspectIndices.length === 0,
    suspectIndices,
    summary:
      suspectIndices.length === 0
        ? `ตรวจคุณภาพการซิงค์ผ่านทั้งหมด (${blocks.length} ท่อน)`
        : `พบ ${suspectIndices.length} ท่อนที่เวลาอาจคลาดเคลื่อน (บรรทัดที่ ${suspectIndices.slice(0, 8).join(", ")}${suspectIndices.length > 8 ? "…" : ""})`,
  };
}
