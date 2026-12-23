import { describe, expect, it } from "vitest";
import {
  alignTranscriptToSegments,
  alignTranscriptToWords,
  applyAlignEndTiming,
  checkSyncQuality,
  extendBlocksToNextStart,
  formatTranscriptLines,
  mergeShortBlocksWithNext,
  parseTranscriptLines,
  setBlockGapBeforeNext,
  splitLineToCues,
  tokenizeForAlignment,
} from "./align";
import type { TimedSegment, TimedWord } from "./types";

describe("parseTranscriptLines", () => {
  it("trims lines and drops empty lines while preserving exact text", () => {
    const raw = "\r\n  Hello world! \r\n\r\n   Second line.  \n\n";
    expect(parseTranscriptLines(raw)).toEqual(["Hello world!", "Second line."]);
  });

  it("splits long Thai paragraphs into subtitle cues when maxCharsPerCue is set", () => {
    const longThai =
      "วันนี้มีเคสสตั๊ดดี้ที่น่าสนใจมากเลยนะจ๊ะ อยากจะเล่าให้ฟังกันตั้งแต่ต้นจนจบเลยทีเดียว";
    const cues = splitLineToCues(longThai, 35);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues.every((c) => c.length <= 45)).toBe(true);
    expect(cues.join(" ").replace(/\s+/g, "")).toBe(
      longThai.replace(/\s+/g, ""),
    );
  });

  it("keeps short parentheticals like (๓ หน) intact when splitting at maxChars = 42", () => {
    const line = "นโม ตสฺส ภควโต อรหโต สมฺมาสมฺพุทฺธสฺสฯ (๓ หน)";
    const cues = splitLineToCues(line, 42);
    expect(cues.some((c) => c.includes("(๓ หน)"))).toBe(true);
    expect(cues.some((c) => c.includes("(๓") && !c.includes("หน)"))).toBe(false);
    expect(cues.every((c) => c.length >= 6)).toBe(true);
    expect(cues.join(" ").replace(/\s+/g, "")).toBe(line.replace(/\s+/g, ""));
  });

  it("does not leave tiny orphan fragments (< 6 chars) at the end of continuous Thai lines", () => {
    const longThai =
      "การฝึกสติในชีวิตประจำวันช่วยให้จิตใจสงบและมองเห็นความจริงได้ชัดเจนยิ่งขึ้นเสมอ";
    const cues = splitLineToCues(longThai, 36);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues[cues.length - 1].length).toBeGreaterThanOrEqual(6);
    expect(cues.join(" ").replace(/\s+/g, "")).toBe(
      longThai.replace(/\s+/g, ""),
    );
  });

  it("still splits oversized parentheticals longer than maxChars without hanging", () => {
    const line =
      "คำนำ (ข้อความในวงเล็บที่ยาวมากๆ เกินขีดจำกัดต่อบรรทัดไปเยอะเลยเพื่อให้ทดสอบว่าไม่ค้างและไม่วนลูป) จบท้าย";
    const cues = splitLineToCues(line, 32);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues.every((c) => c.length <= 42)).toBe(true);
    expect(cues.join(" ").replace(/\s+/g, "")).toBe(line.replace(/\s+/g, ""));
  });

  it("returns the line unchanged when maxChars <= 0 or line fits within maxChars", () => {
    const line = "ข้อความสั้นๆ (๓ หน)";
    expect(splitLineToCues(line, 0)).toEqual([line]);
    expect(splitLineToCues(line, -5)).toEqual([line]);
    expect(splitLineToCues(line, line.length)).toEqual([line]);
  });
});

describe("tokenizeForAlignment", () => {
  it("tokenizes English and Thai text", () => {
    expect(tokenizeForAlignment("Hello, world!")).toEqual(["hello", "world"]);
    const th = tokenizeForAlignment("สวัสดีครับทุกคน");
    expect(th.length).toBeGreaterThanOrEqual(2);
  });
});

