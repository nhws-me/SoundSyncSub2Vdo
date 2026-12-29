import { describe, expect, it } from "vitest";
import {
  buildTranscriptDescription,
  buildYouTubeTemplate,
  detectOrientationFromPath,
  resolveCompletedVideoYouTubeTitle,
  resolveYouTubeUploadTitle,
  truncateYouTubeDescription,
  YOUTUBE_MAX_DESCRIPTION_CHARS,
  YOUTUBE_MAX_TITLE_CHARS,
} from "./templates";

describe("YouTube metadata templates", () => {
  it("detects orientation from filename", () => {
    expect(detectOrientationFromPath("C:/out/ep01_9x16.mp4")).toBe("9:16");
    expect(detectOrientationFromPath("C:/out/ep01_1x1.mp4")).toBe("1:1");
    expect(detectOrientationFromPath("C:/out/ep01_16x9.mp4")).toBe("16:9");
  });

  it("appends #Shorts and Shorts tag for 9:16 videos", () => {
    const res = buildYouTubeTemplate(
      "C:/out/ep01_9x16.mp4",
      "ตอนที่ 1",
      "คำอธิบายหลัก",
      "ธรรมะ, เคสสตั๊ดดี้",
    );
    expect(res.orientation).toBe("9:16");
    expect(res.description).toContain("#Shorts");
    expect(res.tags).toContain("Shorts");
  });

  it("does not duplicate #Shorts when already present", () => {
    const res = buildYouTubeTemplate(
      "C:/out/ep01_9x16.mp4",
      "ตอนที่ 1",
      "คำอธิบาย #Shorts",
      "Shorts, ธรรมะ",
    );
    expect(res.description).toBe("คำอธิบาย #Shorts");
    expect(res.tags).toBe("Shorts, ธรรมะ");
  });

  it("keeps 16:9 description without #Shorts", () => {
    const res = buildYouTubeTemplate(
      "C:/out/ep01_16x9.mp4",
      "ตอนที่ 1",
      "คำอธิบายหลัก",
      "ธรรมะ",
    );
    expect(res.orientation).toBe("16:9");
    expect(res.description).toBe("คำอธิบายหลัก");
    expect(res.tags).toBe("ธรรมะ");
  });

  it("truncates YouTube descriptions to at most 5,000 characters", () => {
    const exact = "ก".repeat(YOUTUBE_MAX_DESCRIPTION_CHARS);
    expect(truncateYouTubeDescription(exact)).toBe(exact);
    expect(truncateYouTubeDescription(exact).length).toBe(5000);

    const over = `${"คำอธิบาย ".repeat(700)}จบ`;
    const truncated = truncateYouTubeDescription(over);
    expect(truncated.length).toBeLessThanOrEqual(YOUTUBE_MAX_DESCRIPTION_CHARS);
    expect(truncated.endsWith("…")).toBe(true);
  });

  it("builds description from .txt transcript first, falling back to subtitle blocks, within 5,000 chars", () => {
    const fromTxt = buildTranscriptDescription(
      "บรรทัดที่ 1\r\nบรรทัดที่ 2",
      ["ซับ 1", "ซับ 2"],
    );
    expect(fromTxt).toBe("บรรทัดที่ 1\nบรรทัดที่ 2");

    const fromBlocks = buildTranscriptDescription("", ["  ซับ 1  ", "", "ซับ 2"]);
    expect(fromBlocks).toBe("ซับ 1\nซับ 2");

    const longTranscript = Array.from({ length: 400 }, (_, i) => `ประโยคที่ ${i + 1} เนื้อหาธรรมะ`).join("\n");
    const capped = buildTranscriptDescription(longTranscript, [], "บทนำ");
    expect(capped.length).toBeLessThanOrEqual(YOUTUBE_MAX_DESCRIPTION_CHARS);
    expect(capped.startsWith("บทนำ\n\n")).toBe(true);
  });

  it("resolves YouTube upload title with batch preference and 100-char cap", () => {
    expect(
      resolveYouTubeUploadTitle({
        filePath: "C:/out/ep01_16x9.mp4",
        origStem: "  ตอนที่ 1\nความสงบ  ",
        renderedTitle: "หัวข้อจากฟอร์ม",
        isBatchFile: true,
      }),
    ).toBe("ตอนที่ 1 ความสงบ");

    expect(
      resolveYouTubeUploadTitle({
        filePath: "C:/out/ep01_16x9.mp4",
        origStem: "",
        renderedTitle: "",
        isBatchFile: true,
      }),
    ).toBe("ep01_16x9");

    const over = "ก".repeat(YOUTUBE_MAX_TITLE_CHARS + 25);
    expect(
      resolveYouTubeUploadTitle({
        filePath: "C:/out/ep01_16x9.mp4",
        origStem: over,
        isBatchFile: true,
      }).length,
    ).toBe(YOUTUBE_MAX_TITLE_CHARS);
  });

  it("resolves completed video YouTube title using recorded batchTitle while keeping single-file overrides", () => {
    // Batch result with original audio filename on disk, but transformed title recorded per file
    expect(
      resolveCompletedVideoYouTubeTitle({
        filePath: "C:/out/EP.082 มีท้องและถูกทิ้ง_16x9.mp4",
        batchTitle: "มีท้องและถูกทิ้ง",
        renderedTitle: "ชื่อจากโหมดเดี่ยวที่ค้างอยู่",
        formTitle: "EP.001 เก่า",
        origStem: "EP.001 เก่า",
        isBatchResult: true,
      }),
    ).toBe("มีท้องและถูกทิ้ง");

    // Batch result with multiline customTitle flattens cleanly
    expect(
      resolveCompletedVideoYouTubeTitle({
        filePath: "C:/out/EP.082 มีท้องและถูกทิ้ง_16x9.mp4",
        batchTitle: "บรรทัด 1\nบรรทัด 2",
        isBatchResult: true,
      }),
    ).toBe("บรรทัด 1 บรรทัด 2");

    // Batch result fallback without recorded batchTitle strips aspect suffix and does not leak single-file form title
    expect(
      resolveCompletedVideoYouTubeTitle({
        filePath: "C:/out/EP.082 มีท้องและถูกทิ้ง_9x16.mp4",
        renderedTitle: "ชื่อจากฟอร์มเดี่ยว",
        isBatchResult: true,
      }),
    ).toBe("EP.082 มีท้องและถูกทิ้ง");

    // Single-file mode preserves manual renderedTitle override
    expect(
      resolveCompletedVideoYouTubeTitle({
        filePath: "C:/out/Custom Name (EP.001)_16x9.mp4",
        renderedTitle: "หัวข้อที่แก้เอง",
        formTitle: "EP.001",
        origStem: "EP.001",
        isBatchResult: false,
      }),
    ).toBe("หัวข้อที่แก้เอง");
  });
});
