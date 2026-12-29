import type { SubtitleBlock } from "../blocks/types";

// Thai letters, vowels, tone marks, and punctuation signs (excludes ฿ U+0E3F and Thai digits U+0E50-U+0E59).
const THAI_TO_ALNUM = /([\u0E01-\u0E3A\u0E40-\u0E4E])([A-Za-z0-9])/g;
const ALNUM_TO_THAI = /([A-Za-z0-9])([\u0E01-\u0E3A\u0E40-\u0E4E])/g;
const MULTI_SPACE = /[ \t]{2,}/g;

/**
 * Insert a single ASCII space between Thai characters and adjacent English words
 * or numbers while keeping compound tokens (e.g. `EP.082`, `2,500`, `19:00`,
 * `UTF-8`, `3.14`) intact. Also collapses duplicate spaces and trims each line.
 */
export function addThaiInlineSpacing(text: string): string {
  if (!text) return "";
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(THAI_TO_ALNUM, "$1 $2")
        .replace(ALNUM_TO_THAI, "$1 $2")
        .replace(MULTI_SPACE, " ")
        .trim(),
    )
    .join("\n");
}

/**
 * Apply `addThaiInlineSpacing` to each subtitle block's source text.
 * Preserves block ids, start/end timestamps, and any existing `translations`.
 */
export function applyThaiInlineSpacingToBlocks(
  blocks: SubtitleBlock[],
): SubtitleBlock[] {
  if (blocks.length === 0) return blocks;
  let changed = false;
  const next = blocks.map((block) => {
    const spaced = addThaiInlineSpacing(block.text);
    if (spaced === block.text) return block;
    changed = true;
    return { ...block, text: spaced };
  });
  return changed ? next : blocks;
}
