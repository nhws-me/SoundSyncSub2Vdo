import { segmentsToBlocks } from "../audio/merge";
import { MIN_BLOCK_DURATION } from "../blocks/ops";
import type { SubtitleBlock } from "../blocks/types";
import { normalizeToken, tokenizeForAlignment } from "./cues";
import type { TimedSegment, TimedWord } from "./types";

export {
  formatTranscriptLines,
  normalizeToken,
  parseTranscriptLines,
  splitLineToCues,
  tokenizeForAlignment,
} from "./cues";
export {
  applyAlignEndTiming,
  checkSyncQuality,
  extendBlocksToNextStart,
  mergeShortBlocksWithNext,
  setBlockGapBeforeNext,
  type SyncQualityReport,
} from "./timing";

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
  // keeping the cluster within 8s of the line's median matched word time.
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
