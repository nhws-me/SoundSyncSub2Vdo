const MIN_ORPHAN_CUE_LEN = 6;

const DIGIT_WORDS: Record<string, string> = {
  "0": "ศูนย์", "๐": "ศูนย์",
  "1": "หนึ่ง", "๑": "หนึ่ง",
  "2": "สอง", "๒": "สอง",
  "3": "สาม", "๓": "สาม",
  "4": "สี่", "๔": "สี่",
  "5": "ห้า", "๕": "ห้า",
  "6": "หก", "๖": "หก",
  "7": "เจ็ด", "๗": "เจ็ด",
  "8": "แปด", "๘": "แปด",
  "9": "เก้า", "๙": "เก้า",
};

const wordSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

/** Parse a `.txt` transcript into trimmed non-empty lines, preserving exact text. */
export function parseTranscriptLines(
  rawText: string,
  maxCharsPerCue = 0,
): string[] {
  const rawLines = rawText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (maxCharsPerCue <= 0) return rawLines;
  return rawLines.flatMap((line) => splitLineToCues(line, maxCharsPerCue));
}

/**
 * Clean up repeated spaces/blank lines and wrap long transcript paragraphs
 * into subtitle-sized lines (max ~42 chars, preferring sentence/clause breaks)
 * ready for forced alignment.
 */
export function formatTranscriptLines(
  rawText: string,
  maxCharsPerCue = 42,
): string {
  const normalized = rawText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
  return parseTranscriptLines(normalized, maxCharsPerCue).join("\n");
}

function segmentPieces(text: string): string[] {
  return wordSegmenter
    ? Array.from(wordSegmenter.segment(text)).map((s) => s.segment)
    : text.split(/(\s+)/).filter((p) => p.length > 0);
}

/**
 * Group short matched `(...)` spans (total length `<= maxChars`) into single
 * atomic pieces so `splitLineToCues` never cuts inside them (e.g. `(๓ หน)`).
 * Unclosed or oversized parentheticals (`> maxChars`) are left ungrouped so
 * splitting always makes forward progress.
 */
function groupShortParentheticals(pieces: string[], maxChars: number): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < pieces.length) {
    if (!pieces[i].includes("(")) {
      out.push(pieces[i]);
      i++;
      continue;
    }

    let depth = 0;
    let combined = "";
    let j = i;
    let matched = false;
    while (j < pieces.length) {
      const p = pieces[j];
      combined += p;
      for (const ch of p) {
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
      }
      if (depth <= 0) {
        matched = depth === 0;
        break;
      }
      if (combined.length > maxChars) break;
      j++;
    }

    if (matched && combined.length <= maxChars) {
      out.push(combined);
      i = j + 1;
    } else {
      out.push(pieces[i]);
      i++;
    }
  }
  return out;
}

/**
 * If the trailing cue is a tiny orphan (`< MIN_ORPHAN_CUE_LEN` chars), either
 * merge it back into the previous cue or pull a balanced suffix from the
 * previous cue (respecting short parentheticals and word boundaries).
 */
function rebalanceTrailingOrphan(cues: string[], maxChars: number): string[] {
  if (cues.length < 2) return cues;
  const last = cues[cues.length - 1];
  if (last.length >= MIN_ORPHAN_CUE_LEN) return cues;

  const prev = cues[cues.length - 2];
  const isThaiJoin = /[\u0E00-\u0E7F]$/.test(prev) && /^[\u0E00-\u0E7F]/.test(last);
  const sep = isThaiJoin ? "" : " ";
  const merged = `${prev}${sep}${last}`.trim();
  if (merged.length <= maxChars) {
    return [...cues.slice(0, -2), merged];
  }

  // Try to move a trailing segment from `prev` to `last` so neither cue is an
  // orphan and both stay within `maxChars`.
  const prevPieces = groupShortParentheticals(segmentPieces(prev), maxChars);
  let bestSplit = -1;
  let bestScore = Infinity;

  let headLen = 0;
  for (let k = 0; k < prevPieces.length - 1; k++) {
    headLen += prevPieces[k].length;
    const head = prev.slice(0, headLen).trim();
    const moved = prev.slice(headLen).trim();
    if (!head || !moved) continue;
    const tail = `${moved}${sep}${last}`.trim();
    if (
      head.length < MIN_ORPHAN_CUE_LEN ||
      tail.length < MIN_ORPHAN_CUE_LEN ||
      head.length > maxChars ||
      tail.length > maxChars
    ) {
      continue;
    }
    const diff = Math.abs(head.length - tail.length);
    const isSpaceOrPunctBreak =
      /[\s.,?!。ๆฯ]$/.test(prev.slice(0, headLen)) ||
      /^\s/.test(prev.slice(headLen));
    const score = diff - (isSpaceOrPunctBreak ? 8 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestSplit = headLen;
    }
  }

  if (bestSplit > 0) {
    const newHead = prev.slice(0, bestSplit).trim();
    const newTail = `${prev.slice(bestSplit).trim()}${sep}${last}`.trim();
    return [...cues.slice(0, -2), newHead, newTail];
  }

  // If rebalancing wasn't possible, allow a small overflow merge so no tiny
  // orphan cue (< 6 chars) is left stranded at the end.
  if (merged.length <= maxChars + MIN_ORPHAN_CUE_LEN) {
    return [...cues.slice(0, -2), merged];
  }

  return cues;
}

