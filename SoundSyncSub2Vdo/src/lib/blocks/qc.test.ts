import { describe, expect, it } from "vitest";
import {
  analyzeBlocksQc,
  autoSplitLongBlocks,
  autoSplitLongDurationBlocks,
  DEFAULT_QC_MAX_DURATION_SEC,
  DEFAULT_SPLIT_GAP_SEC,
  splitBlockByMaxDuration,
} from "./qc";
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
    expect(res.tooLongDuration).toBe(0);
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

describe("too-long-duration QC and splitBlockByMaxDuration", () => {
  it("flags blocks with duration > 20s as too-long-duration and ignores <= 20.0s", () => {
    const blocks = [
      mk("1", 0, 20.0, "พอดี 20 วินาที"),
      mk("2", 20.0, 40.01, "เกิน 20 วินาทีนิดเดียว"),
      mk("3", 40.2, 85.2, "ยาว 45 วินาที"),
    ];
    const res = analyzeBlocksQc(blocks);
    expect(res.issuesById["1"]).toBeUndefined();
    expect(res.issuesById["2"]).toContain("too-long-duration");
    expect(res.issuesById["3"]).toContain("too-long-duration");
    expect(res.tooLongDuration).toBe(2);
    expect(res.totalWithIssues).toBe(2);
  });

  it("splits a 45s block into 3 chunks <= 20s, distributes time, and clears translations", () => {
    const blocks: SubtitleBlock[] = [
      mk("prev", 0, 5, "ท่อนก่อนหน้า"),
      {
        id: "long",
        start: 5,
        end: 50,
        text: "First part of the sermon talk second part of the sermon talk third part of the sermon talk",
        translations: { en: "Old translation" },
      },
      mk("next", 50.2, 55, "ท่อนถัดไป"),
    ];

    const { blocks: next, splitParts } = splitBlockByMaxDuration(
      blocks,
      "long",
      DEFAULT_QC_MAX_DURATION_SEC,
    );

    expect(splitParts).toBe(3);
    expect(next).toHaveLength(5);
    expect(next[0]).toEqual(blocks[0]);
    expect(next[4]).toEqual(blocks[2]);

    const chunks = next.slice(1, 4);
    expect(chunks[0].id).toBe("long");
    expect(chunks[0].start).toBe(5);
    expect(chunks[2].end).toBe(50);

    for (let i = 0; i < chunks.length; i++) {
      const dur = Math.round((chunks[i].end - chunks[i].start) * 1000) / 1000;
      expect(dur).toBeLessThanOrEqual(20);
      expect(dur).toBeGreaterThan(0);
      expect(chunks[i].translations).toBeUndefined();
      if (i > 0) {
        const gap = Math.round((chunks[i].start - chunks[i - 1].end) * 1000) / 1000;
        expect(gap).toBe(DEFAULT_SPLIT_GAP_SEC);
      }
    }

    expect(chunks.map((c) => c.text).join(" ")).toBe(blocks[1].text);
    const qcAfter = analyzeBlocksQc(next);
    expect(qcAfter.tooLongDuration).toBe(0);
    expect(qcAfter.gapLong).toBe(0);
  });

  it("splits continuous Thai text without spaces at Thai word boundaries into <= 20s chunks with 0.40s gap", () => {
    const thaiWords = [
      "การฝึกสติ",
      "ในชีวิตประจำวัน",
      "ช่วยให้จิตใจ",
      "สงบเย็น",
      "และมีปัญญา",
      "รู้เท่าทันอารมณ์",
    ];
    const continuousThai = thaiWords.join("");
    const blocks: SubtitleBlock[] = [mk("th-long", 10, 55, continuousThai)];

    const { blocks: next, splitParts } = splitBlockByMaxDuration(blocks, "th-long", 20);

    expect(splitParts).toBe(3);
    expect(next).toHaveLength(3);
    expect(next.map((c) => c.text).join("")).toBe(continuousThai);

    for (let i = 0; i < next.length; i++) {
      const dur = Math.round((next[i].end - next[i].start) * 1000) / 1000;
      expect(dur).toBeLessThanOrEqual(20);
      expect(next[i].text.length).toBeGreaterThan(0);
      if (i > 0) {
        const gap = Math.round((next[i].start - next[i - 1].end) * 1000) / 1000;
        expect(gap).toBe(0.4);
      }
    }

    // Every boundary between chunks should align with a Thai word boundary from Intl.Segmenter.
    const segmenter = new Intl.Segmenter("th", { granularity: "word" });
    const validBoundaries = new Set<number>();
    for (const seg of segmenter.segment(continuousThai)) {
      validBoundaries.add(seg.index);
      validBoundaries.add(seg.index + seg.segment.length);
    }
    let offset = 0;
    for (let i = 0; i < next.length - 1; i++) {
      offset += next[i].text.length;
      expect(validBoundaries.has(offset)).toBe(true);
    }
  });

  it("does not split blocks with duration <= 20s", () => {
    const blocks: SubtitleBlock[] = [
      mk("ok-exact", 0, 20, "ท่อนนี้ยาวพอดี 20 วินาที"),
      mk("ok-short", 20, 32.5, "ท่อนนี้ยาว 12.5 วินาที"),
    ];

    const resExact = splitBlockByMaxDuration(blocks, "ok-exact", 20);
    expect(resExact.splitParts).toBe(0);
    expect(resExact.blocks).toBe(blocks);

    const resShort = splitBlockByMaxDuration(blocks, "ok-short", 20);
    expect(resShort.splitParts).toBe(0);
    expect(resShort.blocks).toBe(blocks);
  });

  it("guarantees every chunk stays <= 20s even for exact 40s blocks with uneven text", () => {
    const blocks: SubtitleBlock[] = [
      mk("forty", 0, 40, "Short intro then a much longer second clause with many words"),
    ];
    const { blocks: next, splitParts } = splitBlockByMaxDuration(blocks, "forty", 20);
    expect(splitParts).toBe(2);
    for (const chunk of next) {
      const dur = Math.round((chunk.end - chunk.start) * 1000) / 1000;
      expect(dur).toBeLessThanOrEqual(20);
    }
    expect(analyzeBlocksQc(next).tooLongDuration).toBe(0);
  });

  it("autoSplitLongDurationBlocks splits all > 20s blocks with 0.40s gap and leaves short blocks intact", () => {
    const blocks: SubtitleBlock[] = [
      mk("ok-1", 0, 10, "ท่อนสั้นปกติ"),
      mk("long-1", 10.4, 55.4, "ท่อนยาวหนึ่ง พูดต่อเนื่องยาวนานมาก เพื่อทดสอบการหั่นอัตโนมัติ"),
      mk("ok-2", 55.8, 70, "ท่อนสั้นสอง"),
      mk("long-2", 70.4, 96.4, "ท่อนยาวสอง ยาวเกินยี่สิบวินาที ต้องหั่นเป็นสองท่อน"),
    ];

    const { blocks: next, splitCount, createdParts } = autoSplitLongDurationBlocks(blocks);
    expect(splitCount).toBe(2);
    expect(createdParts).toBe(5); // 3 + 2
    expect(next).toHaveLength(7); // 1 + 3 + 1 + 2
    expect(next[0]).toEqual(blocks[0]);
    expect(next[4]).toEqual(blocks[2]);

    // Check 0.40s gap inside first split group (indices 1, 2, 3)
    expect(Math.round((next[2].start - next[1].end) * 1000) / 1000).toBe(0.4);
    expect(Math.round((next[3].start - next[2].end) * 1000) / 1000).toBe(0.4);
    expect(next[3].end).toBe(55.4);

    // Check 0.40s gap inside second split group (indices 5, 6)
    expect(Math.round((next[6].start - next[5].end) * 1000) / 1000).toBe(0.4);
    expect(next[6].end).toBe(96.4);

    const qcAfter = analyzeBlocksQc(next);
    expect(qcAfter.tooLongDuration).toBe(0);
    expect(qcAfter.gapLong).toBe(0);
  });
});
