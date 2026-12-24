import { describe, expect, it } from "vitest";
import { blocksToParagraphs, blocksToText } from "./text";

describe("blocksToText", () => {
  it("sorts by start time and skips empty cues", () => {
    const out = blocksToText([
      { id: "2", start: 5, end: 8, text: "  โลก  " },
      { id: "3", start: 9, end: 10, text: "   " },
      { id: "1", start: 1, end: 4, text: "สวัสดี" },
    ]);
    expect(out).toBe("สวัสดี\nโลก\n");
  });

  it("returns empty string for empty blocks", () => {
    expect(blocksToText([])).toBe("");
  });
});

describe("blocksToParagraphs", () => {
  it("returns empty string for empty input or unmatched selection", () => {
    expect(blocksToParagraphs([])).toBe("");
    expect(
      blocksToParagraphs(
        [{ id: "1", start: 0, end: 1, text: "hello" }],
        ["missing"],
      ),
    ).toBe("");
  });

  it("joins consecutive blocks with a space when pause is below 1.8s", () => {
    const out = blocksToParagraphs([
      { id: "1", start: 0, end: 2, text: "ประโยคแรก" },
      { id: "2", start: 2.5, end: 4, text: "ประโยคสอง" },
      { id: "3", start: 5.79, end: 7, text: "ประโยคสาม" },
    ]);
    expect(out).toBe("ประโยคแรก ประโยคสอง ประโยคสาม");
  });

  it("starts a new paragraph when pause is >= 1.8s", () => {
    const out = blocksToParagraphs([
      { id: "1", start: 0, end: 2, text: "ย่อหน้าแรก" },
      { id: "2", start: 3.8, end: 5, text: "ย่อหน้าสอง" },
      { id: "3", start: 5.2, end: 6, text: "ต่อย่อหน้าสอง" },
    ]);
    expect(out).toBe("ย่อหน้าแรก\n\nย่อหน้าสอง ต่อย่อหน้าสอง");
  });

  it("starts a new paragraph when selection skips unselected blocks", () => {
    const blocks = [
      { id: "1", start: 0, end: 1, text: "หนึ่ง" },
      { id: "2", start: 1.1, end: 2, text: "สอง" },
      { id: "3", start: 2.1, end: 3, text: "สาม" },
      { id: "4", start: 3.2, end: 4, text: "สี่" },
    ];
    expect(blocksToParagraphs(blocks, ["1", "2", "4"])).toBe("หนึ่ง สอง\n\nสี่");
  });

  it("sorts unsorted blocks by start time and ignores whitespace-only cues", () => {
    const out = blocksToParagraphs([
      { id: "3", start: 10, end: 12, text: "  ท้าย  " },
      { id: "1", start: 0, end: 2, text: "  ต้น " },
      { id: "2", start: 2.1, end: 3, text: "   " },
    ]);
    expect(out).toBe("ต้น\n\nท้าย");
  });
});
