import { segmentsToBlocks } from "../audio/merge";
import {
  MIN_BLOCK_DURATION,
  setBlockTimes,
} from "../blocks/ops";
import type { SubtitleBlock } from "../blocks/types";
import type { TimedSegment, TimedWord } from "./types";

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

const MIN_ORPHAN_CUE_LEN = 6;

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

/** Normalize a word/token for fuzzy comparison (lowercase, strip punctuation). */
export function normalizeToken(token: string): string {
  const clean = token
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .trim();
  return DIGIT_WORDS[clean] ?? clean;
}

const wordSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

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

/** Normalized Levenshtein similarity in `[0, 1]`. */
function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (la === 0 || lb === 0) return 0;
  // Short 1-2 char words (very common in Thai: ไป/ใน, มา/ว่า, ดี/มี) must match
  // exactly so unrelated words don't score 0.5 and confuse alignment.
  if (Math.max(la, lb) <= 2) return 0;
  if (Math.abs(la - lb) > Math.max(la, lb) * 0.6) return 0;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  const dist = prev[lb];
  return 1 - dist / Math.max(la, lb);
}

interface FlatWord {
  norm: string;
  start: number;
  end: number;
}

/**
 * Align transcript tokens `A[0..M-1]` to Whisper words `B[0..N-1]` using
 * Needleman-Wunsch DP. Returns an array `matchOf[i]` = index in `B` or `-1`.
 */
