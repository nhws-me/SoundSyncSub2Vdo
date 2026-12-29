import { describe, expect, it } from "vitest";
import type { SubtitleBlock } from "../blocks/types";
import {
  addThaiInlineSpacing,
  applyThaiInlineSpacingToBlocks,
} from "./spacing";

describe("spacing", () => {
  describe("addThaiInlineSpacing", () => {
    it("inserts spaces between Thai text and inline numbers or English words", () => {
      expect(addThaiInlineSpacing("ราคา500บาท")).toBe("ราคา 500 บาท");
      expect(addThaiInlineSpacing("ใช้แอปYouTubeดู")).toBe("ใช้แอป YouTube ดู");
      expect(addThaiInlineSpacing("ซื้อiPhone15Proเมื่อวาน")).toBe(
        "ซื้อ iPhone15Pro เมื่อวาน",
      );
      expect(addThaiInlineSpacing("500บาท")).toBe("500 บาท");
      expect(addThaiInlineSpacing("ราคา500")).toBe("ราคา 500");
    });

    it("keeps compound tokens intact without splitting inside them", () => {
      expect(addThaiInlineSpacing("ตอนEP.082มาแล้ว")).toBe("ตอน EP.082 มาแล้ว");
      expect(addThaiInlineSpacing("จำนวน2,500คน")).toBe("จำนวน 2,500 คน");
      expect(addThaiInlineSpacing("เจอกันเวลา19:00น.")).toBe(
        "เจอกันเวลา 19:00 น.",
      );
      expect(addThaiInlineSpacing("รองรับUTF-8ครบ")).toBe("รองรับ UTF-8 ครบ");
      expect(addThaiInlineSpacing("ค่าพาย3.14ครับ")).toBe("ค่าพาย 3.14 ครับ");
    });

    it("collapses duplicate spaces and trims leading/trailing spaces per line", () => {
      expect(addThaiInlineSpacing("  ราคา  500   บาท  ")).toBe("ราคา 500 บาท");
      expect(addThaiInlineSpacing("  ราคา500บาท\t\tใช้แอปYouTubeดู  ")).toBe(
        "ราคา 500 บาท ใช้แอป YouTube ดู",
      );
      expect(addThaiInlineSpacing("  บรรทัด1  \n  ใช้แอปYouTubeดู  ")).toBe(
        "บรรทัด 1\nใช้แอป YouTube ดู",
      );
    });

    it("does not alter pure Thai, pure English, currency symbol, or empty text", () => {
      expect(addThaiInlineSpacing("")).toBe("");
      expect(addThaiInlineSpacing("   ")).toBe("");
      expect(addThaiInlineSpacing("สวัสดีครับวันนี้")).toBe("สวัสดีครับวันนี้");
      expect(addThaiInlineSpacing("Hello world 123")).toBe("Hello world 123");
      expect(addThaiInlineSpacing("ราคา฿500บาท")).toBe("ราคา฿500 บาท");
    });

    it("is idempotent", () => {
      const sample = "ตอนEP.082มีคนดู2,500คนเวลา19:00ด้วยUTF-8ค่า3.14ราคา500บาท";
      const once = addThaiInlineSpacing(sample);
      expect(addThaiInlineSpacing(once)).toBe(once);
    });
  });

  describe("applyThaiInlineSpacingToBlocks", () => {
    it("updates block text while preserving ids, timestamps, and translations", () => {
      const blocks: SubtitleBlock[] = [
        {
          id: "b1",
          start: 0,
          end: 2.5,
          text: "ราคา500บาท",
          translations: { en: "Price 500 baht" },
        },
        {
          id: "b2",
          start: 2.5,
          end: 5.0,
          text: "ไม่มีอังกฤษ",
        },
        {
          id: "b3",
          start: 5.0,
          end: 8.0,
          text: "ตอนEP.082ใช้แอปYouTubeดู",
        },
      ];

      const result = applyThaiInlineSpacingToBlocks(blocks);
      expect(result[0]).toEqual({
        id: "b1",
        start: 0,
        end: 2.5,
        text: "ราคา 500 บาท",
        translations: { en: "Price 500 baht" },
      });
      expect(result[1]).toBe(blocks[1]);
      expect(result[2].text).toBe("ตอน EP.082 ใช้แอป YouTube ดู");
    });

    it("returns the original array reference when no block changes", () => {
      const blocks: SubtitleBlock[] = [
        { id: "b1", start: 0, end: 1, text: "ราคา 500 บาท" },
      ];
      expect(applyThaiInlineSpacingToBlocks(blocks)).toBe(blocks);
    });
  });
});
