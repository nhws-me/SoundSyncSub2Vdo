import { describe, expect, it } from "vitest";
import { analyzeBlocksQc, autoSplitLongBlocks } from "./qc";
import type { SubtitleBlock } from "./types";

const mk = (id: string, start: number, end: number, text: string): SubtitleBlock => ({
  id,
  start,
  end,
  text,
});

describe("analyzeBlocksQc", () => {
  it("reports no issues for clean blocks", () => {
    const blocks = [
      mk("1", 0, 2, "สวัสดีครับ"),
      mk("2", 2, 4.5, "วันนี้เราจะมาเรียนรู้เรื่องใหม่"),
    ];
    const res = analyzeBlocksQc(blocks);
    expect(res.totalWithIssues).toBe(0);
    expect(res.tooLong).toBe(0);
    expect(res.tooShort).toBe(0);
    expect(res.overlap).toBe(0);
  });

  it("flags too-long, too-short, and overlapping blocks", () => {
    const longText = "ก".repeat(85);
    const blocks = [
      mk("1", 0, 2, longText),
      mk("2", 1.5, 1.8, "สั้นมาก"),
      mk("3", 2.0, 4.0, "ปกติ"),
    ];
    const res = analyzeBlocksQc(blocks);
    expect(res.issuesById["1"]).toEqual(["too-long", "overlap"]);
    expect(res.issuesById["2"]).toEqual(["too-short", "overlap"]);
    expect(res.issuesById["3"]).toBeUndefined();
    expect(res.totalWithIssues).toBe(2);
    expect(res.tooLong).toBe(1);
    expect(res.tooShort).toBe(1);
    expect(res.overlap).toBe(2);
  });
});

describe("autoSplitLongBlocks", () => {
  it("splits long blocks at whitespace near midpoint and distributes time", () => {
    const blocks: SubtitleBlock[] = [
      {
        id: "a",
        start: 0,
        end: 6,
        text: "This is a fairly long subtitle line that should definitely be split into two halves",
        translations: { th: "แปลเดิม" },
      },
      {
        id: "b",
        start: 6,
        end: 8,
        text: "Short line",
      },
    ];
    const { blocks: next, splitCount } = autoSplitLongBlocks(blocks, 50);
    expect(splitCount).toBe(1);
    expect(next).toHaveLength(3);
    expect(next[0].start).toBe(0);
    expect(next[0].end).toBe(next[1].start);
    expect(next[1].end).toBe(6);
    expect(next[0].translations).toBeUndefined();
    expect(next[1].translations).toBeUndefined();
    expect(`${next[0].text} ${next[1].text}`).toBe(blocks[0].text);
    expect(next[2]).toEqual(blocks[1]);
  });

  it("falls back to midpoint for continuous text without spaces", () => {
    const blocks: SubtitleBlock[] = [
      { id: "c", start: 1, end: 5, text: "ก".repeat(90) },
    ];
    const { blocks: next, splitCount } = autoSplitLongBlocks(blocks, 80);
    expect(splitCount).toBe(1);
    expect(next).toHaveLength(2);
    expect(next[0].text.length).toBe(45);
    expect(next[1].text.length).toBe(45);
    expect(next[0].end).toBe(3);
    expect(next[1].start).toBe(3);
  });
});