function alignTokenSequences(a: string[], b: FlatWord[]): number[] {
  const m = a.length;
  const n = b.length;
  const matchOf = new Array<number>(m).fill(-1);
  if (m === 0 || n === 0) return matchOf;

  // For huge transcripts (> 2000 x 2000), find monotonic 2-token anchors so
  // alignment never drifts even if audio has intros/silence, then run exact DP
  // between anchors.
  if (m * n > 4_000_000) {
    const bigramPos = new Map<string, number[]>();
    for (let j = 0; j < n - 1; j++) {
      const key = `${b[j].norm}\0${b[j + 1].norm}`;
      const list = bigramPos.get(key);
      if (list) list.push(j);
      else bigramPos.set(key, [j]);
    }
    const anchors: Array<{ ai: number; bj: number }> = [{ ai: 0, bj: 0 }];
    let lastAi = 0;
    let lastBj = 0;
    for (let i = 1; i < m - 1; i++) {
      if (i - lastAi < 250) continue;
      const key = `${a[i]}\0${a[i + 1]}`;
      const hits = bigramPos.get(key);
      if (!hits || hits.length !== 1) continue;
      const bj = hits[0];
      // Reject stray anchors that jump wildly off the expected position diagonal.
      const ratioDiff = Math.abs(i / m - bj / n);
      const maxStepB = (i - lastAi) * 2.5 + 120;
      if (bj > lastBj && ratioDiff <= 0.18 && bj - lastBj <= maxStepB) {
        anchors.push({ ai: i, bj });
        lastAi = i;
        lastBj = bj;
      }
    }
    anchors.push({ ai: m, bj: n });

    for (let k = 0; k < anchors.length - 1; k++) {
      const a0 = anchors[k].ai;
      const a1 = anchors[k + 1].ai;
      const b0 = anchors[k].bj;
      const b1 = anchors[k + 1].bj;
      if (a1 <= a0 || b1 <= b0) continue;
      // If a segment between anchors is still huge, subdivide proportionally
      // and guarantee both dimensions shrink so recursion always terminates.
      const lenA = a1 - a0;
      const lenB = b1 - b0;
      if (lenA * lenB > 4_000_000) {
        if (lenA <= 1) {
          let bestJ = b0;
          let bestSim = -1;
          for (let j = b0; j < b1; j++) {
            const sim = tokenSimilarity(a[a0], b[j].norm);
            if (sim > bestSim) {
              bestSim = sim;
              bestJ = j;
            }
          }
          if (bestSim >= 0.45) matchOf[a0] = bestJ;
          continue;
        }
        const stepA = Math.max(1, Math.min(400, Math.floor(lenA / 2)));
        for (let s0 = a0; s0 < a1; s0 += stepA) {
          const s1 = Math.min(a1, s0 + stepA);
          const ratio0 = (s0 - a0) / lenA;
          const ratio1 = (s1 - a0) / lenA;
          const maxB = Math.max(100, Math.floor(3_500_000 / Math.max(1, s1 - s0)));
          let sb0 = Math.max(b0, b0 + Math.floor(ratio0 * lenB) - 80);
          let sb1 = Math.min(b1, b0 + Math.ceil(ratio1 * lenB) + 80);
          if (sb1 - sb0 > maxB) {
            const mid = Math.floor((sb0 + sb1) / 2);
            sb0 = Math.max(b0, mid - Math.floor(maxB / 2));
            sb1 = Math.min(b1, sb0 + maxB);
          }
          const sub = alignTokenSequences(a.slice(s0, s1), b.slice(sb0, sb1));
          for (let x = 0; x < sub.length; x++) {
            if (sub[x] !== -1) matchOf[s0 + x] = sb0 + sub[x];
          }
        }
      } else {
        const sub = alignTokenSequences(a.slice(a0, a1), b.slice(b0, b1));
        for (let x = 0; x < sub.length; x++) {
          if (sub[x] !== -1) matchOf[a0 + x] = b0 + sub[x];
        }
      }
    }
    return matchOf;
  }

  const GAP = -0.35;
  const cols = n + 1;
  const dp = new Float32Array((m + 1) * cols);
  // 0 = diag, 1 = up (skip a[i]), 2 = left (skip b[j])
  const dir = new Uint8Array((m + 1) * cols);

  for (let i = 1; i <= m; i++) {
    dp[i * cols] = i * GAP;
    dir[i * cols] = 1;
  }
  for (let j = 1; j <= n; j++) {
    dp[j] = j * GAP;
    dir[j] = 2;
  }

  for (let i = 1; i <= m; i++) {
    const ai = a[i - 1];
    const row = i * cols;
    const prevRow = (i - 1) * cols;
    for (let j = 1; j <= n; j++) {
      const sim = tokenSimilarity(ai, b[j - 1].norm);
      const subScore = sim >= 0.6 ? sim * 1.5 - 0.25 : -0.65;
      const diag = dp[prevRow + j - 1] + subScore;
      const up = dp[prevRow + j] + GAP;
      const left = dp[row + j - 1] + GAP;

      if (diag >= up && diag >= left) {
        dp[row + j] = diag;
        dir[row + j] = 0;
      } else if (up >= left) {
        dp[row + j] = up;
        dir[row + j] = 1;
      } else {
        dp[row + j] = left;
        dir[row + j] = 2;
      }
    }
  }

  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    const d = dir[i * cols + j];
    if (d === 0) {
      if (tokenSimilarity(a[i - 1], b[j - 1].norm) >= 0.58) {
        matchOf[i - 1] = j - 1;
      }
      i--;
      j--;
    } else if (d === 1) {
      i--;
    } else {
      j--;
    }
  }

  return matchOf;
}

/**
 * Align `.txt` transcript lines against Whisper word-level timestamps.
 * Preserves every line's exact text and interpolates any unmatched lines
 * smoothly between neighboring matched anchors.
 */
