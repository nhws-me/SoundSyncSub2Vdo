import { describe, expect, it } from "vitest";
import type { StorageLike } from "../storage/migrate";
import {
  AUTOPILOT_DEFAULTS_KEY,
  applyAutopilotDefaults,
  extractAutopilotDefaults,
  loadAutopilotDefaults,
  loadAutopilotState,
  saveAutopilotDefaults,
  type AutopilotFileOps,
} from "./storage";
import { createEmptyAutopilotState } from "./types";

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("T-168 cross-project Autopilot defaults", () => {
  it("saves and reloads YouTube, schedule pattern, and deleteMp4AfterUpload defaults", () => {
    const storage = makeMemoryStorage();
    const state = createEmptyAutopilotState("2026-12-29T00:00:00.000Z");
    state.youtube.descriptionPrefix = "Subscribe to Dhamma Channel\n#dhamma";
    state.youtube.tags = "ธรรมะ, นิทาน";
    state.youtube.playlistId = "PL_TEST_123";
    state.youtube.privacyStatus = "unlisted";
    state.youtube.autoThumbnail = false;
    state.schedule.startDate = "2027-02-01";
    state.schedule.times = ["09:00", "19:30"];
    state.schedule.intervalDays = 2;
    state.schedule.timezoneOffset = "+07:00";
    state.deleteMp4AfterUpload = true;

    saveAutopilotDefaults(state, storage);
    const loaded = loadAutopilotDefaults(storage);

    expect(loaded).toEqual({
      youtube: {
        descriptionPrefix: "Subscribe to Dhamma Channel\n#dhamma",
        tags: "ธรรมะ, นิทาน",
        playlistId: "PL_TEST_123",
        privacyStatus: "unlisted",
        autoThumbnail: false,
      },
      schedule: {
        times: ["09:00", "19:30"],
        intervalDays: 2,
        timezoneOffset: "+07:00",
      },
      deleteMp4AfterUpload: true,
    });
  });

  it("returns null when nothing is saved or JSON is malformed", () => {
    const storage = makeMemoryStorage();
    expect(loadAutopilotDefaults(storage)).toBeNull();

    storage.setItem(AUTOPILOT_DEFAULTS_KEY, "{invalid-json");
    expect(loadAutopilotDefaults(storage)).toBeNull();

    storage.setItem(AUTOPILOT_DEFAULTS_KEY, "[]");
    expect(loadAutopilotDefaults(storage)).toBeNull();
  });

  it("applies defaults to a fresh state while keeping startDate and untouched fields", () => {
    const fresh = createEmptyAutopilotState("2026-12-29T00:00:00.000Z");
    fresh.schedule.startDate = "2027-01-10";
    fresh.recursive = false;

    const defaults = extractAutopilotDefaults({
      youtube: {
        ...fresh.youtube,
        descriptionPrefix: "Footer links",
        tags: "tagA, tagB",
        playlistId: "PL_99",
        privacyStatus: "public",
        autoThumbnail: false,
      },
      schedule: {
        startDate: "2026-01-01",
        times: ["18:00"],
        intervalDays: 3,
        timezoneOffset: "+07:00",
      },
      deleteMp4AfterUpload: true,
    });

    const applied = applyAutopilotDefaults(fresh, defaults);

    expect(applied.schedule.startDate).toBe("2027-01-10");
    expect(applied.schedule.times).toEqual(["18:00"]);
    expect(applied.schedule.intervalDays).toBe(3);
    expect(applied.schedule.timezoneOffset).toBe("+07:00");
    expect(applied.youtube.descriptionPrefix).toBe("Footer links");
    expect(applied.youtube.tags).toBe("tagA, tagB");
    expect(applied.youtube.playlistId).toBe("PL_99");
    expect(applied.youtube.privacyStatus).toBe("public");
    expect(applied.youtube.autoThumbnail).toBe(false);
    expect(applied.youtube.categoryId).toBe(fresh.youtube.categoryId);
    expect(applied.deleteMp4AfterUpload).toBe(true);
    expect(applied.recursive).toBe(false);
  });

  it("returns original state unchanged when defaults are null", () => {
    const fresh = createEmptyAutopilotState("2026-12-29T00:00:00.000Z");
    expect(applyAutopilotDefaults(fresh, null)).toBe(fresh);
  });

  it("keeps saved autopilot-state.json intact for existing folders vs applying defaults for new folders", async () => {
    const storage = makeMemoryStorage();
    saveAutopilotDefaults(
      {
        youtube: {
          descriptionPrefix: "New Default Prefix",
          tags: "default-tag",
          playlistId: "PL_DEFAULT",
          privacyStatus: "public",
          autoThumbnail: false,
        },
        schedule: {
          times: ["20:00"],
          intervalDays: 2,
          timezoneOffset: "+07:00",
        },
        deleteMp4AfterUpload: true,
      },
      storage,
    );

    const existingFolderState = createEmptyAutopilotState(
      "2026-12-20T00:00:00.000Z",
    );
    existingFolderState.youtube.descriptionPrefix = "Folder A Own Prefix";
    existingFolderState.youtube.playlistId = "PL_FOLDER_A";
    existingFolderState.schedule.times = ["19:00"];
    existingFolderState.deleteMp4AfterUpload = false;

    const files = new Map<string, string>([
      ["C:/OneDrive/FolderA/autopilot-state.json", JSON.stringify(existingFolderState)],
    ]);
    const ops: AutopilotFileOps = {
      exists: async (p) => files.has(p.replace(/\\/g, "/")),
      readText: async (p) => files.get(p.replace(/\\/g, "/")) ?? "",
      writeText: async (p, c) => {
        files.set(p.replace(/\\/g, "/"), c);
      },
      deleteFile: async (p) => files.delete(p.replace(/\\/g, "/")),
    };

    const loadedExisting = await loadAutopilotState("C:/OneDrive/FolderA", ops);
    expect(loadedExisting).not.toBeNull();
    expect(loadedExisting?.youtube.descriptionPrefix).toBe("Folder A Own Prefix");
    expect(loadedExisting?.youtube.playlistId).toBe("PL_FOLDER_A");
    expect(loadedExisting?.schedule.times).toEqual(["19:00"]);
    expect(loadedExisting?.deleteMp4AfterUpload).toBe(false);

    const loadedNew = await loadAutopilotState("C:/OneDrive/FolderB", ops);
    expect(loadedNew).toBeNull();
    const newFolderState = applyAutopilotDefaults(
      createEmptyAutopilotState("2026-12-29T00:00:00.000Z"),
      loadAutopilotDefaults(storage),
    );
    expect(newFolderState.youtube.descriptionPrefix).toBe("New Default Prefix");
    expect(newFolderState.youtube.playlistId).toBe("PL_DEFAULT");
    expect(newFolderState.schedule.times).toEqual(["20:00"]);
    expect(newFolderState.deleteMp4AfterUpload).toBe(true);
  });
});
