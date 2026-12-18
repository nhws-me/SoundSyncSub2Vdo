import { describe, expect, it } from "vitest";
import { buildYouTubeTemplate, detectOrientationFromPath } from "./templates";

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
});