export function alignTranscriptToWords(
  lines: string[],
  words: TimedWord[],
  fallbackDurationSec = 0,
): SubtitleBlock[] {
  if (lines.length === 0) return [];

  const flatWords: FlatWord[] = [];
  for (const w of words) {
    const subs = tokenizeForAlignment(w.word);
    if (subs.length <= 1) {
      const norm = subs[0] ?? normalizeToken(w.word);
      if (norm) {
        flatWords.push({
          norm,
          start: Math.max(0, w.start),
          end: Math.max(w.start, w.end),
        });
      }
    } else {
      // Split multi-word Whisper tokens proportionally across their span.
      const totalChars = subs.reduce((s, t) => s + t.length, 0) || subs.length;
      const span = Math.max(0, w.end - w.start);
      let cursor = Math.max(0, w.start);
      for (const sub of subs) {
        const share = (sub.length / totalChars) * span;
        flatWords.push({ norm: sub, start: cursor, end: cursor + share });
        cursor += share;
      }
    }
  }

  const totalDuration = Math.max(
    fallbackDurationSec,
    flatWords.length > 0 ? flatWords[flatWords.length - 1].end : 0,
    lines.length * MIN_BLOCK_DURATION,
  );

  // If Whisper produced no recognizable words, distribute lines by character weight.
  if (flatWords.length === 0) {
    return distributeEvenly(lines, 0, totalDuration);
  }

  const lineTokens: string[][] = lines.map((line) => tokenizeForAlignment(line));
  const flatTokens: string[] = [];
  const lineRanges: Array<{ startIdx: number; endIdx: number }> = [];
  for (const toks of lineTokens) {
    const startIdx = flatTokens.length;
    flatTokens.push(...toks);
    lineRanges.push({ startIdx, endIdx: flatTokens.length });
  }

  const matchOf = alignTokenSequences(flatTokens, flatWords);

  // Determine raw [start, end] for each line that has at least one matched word.
  // Filter out stray outlier matches (e.g. a common word matching 30s away) by
  // keeping the cluster within 5s of the line's median matched word time.
  const bounds: Array<{ start: number; end: number } | null> = lineRanges.map(
    ({ startIdx, endIdx }) => {
      const matchedPairs: Array<{ tokIdx: number; wIdx: number }> = [];
      for (let k = startIdx; k < endIdx; k++) {
        const wIdx = matchOf[k];
        if (wIdx !== -1) matchedPairs.push({ tokIdx: k, wIdx });
      }
      if (matchedPairs.length === 0) return null;

      let filtered = matchedPairs;
      if (matchedPairs.length >= 3) {
        const midTime =
          flatWords[matchedPairs[Math.floor(matchedPairs.length / 2)].wIdx].start;
        const near = matchedPairs.filter(
          (p) => Math.abs(flatWords[p.wIdx].start - midTime) <= 8.0,
        );
        if (near.length > 0) filtered = near;
      }

      const firstPair = filtered[0];
      const lastPair = filtered[filtered.length - 1];
      let start = flatWords[firstPair.wIdx].start;
      let end = Math.max(
        start + MIN_BLOCK_DURATION,
        flatWords[lastPair.wIdx].end,
      );

      // Estimate speaking rate (sec per char) from matched span or ~0.07s/char (~14 chars/s).
      const matchedChars = flatTokens
        .slice(firstPair.tokIdx, lastPair.tokIdx + 1)
        .reduce((s, t) => s + t.length, 0);
      const secPerChar =
        matchedChars >= 6 && end > start
          ? Math.min(0.15, Math.max(0.04, (end - start) / matchedChars))
          : 0.07;

      // Pull start back for any unmatched leading tokens in this line
      // (skip if an earlier stray match was intentionally filtered out).
      if (firstPair.tokIdx > startIdx && firstPair === matchedPairs[0]) {
        const leadChars = flatTokens
          .slice(startIdx, firstPair.tokIdx)
          .reduce((s, t) => s + t.length, 0);
        const prevWordEnd =
          firstPair.wIdx > 0 ? flatWords[firstPair.wIdx - 1].end : 0;
        const estStart = start - leadChars * secPerChar;
        start = Math.max(0, prevWordEnd, estStart);
      }

      // Push end forward for any unmatched trailing tokens in this line.
      if (
        lastPair.tokIdx < endIdx - 1 &&
        lastPair === matchedPairs[matchedPairs.length - 1]
      ) {
        const tailChars = flatTokens
          .slice(lastPair.tokIdx + 1, endIdx)
          .reduce((s, t) => s + t.length, 0);
        const nextWordStart =
          lastPair.wIdx < flatWords.length - 1
            ? flatWords[lastPair.wIdx + 1].start
            : totalDuration;
        const estEnd = end + tailChars * secPerChar;
        end = Math.min(totalDuration, Math.max(end, nextWordStart), estEnd);
      }

      end = Math.max(start + MIN_BLOCK_DURATION, end);
      return { start, end };
    },
  );

  // Interpolate runs of unmatched lines between surrounding matched anchors.
  let idx = 0;
  while (idx < lines.length) {
    if (bounds[idx] !== null) {
      idx++;
      continue;
    }
    const runStart = idx;
    while (idx < lines.length && bounds[idx] === null) idx++;
    const runEnd = idx;

    const prevEnd = runStart > 0 ? bounds[runStart - 1]!.end : 0;
    const nextStart =
      runEnd < lines.length
        ? Math.max(prevEnd + (runEnd - runStart) * MIN_BLOCK_DURATION, bounds[runEnd]!.start)
        : Math.max(prevEnd + (runEnd - runStart) * MIN_BLOCK_DURATION, totalDuration);

    const runLines = lines.slice(runStart, runEnd);
    const totalChars = runLines.reduce((s, l) => s + Math.max(1, l.length), 0);
    const span = Math.max(MIN_BLOCK_DURATION * runLines.length, nextStart - prevEnd);
    let cursor = prevEnd;
    for (let k = 0; k < runLines.length; k++) {
      const share = (Math.max(1, runLines[k].length) / totalChars) * span;
      const start = cursor;
      const end = Math.max(start + MIN_BLOCK_DURATION, cursor + share);
      bounds[runStart + k] = { start, end };
      cursor = end;
    }
  }

  const rawSegments = lines.map((text, i) => ({
    start: Math.round(bounds[i]!.start * 1000) / 1000,
    end: Math.round(bounds[i]!.end * 1000) / 1000,
    text,
  }));

  return segmentsToBlocks(rawSegments);
}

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

