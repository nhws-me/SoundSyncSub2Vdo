import { describe, expect, it } from "vitest";
import { INITIAL_VIDEO_STATE } from "../../state/videoDefaults";
import type { StorageLike } from "../storage/migrate";
import {
  AUTOPILOT_PROFILES_KEY,
  captureVideoSnapshot,
  createAutopilotProfile,
  deleteAutopilotProfile,
  findAutopilotProfile,
  loadActiveAutopilotProfileId,
  loadAutopilotProfiles,
  renameAutopilotProfile,
  saveActiveAutopilotProfileId,
  saveAutopilotProfiles,
  snapshotToVideoPatch,
  suggestProfileName,
  updateAutopilotProfile,
  upsertAutopilotProfile,
} from "./profiles";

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

describe("T-170 Autopilot Job Profiles", () => {
  it("captures and restores a deep-cloned VideoTab snapshot without shared references", () => {
    const customState = {
      ...INITIAL_VIDEO_STATE,
      videoPhotoPath: "C:/photos/cover.jpg",
      videoPhotoPaths: ["C:/photos/1.jpg", "C:/photos/2.jpg"],
      videoUse16x9: true,
      videoUse1x1: false,
      videoUse9x16: true,
      videoFont: "ibm-plex" as const,
      videoTitleMode: "parentheses" as const,
      videoTitleDelimiter: " - ",
      videoEncoder: "nvenc" as const,
      videoBatchSaveCovers: true,
      videoStyle16x9: {
        ...INITIAL_VIDEO_STATE.videoStyle16x9,
        activeColor: "#ffe082",
      },
      videoIntroCover16x9: {
        ...INITIAL_VIDEO_STATE.videoIntroCover16x9,
        coverMode: "full" as const,
        titleFontSize: 124,
      },
    };

    const snap = captureVideoSnapshot(customState);
    customState.videoPhotoPaths.push("C:/photos/mutated.jpg");
    customState.videoStyle16x9.activeColor = "#000000";

    expect(snap.videoPhotoPaths).toEqual(["C:/photos/1.jpg", "C:/photos/2.jpg"]);
    expect(snap.videoStyle16x9.activeColor).toBe("#ffe082");
    expect(snap.videoBatchSaveCovers).toBe(true);
    expect(snap.videoTitleMode).toBe("parentheses");
    expect(snap.videoEncoder).toBe("nvenc");
    expect(snap.videoIntroCover16x9.titleFontSize).toBe(124);

    const restored = snapshotToVideoPatch({
      videoPhotoPaths: ["C:/only.jpg"],
      videoUse1x1: false,
      videoBatchSaveCovers: true,
    });
    expect(restored.videoPhotoPaths).toEqual(["C:/only.jpg"]);
    expect(restored.videoUse1x1).toBe(false);
    expect(restored.videoUse16x9).toBe(INITIAL_VIDEO_STATE.videoUse16x9);
    expect(restored.videoFont).toBe(INITIAL_VIDEO_STATE.videoFont);
    expect(restored.videoBatchSaveCovers).toBe(true);
  });

  it("supports create, upsert, update, rename, find, and delete CRUD operations", () => {
    const baseSnap = captureVideoSnapshot(INITIAL_VIDEO_STATE);
    const p1 = createAutopilotProfile({
      id: "job-1",
      name: "Dhamma 2545",
      folderPath: "C:/OneDrive/Dhamma2545",
      outputDir: "D:/Out/2545",
      video: baseSnap,
      nowIso: "2026-12-29T01:00:00.000Z",
    });
    const p2 = createAutopilotProfile({
      id: "job-2",
      name: "Case Study",
      folderPath: "C:/OneDrive/CaseStudy",
      outputDir: "",
      video: { ...baseSnap, videoUse9x16: false },
      nowIso: "2026-12-29T02:00:00.000Z",
    });

    let list = upsertAutopilotProfile([], p1);
    list = upsertAutopilotProfile(list, p2);
    expect(list).toHaveLength(2);
    expect(findAutopilotProfile(list, "job-2")?.name).toBe("Case Study");

    list = renameAutopilotProfile(list, "job-1", "  Dhamma 2545 (Main)  ");
    expect(findAutopilotProfile(list, "job-1")?.name).toBe("Dhamma 2545 (Main)");

    list = renameAutopilotProfile(list, "job-1", "   ");
    expect(findAutopilotProfile(list, "job-1")?.name).toBe("Dhamma 2545 (Main)");

    list = updateAutopilotProfile(list, "job-2", {
      outputDir: "D:/Out/Case",
      video: { ...baseSnap, videoBatchSaveCovers: true },
    });
    expect(findAutopilotProfile(list, "job-2")?.outputDir).toBe("D:/Out/Case");
    expect(
      findAutopilotProfile(list, "job-2")?.video.videoBatchSaveCovers,
    ).toBe(true);

    list = deleteAutopilotProfile(list, "job-1");
    expect(list.map((p) => p.id)).toEqual(["job-2"]);
    expect(findAutopilotProfile(list, "job-1")).toBeNull();
  });

  it("persists and loads profiles + activeProfileId via storage, tolerating corrupt data", () => {
    const storage = makeMemoryStorage();
    const p = createAutopilotProfile({
      id: "job-a",
      name: "Series A",
      folderPath: "C:/OneDrive/SeriesA",
      outputDir: "D:/Renders/SeriesA",
      video: captureVideoSnapshot({
        ...INITIAL_VIDEO_STATE,
        videoPhotoPaths: ["C:/img/a.jpg"],
        videoBatchSaveCovers: true,
      }),
    });

    saveAutopilotProfiles([p], storage);
    saveActiveAutopilotProfileId("job-a", storage);

    const loaded = loadAutopilotProfiles(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe("Series A");
    expect(loaded[0].folderPath).toBe("C:/OneDrive/SeriesA");
    expect(loaded[0].outputDir).toBe("D:/Renders/SeriesA");
    expect(loaded[0].video.videoPhotoPaths).toEqual(["C:/img/a.jpg"]);
    expect(loaded[0].video.videoBatchSaveCovers).toBe(true);
    expect(loadActiveAutopilotProfileId(storage)).toBe("job-a");

    saveActiveAutopilotProfileId(null, storage);
    expect(loadActiveAutopilotProfileId(storage)).toBeNull();

    storage.setItem(AUTOPILOT_PROFILES_KEY, "{broken");
    expect(loadAutopilotProfiles(storage)).toEqual([]);
  });

  it("suggests deduplicated profile names from folder paths", () => {
    expect(suggestProfileName("C:\\OneDrive\\Dhamma2545\\", [])).toBe(
      "Dhamma2545",
    );
    expect(
      suggestProfileName("C:/OneDrive/Dhamma2545", ["Dhamma2545"]),
    ).toBe("Dhamma2545 (2)");
    expect(
      suggestProfileName("C:/OneDrive/Dhamma2545", [
        "dhamma2545",
        "Dhamma2545 (2)",
      ]),
    ).toBe("Dhamma2545 (3)");
    expect(suggestProfileName("", [], "Autopilot Job")).toBe("Autopilot Job");
  });
});