/**
 * Split a long paragraph into subtitle-sized cues (up to `maxChars`),
 * preferring spaces/clause breaks and falling back to `Intl.Segmenter` word
 * boundaries so Thai words are never cut in half. Short parentheticals such
 * as `(๓ หน)` are kept intact and tiny trailing orphans are merged or
 * rebalanced.
 */
export function splitLineToCues(line: string, maxChars: number): string[] {
  if (maxChars <= 0 || line.length <= maxChars) return [line];

  const pieces = groupShortParentheticals(segmentPieces(line), maxChars);

  const cues: string[] = [];
  let cur = "";

  for (const piece of pieces) {
    if (cur.length === 0) {
      cur = piece.trimStart();
      continue;
    }
    if (cur.length + piece.length <= maxChars) {
      cur += piece;
      continue;
    }
    // Prefer breaking on sentence/clause punctuation or whitespace in the
    // second half of `cur` so Thai sentences aren't cut mid-phrase, while never
    // breaking inside a short `(...)` span.
    const minBreak = Math.floor(cur.length * 0.45);
    let breakAt = -1;
    for (let i = cur.length - 1; i >= minBreak; i--) {
      const ch = cur[i];
      if (ch === " " || ch === "." || ch === "?" || ch === "!" || ch === "。" || ch === "," || ch === "ๆ") {
        const candidate = ch === " " ? i : i + 1;
        // Skip break points sitting inside an open `(...)` group.
        let depth = 0;
        for (let k = 0; k < candidate; k++) {
          if (cur[k] === "(") depth++;
          else if (cur[k] === ")" && depth > 0) depth--;
        }
        if (depth === 0) {
          breakAt = candidate;
          break;
        }
      }
    }
    if (breakAt > 0 && breakAt < cur.length) {
      const head = cur.slice(0, breakAt).trim();
      const tail = (cur.slice(breakAt) + piece).trimStart();
      if (head) cues.push(head);
      cur = tail;
    } else {
      const trimmed = cur.trim();
      if (trimmed) cues.push(trimmed);
      cur = piece.trimStart();
    }
  }
  const rest = cur.trim();
  if (rest) cues.push(rest);
  const balanced = rebalanceTrailingOrphan(cues, maxChars);
  return balanced.length > 0 ? balanced : [line];
}

/** Normalize a word/token for fuzzy comparison (lowercase, strip punctuation). */
export function normalizeToken(token: string): string {
  const clean = token
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .trim();
  return DIGIT_WORDS[clean] ?? clean;
}

/**
 * Split a line into normalized alignment tokens.
 * Uses `Intl.Segmenter` so spaceless scripts (Thai, Japanese, Chinese) are
 * segmented into words rather than one giant token per line.
 */
export function tokenizeForAlignment(text: string): string[] {
  const tokens: string[] = [];
  if (wordSegmenter) {
    for (const seg of wordSegmenter.segment(text)) {
      if (!seg.isWordLike) continue;
      const norm = normalizeToken(seg.segment);
      if (norm) tokens.push(norm);
    }
    if (tokens.length > 0) return tokens;
  }
  for (const part of text.split(/\s+/)) {
    const norm = normalizeToken(part);
    if (norm) tokens.push(norm);
  }
  return tokens;
}
