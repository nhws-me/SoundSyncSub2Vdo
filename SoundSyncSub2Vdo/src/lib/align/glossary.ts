import type { SubtitleBlock } from "../blocks/types";

export interface GlossaryRule {
  wrong: string;
  right: string;
}

export interface ParsedGlossary {
  rules: GlossaryRule[];
  vocabTerms: string[];
}

export interface ApplyGlossaryResult {
  blocks: SubtitleBlock[];
  replacedCount: number;
}

/**
 * Parse glossary text:
 * - Entries with `=>`, `->`, or `=` define auto-correct pairs (`wrong => right`).
 * - Other non-empty entries (newline, comma, or semicolon separated) become vocabulary hints.
 */
export function parseGlossary(raw: string): ParsedGlossary {
  const rules: GlossaryRule[] = [];
  const vocabTerms: string[] = [];

  for (const part of raw.replace(/\r\n?/g, "\n").split(/[\n,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const match = /^(.+?)\s*(?:=>|->|=)\s*(.+)$/.exec(trimmed);
    if (match) {
      const wrong = match[1].trim();
      const right = match[2].trim();
      if (wrong && right) {
        rules.push({ wrong, right });
        vocabTerms.push(right);
      }
      continue;
    }

    vocabTerms.push(trimmed);
  }

  // Apply longer source phrases first so shorter ones don't shadow them.
  rules.sort((a, b) => b.wrong.length - a.wrong.length);
  return { rules, vocabTerms: [...new Set(vocabTerms)] };
}

/** Replace all configured `wrong => right` terms in the transcript text. */
export function applyGlossaryReplacements(
  text: string,
  rules: GlossaryRule[],
): string {
  let out = text;
  for (const { wrong, right } of rules) {
    if (!wrong) continue;
    out = out.split(wrong).join(right);
  }
  return out;
}

/**
 * Apply `wrong => right` glossary rules to each subtitle block's source text.
 * Preserves block ids, start/end timestamps, and any existing `translations`.
 * Returns the updated block list and the number of blocks whose text changed.
 */
export function applyGlossaryToBlocks(
  blocks: SubtitleBlock[],
  rules: GlossaryRule[],
): ApplyGlossaryResult {
  if (rules.length === 0 || blocks.length === 0) {
    return { blocks, replacedCount: 0 };
  }
  let replacedCount = 0;
  const nextBlocks = blocks.map((block) => {
    const fixed = applyGlossaryReplacements(block.text, rules);
    if (fixed === block.text) return block;
    replacedCount += 1;
    return { ...block, text: fixed };
  });
  return {
    blocks: replacedCount > 0 ? nextBlocks : blocks,
    replacedCount,
  };
}

/** Format vocabulary terms into a Whisper `initial_prompt` string. */
export function buildWhisperInitialPrompt(vocabTerms: string[]): string {
  if (vocabTerms.length === 0) return "";
  return `คำศัพท์เฉพาะทาง: ${vocabTerms.join(", ")}`;
}
