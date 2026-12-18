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
    expect(res.gapLong).toBe(0);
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
    expect(res.gapLong).toBe(0);
  });

  it("flags blocks with gap to next block > 0.5s as gap-long", () => {
    const blocks = [
      mk("1", 0, 2.0, "ท่อนแรก"),
      mk("2", 2.4, 4.0, "ห่างจากท่อนแรก 0.40 วิ"),
      mk("3", 4.5, 6.0, "ห่างจากท่อน 2 พอดี 0.50 วิ"),
      mk("4", 6.51, 8.0, "ห่างจากท่อน 3 เกิน 0.50 วิ (0.51)"),
      mk("5", 9.2, 10.5, "ท่อนสุดท้าย"),
    ];
    const res = analyzeBlocksQc(blocks);
    expect(res.issuesById["1"]).toBeUndefined(); // 0.40s <= 0.50s
    expect(res.issuesById["2"]).toBeUndefined(); // 0.50s <= 0.50s
    expect(res.issuesById["3"]).toEqual(["gap-long"]); // 0.51s > 0.50s
    expect(res.issuesById["4"]).toEqual(["gap-long"]); // 1.20s > 0.50s
    expect(res.issuesById["5"]).toBeUndefined(); // last block has no next block
    expect(res.gapLong).toBe(2);
    expect(res.totalWithIssues).toBe(2);
  });

  it("never flags 0.40s or 0.50s gaps even with floating-point representation", () => {
    const blocks = [
      mk("a", 1.0, 1.4, "ท่อน A"),
      mk("b", 1.8, 2.2, "ห่างจาก A = 0.40 วิ (floating point)"),
      mk("c", 2.7, 3.5, "ห่างจาก B = 0.50 วิ (floating point)"),
      mk("d", 4.01, 5.0, "ห่างจาก C = 0.51 วิ"),
    ];
    const res = analyzeBlocksQc(blocks);
    expect(res.issuesById["a"]).toBeUndefined();
    expect(res.issuesById["b"]).toBeUndefined();
    expect(res.issuesById["c"]).toEqual(["gap-long"]);
    expect(res.issuesById["d"]).toBeUndefined();
    expect(res.gapLong).toBe(1);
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
