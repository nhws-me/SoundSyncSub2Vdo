import { describe, expect, it } from "vitest";
import {
  findUploadedEntry,
  upsertUploadHistory,
  type YouTubeUploadHistoryEntry,
} from "./history";

describe("YouTube upload history", () => {
  const sample: YouTubeUploadHistoryEntry = {
    filePath: "C:\\Videos\\ep01_16x9.mp4",
    fileName: "ep01_16x9.mp4",
    title: "ตอนที่ 1",
    videoId: "abc123",
    url: "https://youtu.be/abc123",
    uploadedAt: "2026-12-18T06:00:00.000Z",
  };

  it("finds entry by normalized path regardless of slash direction", () => {
    const found = findUploadedEntry([sample], "c:/videos/ep01_16x9.mp4");
    expect(found?.videoId).toBe("abc123");
  });

  it("finds entry by filename when moved to another folder", () => {
    const found = findUploadedEntry([sample], "D:/Archive/ep01_16x9.mp4");
    expect(found?.url).toBe("https://youtu.be/abc123");
  });

  it("deduplicates on upsert and moves newest to front", () => {
    const updated: YouTubeUploadHistoryEntry = {
      ...sample,
      videoId: "xyz789",
      url: "https://youtu.be/xyz789",
    };
    const next = upsertUploadHistory([sample], updated);
    expect(next).toHaveLength(1);
    expect(next[0].videoId).toBe("xyz789");
  });
});
