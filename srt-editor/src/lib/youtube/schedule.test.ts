import { describe, expect, it } from "vitest";
import { buildScheduleIso, formatUploadEta } from "./schedule";

describe("YouTube schedule & ETA helpers", () => {
  it("computes spaced publishAt timestamps by interval days", () => {
    const first = buildScheduleIso("2026-12-20T09:00:00.000Z", 0, 1);
    const second = buildScheduleIso("2026-12-20T09:00:00.000Z", 1, 1);
    const third = buildScheduleIso("2026-12-20T09:00:00.000Z", 2, 2);
    expect(first).toBe("2026-12-20T09:00:00.000Z");
    expect(second).toBe("2026-12-21T09:00:00.000Z");
    expect(third).toBe("2026-12-24T09:00:00.000Z");
  });

  it("returns undefined for empty or invalid date", () => {
    expect(buildScheduleIso("", 0, 1)).toBeUndefined();
    expect(buildScheduleIso("not-a-date", 0, 1)).toBeUndefined();
  });

  it("formats ETA in Thai seconds and minutes", () => {
    expect(formatUploadEta(0, 5000)).toBe("");
    expect(formatUploadEta(50, 10000)).toBe("เหลือ ~10 วิ");
    expect(formatUploadEta(25, 30000)).toBe("เหลือ ~1 น. 30 วิ");
  });
});
