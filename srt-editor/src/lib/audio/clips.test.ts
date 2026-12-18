import { describe, expect, it } from "vitest";
import {
  buildClipRanges,
  buildMergedSubtitles,
  calculateTotalClipDuration,
  deriveMergedSrtPath,
  formatClipDurationSummary,
} from "./clips";
import type { SubtitleBlock } from "../blocks/types";

const sampleBlocks: SubtitleBlock[] = [
  { id: "a", start: 0.2, end: 2.0, text: "First" },
  { id: "b", start: 3.0, end: 5.0, text: "Second" },
  { id: "c", start: 6.0, end: 8.5, text: "Third" },
];

describe("buildClipRanges", () => {
  it("uses only selected blocks when selectedIds is non-empty", () => {
    const ranges = buildClipRanges(sampleBlocks, ["a", "c"], 0.5, 0.5, 8.7);
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({ index: 1, startSec: 0, endSec: 2.5 });
    expect(ranges[1]).toMatchObject({ index: 2, startSec: 5.5, endSec: 8.7 });
  });

  it("uses all blocks when selectedIds is empty", () => {
    const ranges = buildClipRanges(sampleBlocks, [], 0, 0);
    expect(ranges).toHaveLength(3);
    expect(ranges[1].startSec).toBe(3.0);
    expect(ranges[1].endSec).toBe(5.0);
  });
});

describe("buildMergedSubtitles", () => {
  it("shifts selected blocks to match merged clip timeline", () => {
    const shifted = buildMergedSubtitles(sampleBlocks, ["a", "c"], 0.1, 0.2);
    expect(shifted).toHaveLength(2);
    // Block a: [0.2, 2.0] with pad (0.1, 0.2) -> clip [0.1, 2.2] (dur 2.1) -> cue [0.1, 1.9]
    expect(shifted[0]).toMatchObject({ id: "a", start: 0.1, end: 1.9, text: "First" });
    // Block c: [6.0, 8.5] with pad (0.1, 0.2) -> clip [5.9, 8.7] (dur 2.8) -> cue [2.2, 4.7]
    expect(shifted[1]).toMatchObject({ id: "c", start: 2.2, end: 4.7, text: "Third" });
  });
});

describe("calculateTotalClipDuration & formatClipDurationSummary", () => {
  it("sums durations of selected blocks with padding", () => {
    const total = calculateTotalClipDuration(sampleBlocks, ["a", "c"], 0.1, 0.2);
    // a: 2.1s, c: 2.8s -> 4.9s
    expect(total).toBeCloseTo(4.9, 2);
  });

  it("formats seconds as M:SS and H:MM:SS", () => {
    expect(formatClipDurationSummary(0)).toBe("0:00");
    expect(formatClipDurationSummary(45.4)).toBe("0:45");
    expect(formatClipDurationSummary(125)).toBe("2:05");
    expect(formatClipDurationSummary(3665)).toBe("1:01:05");
  });
});

describe("deriveMergedSrtPath", () => {
  it("replaces extension of the merged audio file", () => {
    expect(
      deriveMergedSrtPath(
        ["C:\\out\\ep1_clip_001.mp3", "C:\\out\\ep1_merged.mp3"],
        "C:\\out",
        "ep1",
      ),
    ).toBe("C:\\out\\ep1_merged.srt");
  });

  it("falls back to outDir + baseName when no merged file is listed", () => {
    expect(deriveMergedSrtPath([], "/tmp/out/", "talk:01")).toBe(
      "/tmp/out/talk_01_merged.srt",
    );
  });
});
