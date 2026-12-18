import { describe, expect, it } from "vitest";
import { analyzeBlocksQc } from "./qc";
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
