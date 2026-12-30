import { describe, expect, it } from "vitest";
import {
  ONEDRIVE_CLOUD_ERROR_TH,
  createMediaApiChecklist,
  estimateMediaApiProgressPct,
  formatMediaApiChecklistHeader,
  getBaseFileName,
  humanizeAlignError,
  humanizeAlignProgressLine,
  humanizeMediaApiStatus,
  parseAlignProgressLine,
  parseAmbientProgressLine,
  updateMediaApiChecklist,
} from "./progress";

describe("parseAlignProgressLine", () => {
  it("extracts total duration and computes percentage from Aligned up to", () => {
    const s1 = parseAlignProgressLine(
      "Detected language: th (duration 120.0s)",
      0,
    );
    expect(s1.durationSec).toBe(120);
    expect(s1.progress?.pct).toBe(5);
    expect(s1.progress?.label).toBe("th · 2m 0s");

    const s2 = parseAlignProgressLine(
      "Aligned up to 60.0s (150 words)",
      s1.durationSec,
    );
    expect(s2.progress?.pct).toBe(50);
    expect(s2.progress?.label).toBe("1m 0s / 2m 0s");
  });

  it("formats progress past an hour without seconds-only values", () => {
    const progress = parseAlignProgressLine(
      "Aligned up to 3600.0s (150 words)",
      7200,
    ).progress;
    expect(progress?.label).toBe("1h 0m 0s / 2h 0m 0s");
  });

  it("humanizes duration values in the process log", () => {
    expect(
      humanizeAlignProgressLine("Detected language: th (duration 3600.0s)"),
    ).toBe("Detected language: th (duration 1h 0m 0s)");
    expect(humanizeAlignProgressLine("Aligned up to 60.0s (150 words)")).toBe(
      "Aligned up to 1m 0s (150 words)",
    );
  });
});

describe("parseAmbientProgressLine", () => {
  it("parses make_video.py progress percentage", () => {
    const p = parseAmbientProgressLine("[long] Progress: 450/900 (50.0%)");
    expect(p).toEqual({ pct: 50, label: "450/900 (50.0%)" });
  });
});

describe("estimateMediaApiProgressPct", () => {
  it("advances monotonically across upload, chunk transcribe, retry, and CTC", () => {
    const p0 = estimateMediaApiProgressPct("กำลังบีบอัดไฟล์เสียง…", 0);
    expect(p0).toBe(10);

    const p1 = estimateMediaApiProgressPct(
      "กำลังอัปโหลดไฟล์เสียงไปยัง Google Files API (ท่อน 1/2) (ครั้งที่ 1)…",
      p0,
    );
    expect(p1).toBe(15);

    const p2 = estimateMediaApiProgressPct(
      "กำลังถอดเสียงด้วย gemini-transcribe-1 (ท่อน 1/2)…",
      p1,
    );
    expect(p2).toBeGreaterThan(p1);

    const pRetry = estimateMediaApiProgressPct(
      "เซิร์ฟเวอร์ Google กำลังหนาแน่น/สะดุด รอ 15 วินาทีแล้วลองใหม่ (1/5)…",
      p2,
    );
    expect(pRetry).toBe(p2);

    const p3 = estimateMediaApiProgressPct(
      "กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…",
      pRetry,
    );
    expect(p3).toBe(90);
  });
});

