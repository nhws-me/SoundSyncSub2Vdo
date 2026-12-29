import { describe, expect, it } from "vitest";
import type { SubtitleBlock } from "../blocks/types";
import {
  applyGlossaryReplacements,
  applyGlossaryToBlocks,
  buildWhisperInitialPrompt,
  parseGlossary,
} from "./glossary";

describe("glossary", () => {
  it("parses replacement rules and vocabulary terms", () => {
    const raw = `
      เคสสตั้ดดี้ => เคสสตั๊ดดี้
      ดุสิตบุรีย์ -> ดุสิตบุรี
      ภุมมเทวา, อากาสเทวา
      ปฏิจจสมุปบาท
    `;
    const parsed = parseGlossary(raw);
    expect(parsed.rules).toHaveLength(2);
    expect(parsed.vocabTerms).toContain("เคสสตั๊ดดี้");
    expect(parsed.vocabTerms).toContain("ดุสิตบุรี");
    expect(parsed.vocabTerms).toContain("ภุมมเทวา");
    expect(parsed.vocabTerms).toContain("อากาสเทวา");
    expect(parsed.vocabTerms).toContain("ปฏิจจสมุปบาท");

    const fixed = applyGlossaryReplacements(
      "วันนี้มี เคสสตั้ดดี้ จาก ดุสิตบุรีย์",
      parsed.rules,
    );
    expect(fixed).toBe("วันนี้มี เคสสตั๊ดดี้ จาก ดุสิตบุรี");
    expect(buildWhisperInitialPrompt(parsed.vocabTerms)).toContain(
      "คำศัพท์เฉพาะทาง:",
    );
  });

  it("parses comma- and semicolon-separated replacement rules", () => {
    const raw = "เคสสตั้ดดี้ => เคสสตั๊ดดี้, ดุสิตบุรีย์ -> ดุสิตบุรี; ปฏิจจสมุปบาท";
    const parsed = parseGlossary(raw);
    expect(parsed.rules).toEqual([
      { wrong: "เคสสตั้ดดี้", right: "เคสสตั๊ดดี้" },
      { wrong: "ดุสิตบุรีย์", right: "ดุสิตบุรี" },
    ]);
    expect(parsed.vocabTerms).toEqual([
      "เคสสตั๊ดดี้",
      "ดุสิตบุรี",
      "ปฏิจจสมุปบาท",
    ]);
  });

  it("matches English rules case-insensitively and preserves word boundaries", () => {
    const parsed = parseGlossary(
      "lawofkamma => LawOfKamma\nai => AI\nLawofKamma\neP.082 => EP.082",
    );
    expect(parsed.vocabTerms).toEqual(["LawOfKamma", "AI", "EP.082"]);

    expect(
      applyGlossaryReplacements(
        "ดู lawofkamma กับ LawofKamma และ LAWOFKAMMA ใช้แอปlawofkammaได้",
        parsed.rules,
      ),
    ).toBe("ดู LawOfKamma กับ LawOfKamma และ LawOfKamma ใช้แอปLawOfKammaได้");

    expect(
      applyGlossaryReplacements("he said email uses ai and ใช้aiช่วย", parsed.rules),
    ).toBe("he said email uses AI and ใช้AIช่วย");

    expect(applyGlossaryReplacements("ตอนep.082มาแล้ว", parsed.rules)).toBe(
      "ตอนEP.082มาแล้ว",
    );
  });

  describe("applyGlossaryToBlocks", () => {
    const sampleBlocks: SubtitleBlock[] = [
      {
        id: "b1",
        start: 0.5,
        end: 3.2,
        text: "วันนี้มี เคสสตั้ดดี้ พิเศษ",
        translations: { en: "Today we have a special Case Study" },
      },
      {
        id: "b2",
        start: 3.6,
        end: 6.0,
        text: "ไม่มีคำผิดในท่อนนี้",
      },
      {
        id: "b3",
        start: 6.4,
        end: 9.1,
        text: "เดินทางไป ดุสิตบุรีย์ ด้วยกัน",
        translations: { en: "Travel to Dusit Buri together" },
      },
    ];

    it("replaces matching terms while preserving timestamps and translations", () => {
      const { rules } = parseGlossary(
        "เคสสตั้ดดี้ => เคสสตั๊ดดี้\nดุสิตบุรีย์ => ดุสิตบุรี",
      );
      const { blocks, replacedCount } = applyGlossaryToBlocks(
        sampleBlocks,
        rules,
      );

      expect(replacedCount).toBe(2);
      expect(blocks[0]).toEqual({
        id: "b1",
        start: 0.5,
        end: 3.2,
        text: "วันนี้มี เคสสตั๊ดดี้ พิเศษ",
        translations: { en: "Today we have a special Case Study" },
      });
      expect(blocks[1]).toBe(sampleBlocks[1]);
      expect(blocks[2]).toEqual({
        id: "b3",
        start: 6.4,
        end: 9.1,
        text: "เดินทางไป ดุสิตบุรี ด้วยกัน",
        translations: { en: "Travel to Dusit Buri together" },
      });
    });

    it("returns replacedCount 0 and original blocks when no terms match", () => {
      const { rules } = parseGlossary("คำที่ไม่มี => คำใหม่");
      const { blocks, replacedCount } = applyGlossaryToBlocks(
        sampleBlocks,
        rules,
      );

      expect(replacedCount).toBe(0);
      expect(blocks).toBe(sampleBlocks);
    });

    it("returns replacedCount 0 and original blocks when rules are empty", () => {
      const { blocks, replacedCount } = applyGlossaryToBlocks(sampleBlocks, []);

      expect(replacedCount).toBe(0);
      expect(blocks).toBe(sampleBlocks);
    });
  });
});