describe("alignTranscriptToWords", () => {
  it("aligns English transcript lines to word timestamps", () => {
    const lines = ["Hello world", "This is a test", "Goodbye now"];
    const words: TimedWord[] = [
      { word: "Hello", start: 0.5, end: 0.9 },
      { word: "world", start: 0.95, end: 1.4 },
      { word: "This", start: 2.0, end: 2.3 },
      { word: "is", start: 2.35, end: 2.5 },
      { word: "a", start: 2.55, end: 2.65 },
      { word: "test", start: 2.7, end: 3.2 },
      { word: "Goodbye", start: 4.0, end: 4.5 },
      { word: "now", start: 4.55, end: 5.0 },
    ];

    const blocks = alignTranscriptToWords(lines, words, 6.0);
    expect(blocks).toHaveLength(3);
    expect(blocks[0].text).toBe("Hello world");
    expect(blocks[0].start).toBeCloseTo(0.5, 2);
    expect(blocks[0].end).toBeCloseTo(1.4, 2);

    expect(blocks[1].text).toBe("This is a test");
    expect(blocks[1].start).toBeCloseTo(2.0, 2);
    expect(blocks[1].end).toBeCloseTo(3.2, 2);

    expect(blocks[2].text).toBe("Goodbye now");
    expect(blocks[2].start).toBeCloseTo(4.0, 2);
    expect(blocks[2].end).toBeCloseTo(5.0, 2);
  });

  it("ignores a stray far-away word match so it does not stretch the line", () => {
    const lines = ["one two three four"];
    const words: TimedWord[] = [
      { word: "one", start: 1.0, end: 1.2 },
      { word: "two", start: 20.0, end: 20.3 },
      { word: "three", start: 20.4, end: 20.7 },
      { word: "four", start: 20.8, end: 21.1 },
    ];
    const blocks = alignTranscriptToWords(lines, words, 25.0);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].start).toBeCloseTo(20.0, 2);
    expect(blocks[0].end).toBeCloseTo(21.1, 2);
  });

  it("interpolates an unmatched line between matched anchors without overlap", () => {
    const lines = ["First line", "Unmatched middle line", "Last line"];
    const words: TimedWord[] = [
      { word: "First", start: 0.0, end: 0.5 },
      { word: "line", start: 0.5, end: 1.0 },
      { word: "Last", start: 4.0, end: 4.5 },
      { word: "line", start: 4.5, end: 5.0 },
    ];

    const blocks = alignTranscriptToWords(lines, words, 5.5);
    expect(blocks).toHaveLength(3);
    expect(blocks[0].end).toBeLessThanOrEqual(blocks[1].start);
    expect(blocks[1].start).toBeGreaterThanOrEqual(1.0);
    expect(blocks[1].end).toBeLessThanOrEqual(4.0);
    expect(blocks[2].start).toBeCloseTo(4.0, 2);
  });

  it("falls back to even distribution when Whisper returns no words", () => {
    const lines = ["Line one", "Line two"];
    const blocks = alignTranscriptToWords(lines, [], 10.0);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].start).toBe(0);
    expect(blocks[0].end).toBeCloseTo(5.0, 1);
    expect(blocks[1].start).toBeCloseTo(5.0, 1);
    expect(blocks[1].end).toBeCloseTo(10.0, 1);
  });
});

describe("alignTranscriptToSegments", () => {
  it("aligns lines when only segment-level timestamps are available", () => {
    const lines = ["Welcome to the show", "Let us begin"];
    const segments: TimedSegment[] = [
      { text: "Welcome to the show.", start: 1.0, end: 3.0 },
      { text: "Let us begin.", start: 3.5, end: 5.0 },
    ];
    const blocks = alignTranscriptToSegments(lines, segments, 6.0);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].start).toBeGreaterThanOrEqual(1.0);
    expect(blocks[0].end).toBeLessThanOrEqual(blocks[1].start);
    expect(blocks[1].end).toBeLessThanOrEqual(5.1);
  });
});

describe("extendBlocksToNextStart", () => {
  it("extends each cue end to 0.1s before the next cue start without shrinking close cues", () => {
    const blocks = extendBlocksToNextStart(
      [
        { id: "1", start: 59.4, end: 67.4, text: "First" },
        { id: "2", start: 69.5, end: 69.8, text: "Second" },
        { id: "3", start: 69.85, end: 71.0, text: "Third" },
      ],
      0.1,
    );
    expect(blocks[0].end).toBeCloseTo(69.4, 3);
    expect(blocks[1].end).toBeCloseTo(69.8, 3);
    expect(blocks[2].end).toBeCloseTo(71.0, 3);
  });
});

describe("long audio alignment stability", () => {
  it("handles huge unmatched spans (m*n > 4_000_000) without stack overflow", () => {
    const lines = Array.from({ length: 140 }, () => "ธรรมะ สติ สมาธิ ปัญญา บุญ");
    const words: TimedWord[] = Array.from({ length: 6500 }, (_, i) => ({
      word: "ธรรมะ",
      start: i * 0.8,
      end: i * 0.8 + 0.5,
    }));
    const blocks = alignTranscriptToWords(lines, words, 5400);
    expect(blocks).toHaveLength(140);
    expect(blocks[0].start).toBeGreaterThanOrEqual(0);
    expect(blocks[blocks.length - 1].end).toBeGreaterThan(0);
  });
});