describe("humanizeMediaApiStatus", () => {
  it("maps raw script messages to plain-language Thai status text with step numbers", () => {
    expect(humanizeMediaApiStatus("กำลังบีบอัดไฟล์เสียงด้วย ffmpeg…")).toBe(
      "ขั้นตอน 1/4: กำลังเตรียมไฟล์เสียง…",
    );
    expect(
      humanizeMediaApiStatus(
        "กำลังอัปโหลดไฟล์เสียงไปยัง Google Files API (ท่อน 1/3) (ครั้งที่ 1)…",
      ),
    ).toBe("ขั้นตอน 2/4: กำลังส่งไฟล์เสียง (ท่อน 1/3)…");
    expect(
      humanizeMediaApiStatus("กำลังถอดเสียงด้วย gemini-transcribe-1 (ท่อน 2/3)…"),
    ).toBe("ขั้นตอน 3/4: กำลังถอดเสียงพูด (ท่อน 2/3)…");
    expect(
      humanizeMediaApiStatus(
        "เซิร์ฟเวอร์ Google กำลังหนาแน่น/สะดุด รอ 15 วินาทีแล้วลองใหม่ (1/5)…",
      ),
    ).toBe("ขั้นตอน 3/4: Google กำลังแน่น รอ 15 วิ แล้วลองใหม่ (ครั้งที่ 1/5)…");
    expect(
      humanizeMediaApiStatus("กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…"),
    ).toBe("ขั้นตอน 4/4: กำลังจับเวลาซับให้ตรงเสียง…");
    expect(
      humanizeMediaApiStatus("CTC alignment skipped (boom), using API timestamps"),
    ).toBe("ขั้นตอน 4/4: จับเวลาเสริมไม่สำเร็จ ใช้เวลาจากระบบถอดเสียงแทน");
    expect(humanizeMediaApiStatus("กำลังย่อขนาดไฟล์เสียงก่อนอัปโหลด…")).toBe(
      "ขั้นตอน 1/4: กำลังเตรียมไฟล์เสียง…",
    );
  });
});

describe("mediaApi 4-step checklist", () => {
  it("formats header for single file and batch mode", () => {
    expect(getBaseFileName("C:\\folder\\demo.mp3")).toBe("demo.mp3");
    const single = createMediaApiChecklist("demo.mp3");
    expect(formatMediaApiChecklistHeader(single)).toBe("demo.mp3");

    const batch = createMediaApiChecklist("demo.mp3", 2, 5);
    expect(formatMediaApiChecklistHeader(batch)).toBe(
      "กำลังทำไฟล์ที่ 2 จาก 5 ไฟล์ — demo.mp3",
    );
  });

  it("tracks done/active/pending across upload, transcribe, retry, and CTC", () => {
    const c0 = createMediaApiChecklist("demo.mp3", 1, 2);
    expect(c0.steps.map((s) => s.status)).toEqual([
      "active",
      "pending",
      "pending",
      "pending",
    ]);

    const c1 = updateMediaApiChecklist(
      c0,
      "กำลังอัปโหลดไฟล์เสียงไปยัง Google Files API (ท่อน 1/3) (ครั้งที่ 1)…",
    );
    expect(c1.activeStep).toBe(2);
    expect(c1.steps.map((s) => s.status)).toEqual([
      "done",
      "active",
      "pending",
      "pending",
    ]);
    expect(c1.steps[1].label).toContain("(ท่อน 1/3)");

    const c2 = updateMediaApiChecklist(
      c1,
      "กำลังถอดเสียงด้วย gemini-transcribe-1 (ท่อน 1/3)…",
    );
    expect(c2.activeStep).toBe(3);
    expect(c2.steps.map((s) => s.status)).toEqual([
      "done",
      "done",
      "active",
      "pending",
    ]);
    expect(c2.steps[2].label).toContain("(ท่อน 1/3)");

    const c3 = updateMediaApiChecklist(
      c2,
      "กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…",
    );
    expect(c3.activeStep).toBe(4);
    expect(c3.steps.map((s) => s.status)).toEqual([
      "done",
      "done",
      "done",
      "active",
    ]);
  });
});

describe("humanizeAlignError", () => {
  it("converts OneDrive WinError 362 into a plain Thai error", () => {
    expect(
      humanizeAlignError(
        "[WinError 362] The cloud file provider is not running",
      ),
    ).toBe(ONEDRIVE_CLOUD_ERROR_TH);
    expect(humanizeAlignError("Some other error")).toBe("Some other error");
  });
});
