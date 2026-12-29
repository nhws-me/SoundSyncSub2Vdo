import { describe, expect, it } from "vitest";
import {
  advanceScheduleStartDate,
  assignPublishSchedule,
  computePublishAt,
  isAbsolutePath,
  isYouTubeQuotaError,
  joinRootAndRelPath,
  naturalCompare,
  normalizeAutopilotOutputPath,
  normalizePosixRelPath,
  normalizeScheduleTimes,
  parseTimezoneOffsetMinutes,
  sortByNaturalPath,
  toRelativePosixPath,
} from "./schedule";
import type { AutopilotItem } from "./types";

function makeItem(relPath: string, overrides?: Partial<AutopilotItem>): AutopilotItem {
  return {
    relPath,
    srtRelPath: relPath.replace(/\.mp3$/i, ".srt"),
    title: relPath,
    included: true,
    status: "pending",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("autopilot path helpers", () => {
  it("normalizes Windows and POSIX relative paths", () => {
    expect(normalizePosixRelPath(".\\001-100\\EP.001 foo.mp3")).toBe(
      "001-100/EP.001 foo.mp3",
    );
    expect(normalizePosixRelPath("/001-100//EP.001 foo.mp3/")).toBe(
      "001-100/EP.001 foo.mp3",
    );
  });

  it("converts absolute paths under rootDir to POSIX relative paths (case-insensitive Windows drive)", () => {
    expect(
      toRelativePosixPath(
        "C:\\Users\\kitti\\OneDrive\\Podcast",
        "c:\\users\\kitti\\onedrive\\podcast\\001-100\\EP.001.mp3",
      ),
    ).toBe("001-100/EP.001.mp3");
  });

  it("joins rootDir and POSIX relPath with host separator", () => {
    expect(joinRootAndRelPath("D:\\OneDrive\\Show", "001-100/EP.001.mp3")).toBe(
      "D:\\OneDrive\\Show\\001-100\\EP.001.mp3",
    );
    expect(joinRootAndRelPath("/Users/alice/OneDrive", "001-100/EP.001.mp3")).toBe(
      "/Users/alice/OneDrive/001-100/EP.001.mp3",
    );
  });

  it("preserves absolute output paths outside OneDrive root in toRelativePosixPath & joinRootAndRelPath", () => {
    expect(isAbsolutePath("D:\\Videos\\EP.001.mp4")).toBe(true);
    expect(isAbsolutePath("D:/Videos/EP.001.mp4")).toBe(true);
    expect(isAbsolutePath("/tmp/videos/EP.001.mp4")).toBe(true);
    expect(isAbsolutePath("\\\\NAS\\Share\\EP.001.mp4")).toBe(true);
    expect(isAbsolutePath("001-100/EP.001.mp4")).toBe(false);

    expect(
      toRelativePosixPath(
        "C:\\Users\\kitti\\OneDrive\\Show",
        "D:\\LocalRenders\\EP.001_16x9.mp4",
      ),
    ).toBe("D:/LocalRenders/EP.001_16x9.mp4");
    expect(
      toRelativePosixPath(
        "/Users/alice/OneDrive/Show",
        "/tmp/renders/EP.001_16x9.mp4",
      ),
    ).toBe("/tmp/renders/EP.001_16x9.mp4");

    expect(
      joinRootAndRelPath(
        "C:\\Users\\kitti\\OneDrive\\Show",
        "D:/LocalRenders/EP.001_16x9.mp4",
      ),
    ).toBe("D:\\LocalRenders\\EP.001_16x9.mp4");
    expect(
      joinRootAndRelPath(
        "/Users/alice/OneDrive/Show",
        "/tmp/renders/EP.001_16x9.mp4",
      ),
    ).toBe("/tmp/renders/EP.001_16x9.mp4");
    expect(
      normalizeAutopilotOutputPath("\\\\NAS\\Videos\\EP.001.mp4"),
    ).toBe("//NAS/Videos/EP.001.mp4");
  });
});

describe("naturalCompare / sortByNaturalPath", () => {
  it("sorts subfolder ranges naturally: 001-100 -> 101-200 -> 1001-1100", () => {
    const raw = [
      "1001-1100/EP.1001.mp3",
      "101-200/EP.101.mp3",
      "001-100/EP.010.mp3",
      "001-100/EP.002.mp3",
      "001-100/EP.001.mp3",
      "101-200/EP.200.mp3",
      "000 - 2545/intro.mp3",
    ];
    const sorted = sortByNaturalPath(raw, (p) => p);
    expect(sorted).toEqual([
      "000 - 2545/intro.mp3",
      "001-100/EP.001.mp3",
      "001-100/EP.002.mp3",
      "001-100/EP.010.mp3",
      "101-200/EP.101.mp3",
      "101-200/EP.200.mp3",
      "1001-1100/EP.1001.mp3",
    ]);
    expect(naturalCompare("001-100", "101-200")).toBeLessThan(0);
    expect(naturalCompare("101-200", "1001-1100")).toBeLessThan(0);
  });
});

describe("computePublishAt & assignPublishSchedule", () => {
  it("computes daily 19:00 +07:00 timestamps accurately (2027-01-03 19:00 +07:00 -> 12:00Z)", () => {
    const config = {
      startDate: "2027-01-03",
      times: ["19:00"],
      intervalDays: 1,
      timezoneOffset: "+07:00",
    };
    expect(computePublishAt(config, 0)).toBe("2027-01-03T12:00:00.000Z");
    expect(computePublishAt(config, 1)).toBe("2027-01-04T12:00:00.000Z");
    expect(computePublishAt(config, 2)).toBe("2027-01-05T12:00:00.000Z");
  });

  it("supports custom intervalDays and multiple times per day", () => {
    const config = {
      startDate: "2027-01-03",
      times: ["19:00", "09:00"], // intentionally unsorted
      intervalDays: 2,
      timezoneOffset: "+07:00",
    };
    expect(computePublishAt(config, 0)).toBe("2027-01-03T02:00:00.000Z"); // 09:00 +07
    expect(computePublishAt(config, 1)).toBe("2027-01-03T12:00:00.000Z"); // 19:00 +07
    expect(computePublishAt(config, 2)).toBe("2027-01-05T02:00:00.000Z"); // +2 days 09:00 +07
    expect(computePublishAt(config, 3)).toBe("2027-01-05T12:00:00.000Z"); // +2 days 19:00 +07
  });

  it("validates offset and falls back to 19:00 for empty/invalid times", () => {
    expect(parseTimezoneOffsetMinutes("+07:00")).toBe(420);
    expect(parseTimezoneOffsetMinutes("-05:30")).toBe(-330);
    expect(parseTimezoneOffsetMinutes("Z")).toBe(0);
    expect(parseTimezoneOffsetMinutes("invalid")).toBeNull();
    expect(normalizeScheduleTimes(["bad", "25:00"])).toEqual(["19:00"]);
    expect(
      computePublishAt({ startDate: "2027-02-30", times: ["19:00"], intervalDays: 1 }, 0),
    ).toBeUndefined();
  });

  it("assigns publishAt only to included non-terminal items", () => {
    const items = [
      makeItem("001-100/EP.001.mp3", { status: "done", publishAt: "2026-12-01T12:00:00.000Z" }),
      makeItem("001-100/EP.002.mp3", { included: false }),
      makeItem("001-100/EP.003.mp3", { status: "skipped" }),
      makeItem("001-100/EP.004.mp3", { status: "pending" }),
      makeItem("001-100/EP.005.mp3", { status: "rendered" }),
    ];
    const scheduled = assignPublishSchedule(items, {
      startDate: "2027-01-03",
      times: ["19:00"],
      intervalDays: 1,
      timezoneOffset: "+07:00",
    });

    expect(scheduled[0].publishAt).toBe("2026-12-01T12:00:00.000Z");
    expect(scheduled[1].publishAt).toBeUndefined();
    expect(scheduled[2].publishAt).toBeUndefined();
    expect(scheduled[3].publishAt).toBe("2027-01-03T12:00:00.000Z");
    expect(scheduled[4].publishAt).toBe("2027-01-04T12:00:00.000Z");
  });
});

describe("isYouTubeQuotaError", () => {
  it("detects YouTube API quota/upload limit errors in English and Thai", () => {
    expect(
      isYouTubeQuotaError(
        "HttpError 403: The request cannot be completed because you have exceeded your quota. reason: quotaExceeded",
      ),
    ).toBe(true);
    expect(isYouTubeQuotaError("uploadLimitExceeded")).toBe(true);
    expect(isYouTubeQuotaError("dailyLimitExceeded")).toBe(true);
    expect(isYouTubeQuotaError("อัปโหลดไม่ได้ โควต้า YouTube เต็ม")).toBe(true);
    expect(isYouTubeQuotaError("network connection reset")).toBe(false);
  });
});

describe("advanceScheduleStartDate", () => {
  it("advances startDate to next day after daily 19:00 upload and never moves backwards", () => {
    const config = {
      startDate: "2027-01-03",
      times: ["19:00"],
      intervalDays: 1,
      timezoneOffset: "+07:00",
    };
    const remaining = [
      makeItem("001-100/EP.001.mp3", {
        status: "done",
        publishAt: "2027-01-03T12:00:00.000Z",
      }),
      makeItem("001-100/EP.002.mp3", {
        status: "pending",
        publishAt: "2027-01-04T12:00:00.000Z",
      }),
    ];

    const next = advanceScheduleStartDate(
      config,
      "2027-01-03T12:00:00.000Z",
      remaining,
    );
    expect(next.startDate).toBe("2027-01-04");

    // Last item uploaded -> advances by intervalDays (1) to 2027-01-05
    const afterLast = advanceScheduleStartDate(
      next,
      "2027-01-04T12:00:00.000Z",
      [],
    );
    expect(afterLast.startDate).toBe("2027-01-05");

    // Never moves backwards if startDate is already ahead
    const ahead = advanceScheduleStartDate(
      { ...config, startDate: "2027-02-01" },
      "2027-01-03T12:00:00.000Z",
      remaining,
    );
    expect(ahead.startDate).toBe("2027-02-01");
  });

  it("keeps same startDate when another time slot remains on the same day", () => {
    const config = {
      startDate: "2027-01-03",
      times: ["09:00", "19:00"],
      intervalDays: 1,
      timezoneOffset: "+07:00",
    };
    const sameDay = advanceScheduleStartDate(
      config,
      "2027-01-03T02:00:00.000Z", // 09:00 +07:00
      [],
    );
    expect(sameDay.startDate).toBe("2027-01-03");

    const nextDay = advanceScheduleStartDate(
      config,
      "2027-01-03T12:00:00.000Z", // 19:00 +07:00
      [],
    );
    expect(nextDay.startDate).toBe("2027-01-04");
  });
});