describe("setBlockGapBeforeNext & checkSyncQuality", () => {
  it("caps end-time extension when maxExtendSec is provided", () => {
    const blocks = [
      { id: "1", start: 0.7, end: 3.2, text: "คุณพ่อคุณแม่ของลูก" },
      { id: "2", start: 4.6, end: 7.4, text: "เป็นชาวจีนที่เกิดในเมืองไทย" },
    ];
    const out = setBlockGapBeforeNext(blocks, 0.4, 0.25);
    expect(out[0].end).toBe(3.45);
    expect(out[1].end).toBe(7.4);
  });

  it("mergeShortBlocksWithNext merges consecutive blocks whose gap is <= 0.21s without splitting Thai words", () => {
    const blocks = [
      { id: "1", start: 36.254, end: 39.156, text: "นี่นะจ๊ะแต่ละวัดก็ต้องการทั้งกำลังใจและกำลัง" },
      { id: "2", start: 39.196, end: 41.998, text: "ปัจจัยงั้น" }, // gap = 0.04s -> merge
      { id: "3", start: 42.208, end: 46.481, text: "ต่อเลย" }, // gap = 0.21s -> merge (<= 0.21s)
      { id: "4", start: 46.701, end: 48.0, text: "แยกท่อน" }, // gap = 0.22s -> keep
    ];
    const out = mergeShortBlocksWithNext(blocks, 0.21);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      start: 36.254,
      end: 46.481,
      text: "นี่นะจ๊ะแต่ละวัดก็ต้องการทั้งกำลังใจและกำลังปัจจัยงั้นต่อเลย",
    });
    expect(out[1]).toMatchObject({ start: 46.701, end: 48.0, text: "แยกท่อน" });
  });

  it("mergeShortBlocksWithNext chains multiple consecutive <= 0.21s gaps into one block", () => {
    const blocks = [
      { id: "1", start: 1.0, end: 2.0, text: "จ้ะ2เตรียมตัวภาย" },
      { id: "2", start: 2.02, end: 3.0, text: "ในแค่เนี้ย" }, // gap = 0.02s
      { id: "3", start: 3.21, end: 4.0, text: "นะจ๊ะ" }, // gap = 0.21s -> merge
    ];
    const out = mergeShortBlocksWithNext(blocks, 0.21);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      start: 1.0,
      end: 4.0,
      text: "จ้ะ2เตรียมตัวภายในแค่เนี้ยนะจ๊ะ",
    });
  });

  it("applyAlignEndTiming extends > 0.4s gaps and normalizes 0.22..0.39s gaps to 0.40s when extendToNext is true", () => {
    const blocks = [
      { id: "1", start: 0.5, end: 1.8, text: "ท่อนแรก" }, // gap 2.2s -> extend to 3.6 (0.40s)
      { id: "2", start: 4.0, end: 5.2, text: "ท่อนสอง" }, // gap 0.20s (<= 0.21s) -> keep 5.2
      { id: "3", start: 5.4, end: 6.5, text: "ท่อนสาม" }, // gap 0.30s (0.22..0.39s) -> normalize to 6.4 (0.40s)
      { id: "4", start: 6.8, end: 8.0, text: "ท่อนสี่" }, // last block unchanged
    ];
    const out = applyAlignEndTiming(blocks, true, 0.4);
    expect(out[0].end).toBe(3.6);
    expect(out[0].end).toBeLessThanOrEqual(out[1].start);
    // Gap between block 2 (5.2) and block 3 (5.4) is 0.20s (<= 0.21s), so keep 5.2
    expect(out[1].end).toBe(5.2);
    // Gap between block 3 (6.5) and block 4 (6.8) is 0.30s (in 0.22..0.39s), so normalize to 6.4 (0.40s gap)
    expect(out[2].end).toBe(6.4);
    expect(out[2].end).toBeLessThanOrEqual(out[3].start);
    // Last block is unchanged
    expect(out[3].end).toBe(8.0);
  });

  it("applyAlignEndTiming keeps exact speech-aligned end times when extendToNext is false", () => {
    const blocks = [
      { id: "1", start: 0.5, end: 1.8, text: "ท่อนแรก" },
      { id: "2", start: 4.0, end: 5.2, text: "ท่อนสอง" },
    ];
    const out = applyAlignEndTiming(blocks, false, 0.4);
    expect(out).toEqual(blocks);
  });

  it("flags anomalous speaking rates in checkSyncQuality", () => {
    const okBlocks = [
      { id: "1", start: 0, end: 2.5, text: "คุณพ่อคุณแม่ของลูก" },
    ];
    expect(checkSyncQuality(okBlocks).ok).toBe(true);

    const badBlocks = [
      { id: "1", start: 10.0, end: 10.2, text: "ข้อความยาวมากแต่เวลาสั้นผิดปกติสุดๆ" },
    ];
    const report = checkSyncQuality(badBlocks);
    expect(report.ok).toBe(false);
    expect(report.suspectIndices).toEqual([1]);
  });
});

describe("formatTranscriptLines", () => {
  it("collapses repeated spaces, removes blank lines, and wraps long lines", () => {
    const raw = "  hello    world  \n\n  this is a long sentence that should be wrapped nicely at around thirty characters  ";
    const formatted = formatTranscriptLines(raw, 30);
    const lines = formatted.split("\n");
    expect(lines[0]).toBe("hello world");
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) {
      expect(l).not.toMatch(/  +/);
      expect(l.length).toBeLessThanOrEqual(35);
    }
  });
});
