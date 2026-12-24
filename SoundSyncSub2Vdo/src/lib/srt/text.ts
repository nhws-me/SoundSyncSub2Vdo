import type { SubtitleBlock } from "../blocks/types";

/** Pause duration (in seconds) that starts a new paragraph in plain-text export. */
export const DEFAULT_PARAGRAPH_PAUSE_SEC = 1.8;

/**
 * Serialize subtitle blocks into a plain-text transcript (one cue per line,
 * in start-time order). Costs zero extra API tokens when generated alongside SRT.
 */
export function blocksToText(blocks: SubtitleBlock[]): string {
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  const lines = sorted
    .map((b) => b.text.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

/**
 * Format subtitle blocks into continuous prose paragraphs.
 *
 * - If `selectedIds` is non-empty, only matching blocks are included; otherwise all blocks are used.
 * - Consecutive blocks are joined with a single space.
 * - A new paragraph (`\n\n`) starts when the silence gap between the previous included block
 *   and the next is `>= pauseThresholdSec` (default `1.8s`), or when selection skips over one
 *   or more unselected blocks in the full sorted timeline.
 */
export function blocksToParagraphs(
  blocks: SubtitleBlock[],
  selectedIds?: Iterable<string>,
  pauseThresholdSec: number = DEFAULT_PARAGRAPH_PAUSE_SEC,
): string {
  if (blocks.length === 0) return "";
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  const selectedSet = selectedIds ? new Set(selectedIds) : null;
  const hasSelection = selectedSet !== null && selectedSet.size > 0;

  const paragraphs: string[] = [];
  let currentParts: string[] = [];
  let prevIdx = -1;
  let prevEnd = 0;

  for (let i = 0; i < sorted.length; i++) {
    const block = sorted[i];
    if (hasSelection && !selectedSet!.has(block.id)) continue;
    const text = block.text.trim();
    if (!text) continue;

    if (currentParts.length === 0) {
      currentParts.push(text);
    } else {
      const skippedBlock = i !== prevIdx + 1;
      const gapSec = Math.round((block.start - prevEnd) * 1000) / 1000;
      const longPause = gapSec >= pauseThresholdSec;
      if (skippedBlock || longPause) {
        paragraphs.push(currentParts.join(" "));
        currentParts = [text];
      } else {
        currentParts.push(text);
      }
    }
    prevIdx = i;
    prevEnd = block.end;
  }

  if (currentParts.length > 0) {
    paragraphs.push(currentParts.join(" "));
  }

  return paragraphs.join("\n\n");
}
