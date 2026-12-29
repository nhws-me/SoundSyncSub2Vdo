import { describe, expect, it } from "vitest";
import {
  countUnfinishedIncluded,
  daysInMonth,
  formatLocalDateInput,
  formatPublishAtLocal,
  formatThaiDate,
  formatThaiDateTime,
  getLeafFolderName,
  groupSubfolders,
  moveAutopilotItem,
  parseIsoDateToThaiParts,
  scannedMediaToAutopilotItems,
  setSubfolderIncluded,
  summarizeNextScheduledSlot,
  thaiPartsToIsoDate,
} from "./scan";
import type { AutopilotItem } from "./types";

const sampleItem = (
  relPath: string,
  overrides: Partial<AutopilotItem> = {},
): AutopilotItem => ({
  relPath,
  srtRelPath: relPath.replace(/\.mp3$/i, ".srt"),
  title: relPath,
  included: true,
  status: "pending",
  updatedAt: "2026-12-29T00:00:00.000Z",
  ...overrides,
});

describe("autopilot scan & queue helpers", () => {
  it("converts only media with sibling .srt to POSIX relative Autopilot items", () => {
    const items = scannedMediaToAutopilotItems(
      [
        {
          path: "C:\\OneDrive\\Show\\001-100\\EP.001 Intro.mp3",
          name: "EP.001 Intro.mp3",
          srtPath: "C:\\OneDrive\\Show\\001-100\\EP.001 Intro.srt",
          txtPath: "C:\\OneDrive\\Show\\001-100\\EP.001 Intro.txt",
          hasSrt: true,
          hasTxt: true,
          isCloudOnly: false,
          sizeBytes: 1234,
        },
        {
          path: "C:\\OneDrive\\Show\\001-100\\EP.002 NoSrt.mp3",
          name: "EP.002 NoSrt.mp3",
          srtPath: "",
          txtPath: "",
          hasSrt: false,
          hasTxt: false,
          isCloudOnly: true,
          sizeBytes: 5678,
        },
      ],
      { folderPath: "C:\\OneDrive\\Show", nowIso: "2026-12-29T00:00:00.000Z" },
    );

    expect(items).toHaveLength(1);
    expect(items[0].relPath).toBe("001-100/EP.001 Intro.mp3");
    expect(items[0].srtRelPath).toBe("001-100/EP.001 Intro.srt");
    expect(items[0].txtRelPath).toBe("001-100/EP.001 Intro.txt");
    expect(items[0].title).toBe("EP.001 Intro");
  });

  it("moves items up and down within bounds", () => {
    const list = [sampleItem("a.mp3"), sampleItem("b.mp3"), sampleItem("c.mp3")];
    expect(moveAutopilotItem(list, "a.mp3", -1).map((x) => x.relPath)).toEqual([
      "a.mp3",
      "b.mp3",
      "c.mp3",
    ]);
    expect(moveAutopilotItem(list, "b.mp3", -1).map((x) => x.relPath)).toEqual([
      "b.mp3",
      "a.mp3",
      "c.mp3",
    ]);
    expect(moveAutopilotItem(list, "b.mp3", 1).map((x) => x.relPath)).toEqual([
      "a.mp3",
      "c.mp3",
      "b.mp3",
    ]);
  });

  it("toggles inclusion by subfolder and summarizes groups", () => {
    const list = [
      sampleItem("000 - 2545/ep1.mp3", { status: "done" }),
      sampleItem("001-100/ep2.mp3"),
      sampleItem("001-100/ep3.mp3", { status: "failed" }),
    ];
    const toggled = setSubfolderIncluded(list, "001-100", false);
    expect(toggled[0].included).toBe(true);
    expect(toggled[1].included).toBe(false);
    expect(toggled[2].included).toBe(false);

    const groups = groupSubfolders(list);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ key: "000 - 2545", total: 1, done: 1 });
    expect(groups[1]).toMatchObject({
      key: "001-100",
      total: 2,
      pending: 1,
      failed: 1,
    });
    expect(countUnfinishedIncluded(list)).toBe(2);
    expect(countUnfinishedIncluded(toggled)).toBe(0);
  });

  it("formats local dates and publishAt strings safely", () => {
    expect(formatLocalDateInput(0, new Date(2026, 11, 29))).toBe("2026-12-29");
    expect(formatPublishAtLocal("")).toBe("");
    expect(formatPublishAtLocal("2026-12-29T12:00:00.000Z")).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    );
  });

  it("applies titleMode/titleDelimiter to item.title while keeping relPath unchanged", () => {
    const items = scannedMediaToAutopilotItems(
      [
        {
          path: "C:\\OneDrive\\Show\\001-100\\EP.082 มีท้องและถูกทิ้ง.mp3",
          name: "EP.082 มีท้องและถูกทิ้ง.mp3",
          srtPath: "C:\\OneDrive\\Show\\001-100\\EP.082 มีท้องและถูกทิ้ง.srt",
          txtPath: "",
          hasSrt: true,
          hasTxt: false,
          isCloudOnly: false,
          sizeBytes: 100,
        },
      ],
      {
        folderPath: "C:\\OneDrive\\Show",
        titleMode: "strip-prefix",
      },
    );
    expect(items[0].relPath).toBe("001-100/EP.082 มีท้องและถูกทิ้ง.mp3");
    expect(items[0].title).toBe("มีท้องและถูกทิ้ง");
  });

  it("parses and formats Thai Buddhist Era dates and clamps leap-year day counts", () => {
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(parseIsoDateToThaiParts("2027-01-04")).toEqual({
      day: 4,
      month: 1,
      yearBE: 2570,
    });
    expect(parseIsoDateToThaiParts("2027-02-30")).toBeNull();
    expect(thaiPartsToIsoDate({ day: 4, month: 1, yearBE: 2570 })).toBe("2027-01-04");
    expect(thaiPartsToIsoDate({ day: 31, month: 2, yearBE: 2570 })).toBe("2027-02-28");
    expect(thaiPartsToIsoDate({ day: 31, month: 2, yearBE: 2571 })).toBe("2028-02-29");

    expect(formatThaiDate("2027-01-04")).toBe("4 ม.ค. 2570");
    expect(formatThaiDate("2027-01-04T12:00:00.000Z", "+07:00")).toBe("4 ม.ค. 2570");
    expect(formatThaiDateTime("2027-01-04T12:00:00.000Z", "+07:00")).toBe(
      "4 ม.ค. 2570 19:00",
    );
    expect(formatThaiDateTime("")).toBe("");
  });

  it("summarizes next scheduled slot and latest done item in Thai BE format", () => {
    const list = [
      sampleItem("001-100/EP.080.mp3", {
        title: "EP.080",
        status: "done",
        publishAt: "2027-01-02T12:00:00.000Z",
      }),
      sampleItem("001-100/EP.081.mp3", {
        title: "EP.081",
        status: "done",
        publishAt: "2027-01-03T12:00:00.000Z",
      }),
      sampleItem("001-100/EP.082.mp3", {
        title: "EP.082 มีท้องและถูกทิ้ง",
        status: "pending",
        publishAt: "2027-01-04T12:00:00.000Z",
      }),
    ];

    const summary = summarizeNextScheduledSlot(list, "+07:00");
    expect(summary.nextItem?.title).toBe("EP.082 มีท้องและถูกทิ้ง");
    expect(summary.nextPublishAtThai).toBe("4 ม.ค. 2570 19:00");
    expect(summary.lastDoneItem?.title).toBe("EP.081");
    expect(summary.lastDoneDateThai).toBe("3 ม.ค. 2570");
    expect(summary.lastDoneDateTimeThai).toBe("3 ม.ค. 2570 19:00");
  });

  it("extracts leaf folder names from Windows and POSIX paths", () => {
    expect(getLeafFolderName("C:\\OneDrive\\Podcast\\EP01-100")).toBe(
      "EP01-100",
    );
    expect(getLeafFolderName("C:\\OneDrive\\Podcast\\EP01-100\\")).toBe(
      "EP01-100",
    );
    expect(getLeafFolderName("/Users/name/Audio/Series A/")).toBe("Series A");
    expect(getLeafFolderName("   ")).toBe("");
  });
});