/**
 * Fallback alignment when a Whisper endpoint returns only segment-level
 * timestamps without `words`. Expands each segment into proportional
 * pseudo-words and runs `alignTranscriptToWords`.
 */
export function alignTranscriptToSegments(
  lines: string[],
  segments: TimedSegment[],
  fallbackDurationSec = 0,
): SubtitleBlock[] {
  const pseudoWords: TimedWord[] = [];
  for (const seg of segments) {
    const toks = tokenizeForAlignment(seg.text);
    if (toks.length === 0) continue;
    const totalChars = toks.reduce((s, t) => s + t.length, 0) || toks.length;
    const span = Math.max(MIN_BLOCK_DURATION, seg.end - seg.start);
    let cursor = Math.max(0, seg.start);
    for (const tok of toks) {
      const share = (tok.length / totalChars) * span;
      pseudoWords.push({ word: tok, start: cursor, end: cursor + share });
      cursor += share;
    }
  }
  const segEnd = segments.length > 0 ? segments[segments.length - 1].end : 0;
  return alignTranscriptToWords(
    lines,
    pseudoWords,
    Math.max(fallbackDurationSec, segEnd),
  );
}

function distributeEvenly(
  lines: string[],
  startSec: number,
  endSec: number,
): SubtitleBlock[] {
  const totalChars = lines.reduce((s, l) => s + Math.max(1, l.length), 0);
  const span = Math.max(lines.length * MIN_BLOCK_DURATION, endSec - startSec);
  let cursor = startSec;
  const raw = lines.map((text) => {
    const share = (Math.max(1, text.length) / totalChars) * span;
    const start = Math.round(cursor * 1000) / 1000;
    const end = Math.round(Math.max(start + MIN_BLOCK_DURATION, cursor + share) * 1000) / 1000;
    cursor += share;
    return { start, end, text };
  });
  return segmentsToBlocks(raw);
}
