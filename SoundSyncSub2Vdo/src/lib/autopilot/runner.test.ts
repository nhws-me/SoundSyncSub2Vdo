import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LONG_STYLE, DEFAULT_SHORT_STYLE } from "../ambient/types";
import { DEFAULT_INTRO_COVER_CONFIG } from "../ambient/coverIntro";
import type { SubtitleDisplayConfig } from "../ambient/subtitleMode";
import {
  buildAutopilotRenderRequest,
  resolveAutopilotDescription,
  runAutopilotQueue,
  type AutopilotRenderRequest,
  type AutopilotUploadRequest,
  type AutopilotVideoStoreState,
} from "./runner";
import { createHostLock } from "./state";
import type { AutopilotFileOps } from "./storage";
import {
  createEmptyAutopilotState,
  type AutopilotItem,
  type AutopilotState,
} from "./types";

const FOLDER = "C:\\Users\\kitti\\OneDrive\\DhammaProject";

const MOCK_SUBTITLE_CONFIG: SubtitleDisplayConfig = {
  mode: "lyrics",
  lyricsAlign: "center",
  lyricsStyle: "wave",
  lyricsBlockBackdrop: false,
  subtitleStyle: "static",
  fontSize: null,
};

function makeMockVideoState(
  overrides: Partial<AutopilotVideoStoreState> = {},
): AutopilotVideoStoreState {
  return {
    settings: {
      alignment: { pythonPath: "C:\\venv\\python.exe" },
    },
    videoPhotoPath: "C:\\photos\\bg1.jpg",
    videoPhotoPaths: ["C:\\photos\\bg1.jpg", "C:\\photos\\bg2.jpg"],
    videoUse16x9: true,
    videoUse1x1: false,
    videoUse9x16: false,
    videoLayouts16x9: ["blend"],
    videoLayouts1x1: ["center"],
    videoLayouts9x16: ["bottom"],
    videoThemes16x9: ["amber"],
    videoThemes1x1: ["midnight"],
    videoThemes9x16: ["jade"],
    videoStyle16x9: { ...DEFAULT_LONG_STYLE },
    videoStyle1x1: { ...DEFAULT_SHORT_STYLE },
    videoStyle9x16: { ...DEFAULT_SHORT_STYLE },
    videoSubtitle16x9: { ...MOCK_SUBTITLE_CONFIG },
    videoSubtitle1x1: { ...MOCK_SUBTITLE_CONFIG },
    videoSubtitle9x16: { ...MOCK_SUBTITLE_CONFIG },
    videoIntroCover16x9: { ...DEFAULT_INTRO_COVER_CONFIG },
    videoIntroCover1x1: { ...DEFAULT_INTRO_COVER_CONFIG },
    videoIntroCover9x16: { ...DEFAULT_INTRO_COVER_CONFIG },
    videoCoverPhoto16x9: "C:\\photos\\cover16x9.jpg",
    videoCoverPhoto1x1: "",
    videoCoverPhoto9x16: "",
    videoTitleOverride16x9: "",
    videoTitleOverride1x1: "",
    videoTitleOverride9x16: "",
    videoFont: "sarabun",
    videoSpeaker: "หลวงพ่อ",
    videoFps: 30,
    videoCycleSecs: 20,
    videoEncoder: "auto",
    videoIntroCard: true,
    videoIntroCue: 0,
    videoTitleMode: "full",
    videoTitleDelimiter: "",
    videoOutDir: "",
    ...overrides,
  } as unknown as AutopilotVideoStoreState;
}

function makeItem(overrides: Partial<AutopilotItem> = {}): AutopilotItem {
  return {
    relPath: "001-100/EP.001 Story One.mp3",
    srtRelPath: "001-100/EP.001 Story One.srt",
    title: "EP.001 Story One",
    included: true,
    status: "pending",
    publishAt: "2027-01-03T12:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function createVirtualFs(initialFiles: Record<string, string>) {
  const files = new Map<string, string>(
    Object.entries(initialFiles).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const deletedPaths: string[] = [];

  const fileOps: AutopilotFileOps = {
    exists: vi.fn(async (p: string) => files.has(p.toLowerCase())),
    readText: vi.fn(async (p: string) => {
      const val = files.get(p.toLowerCase());
      if (val === undefined) throw new Error(`ENOENT: ${p}`);
      return val;
    }),
    writeText: vi.fn(async (p: string, contents: string) => {
      files.set(p.toLowerCase(), contents);
    }),
    deleteFile: vi.fn(async (p: string) => {
      deletedPaths.push(p);
      return files.delete(p.toLowerCase());
    }),
  };

  return { files, deletedPaths, fileOps };
}

const SAMPLE_SRT = `1
00:00:00,000 --> 00:00:03,000
บรรทัดที่หนึ่งจากซับ

2
00:00:03,000 --> 00:00:06,000
บรรทัดที่สองจากซับ
`;

describe("buildAutopilotRenderRequest", () => {
  it("builds render payload from VideoTab design settings via videoJobBuilder", () => {
    const videoState = makeMockVideoState();
    const item = makeItem();
    const req = buildAutopilotRenderRequest(
      videoState,
      item,
      FOLDER,
      SAMPLE_SRT,
      { prevPhotoOrder: ["C:\\photos\\bg2.jpg", "C:\\photos\\bg1.jpg"] },
    );

    expect(req.pythonPath).toBe("C:\\venv\\python.exe");
    expect(req.mediaPath).toBe(
      `${FOLDER}\\001-100\\EP.001 Story One.mp3`,
    );
    expect(req.outDir).toBe(`${FOLDER}\\001-100`);
    expect(req.photoPath).toBe("C:\\photos\\bg1.jpg|C:\\photos\\bg2.jpg");
    expect(req.jobs).toHaveLength(1);
    expect(req.jobs[0].mode).toBe("long");
    expect(req.jobs[0].introPhoto).toBe("C:\\photos\\cover16x9.jpg");
    expect(req.prevPhotoOrder).toEqual([
      "C:\\photos\\bg2.jpg",
      "C:\\photos\\bg1.jpg",
    ]);
  });
});

describe("resolveAutopilotDescription", () => {
  it("prefers sibling .txt over .srt and prepends descriptionPrefix", async () => {
    const { fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001 Story One.txt`]: "ข้อความเต็มจากไฟล์ TXT",
      [`${FOLDER}\\001-100\\EP.001 Story One.srt`]: SAMPLE_SRT,
    });
    const desc = await resolveAutopilotDescription(
      FOLDER,
      makeItem(),
      "คำนำช่องธรรมะ",
      fileOps,
    );
    expect(desc).toBe("คำนำช่องธรรมะ\n\nข้อความเต็มจากไฟล์ TXT");
  });

  it("falls back to parsed .srt text when sibling .txt is missing", async () => {
    const { fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001 Story One.srt`]: SAMPLE_SRT,
    });
    const desc = await resolveAutopilotDescription(
      FOLDER,
      makeItem(),
      "คำนำ",
      fileOps,
    );
    expect(desc).toBe("คำนำ\n\nบรรทัดที่หนึ่งจากซับ\nบรรทัดที่สองจากซับ");
  });
});

describe("runAutopilotQueue", () => {
  it("runs render -> upload sequentially, checkpoints every stage, and keeps .mp4 by default", async () => {
    const ep1 = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
      title: "ตอนที่ 1",
      publishAt: "2027-01-03T12:00:00.000Z",
    });
    const ep2 = makeItem({
      relPath: "001-100/EP.002.mp3",
      srtRelPath: "001-100/EP.002.srt",
      title: "ตอนที่ 2",
      publishAt: "2027-01-04T12:00:00.000Z",
    });

    const { files, deletedPaths, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.001.txt`]: "คำอธิบายจากไฟล์ TXT ตอนที่ 1",
      [`${FOLDER}\\001-100\\EP.002.srt`]: SAMPLE_SRT,
    });

    const savedSnapshots: AutopilotState[] = [];
    const renderCalls: AutopilotRenderRequest[] = [];
    const uploadCalls: AutopilotUploadRequest[] = [];

    const initialState: AutopilotState = {
      ...createEmptyAutopilotState("2026-12-29T00:00:00.000Z"),
      deleteMp4AfterUpload: false,
      youtube: {
        ...createEmptyAutopilotState().youtube,
        privacyStatus: "public",
        descriptionPrefix: "ช่องธรรมะ",
        tags: "ธรรมะ, เคสสตั๊ดดี้",
        playlistId: "PL-123",
      },
      items: [ep1, ep2],
    };

    let tick = 0;
    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState,
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      sessionId: "sess-1",
      heartbeatIntervalMs: 0,
      deps: {
        fileOps,
        now: () => new Date(Date.UTC(2026, 11, 29, 10, 0, tick++)),
        saveState: async (_dir, snapshot) => {
          savedSnapshots.push(structuredClone(snapshot));
          return `${FOLDER}\\autopilot-state.json`;
        },
        renderAmbientVideo: async (req) => {
          renderCalls.push(req);
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4_BYTES");
          return {
            files: [mp4],
            lastPhotoOrder: ["C:\\photos\\bg2.jpg", "C:\\photos\\bg1.jpg"],
          };
        },
        uploadYouTubeVideo: async (req) => {
          uploadCalls.push(req);
          const idx = uploadCalls.length;
          return {
            videoId: `vid-${idx}`,
            url: `https://youtu.be/vid-${idx}`,
          };
        },
      },
    });

    expect(result.stopReason).toBe("completed");
    expect(result.processed).toBe(2);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.skippedRender).toBe(0);

    // Checkpoints: lock acquired, ep1 (rendering, rendered, uploading, done), ep2 (rendering, rendered, uploading, done), lock released
    expect(savedSnapshots.length).toBe(10);
    expect(savedSnapshots[0].lock?.activeHost).toBe("PC-MAIN");
    expect(savedSnapshots[savedSnapshots.length - 1].lock).toBeNull();

    // Ep 1 used .txt, Ep 2 fell back to .srt; both forced privacy="private" because publishAt is set
    expect(uploadCalls[0].description).toContain("คำอธิบายจากไฟล์ TXT ตอนที่ 1");
    expect(uploadCalls[0].privacyStatus).toBe("private");
    expect(uploadCalls[0].options.publishAt).toBe("2027-01-03T12:00:00.000Z");
    expect(uploadCalls[0].options.playlistId).toBe("PL-123");

    expect(uploadCalls[1].description).toContain("บรรทัดที่หนึ่งจากซับ");
    expect(uploadCalls[1].options.publishAt).toBe("2027-01-04T12:00:00.000Z");

    // prevPhotoOrder carried from ep1 to ep2
    expect(renderCalls[1].prevPhotoOrder).toEqual([
      "C:\\photos\\bg2.jpg",
      "C:\\photos\\bg1.jpg",
    ]);

    // deleteMp4AfterUpload is OFF -> MP4 files preserved for Spotify Podcast
    expect(deletedPaths).toEqual([]);
    expect(result.state.items[0].status).toBe("done");
    expect(result.state.items[0].videoId).toBe("vid-1");
    expect(result.state.items[1].status).toBe("done");
    expect(result.state.items[1].videoId).toBe("vid-2");
  });

  it("resumes without re-rendering when .mp4 already exists on disk", async () => {
    const existingMp4Rel = "001-100/EP.001_16x9.mp4";
    const existingMp4Abs = `${FOLDER}\\001-100\\EP.001_16x9.mp4`;
    const { fileOps } = createVirtualFs({
      [existingMp4Abs]: "ALREADY_RENDERED_MP4",
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
    });

    const renderSpy = vi.fn();
    const uploadSpy = vi.fn(async () => ({
      videoId: "vid-resumed",
      url: "https://youtu.be/vid-resumed",
    }));

    const initialState: AutopilotState = {
      ...createEmptyAutopilotState(),
      items: [
        makeItem({
          relPath: "001-100/EP.001.mp3",
          srtRelPath: "001-100/EP.001.srt",
          outputRelPath: existingMp4Rel,
          status: "rendered",
        }),
        makeItem({
          relPath: "001-100/EP.000.mp3",
          srtRelPath: "001-100/EP.000.srt",
          status: "done",
        }),
      ],
    };

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState,
      videoState: makeMockVideoState(),
      hostId: "PC-B",
      heartbeatIntervalMs: 0,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: renderSpy,
        uploadYouTubeVideo: uploadSpy,
      },
    });

    expect(result.stopReason).toBe("completed");
    expect(result.skippedRender).toBe(1);
    expect(result.succeeded).toBe(1);
    expect(renderSpy).not.toHaveBeenCalled();
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(result.state.items[0].status).toBe("done");
    expect(result.state.items[0].videoId).toBe("vid-resumed");
  });

  it("auto-pauses immediately on YouTube quotaExceeded and preserves rendered checkpoint", async () => {
    const ep1 = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
    });
    const ep2 = makeItem({
      relPath: "001-100/EP.002.mp3",
      srtRelPath: "001-100/EP.002.srt",
    });
    const ep3 = makeItem({
      relPath: "001-100/EP.003.mp3",
      srtRelPath: "001-100/EP.003.srt",
    });

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.002.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.003.srt`]: SAMPLE_SRT,
    });

    const onQuotaPaused = vi.fn();
    let uploadAttempt = 0;

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep1, ep2, ep3],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      callbacks: { onQuotaPaused },
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => {
          uploadAttempt++;
          if (uploadAttempt === 1) {
            return { videoId: "vid-1", url: "https://youtu.be/vid-1" };
          }
          throw new Error(
            'YouTube API HTTP 403: {"error":{"errors":[{"reason":"quotaExceeded"}]}}',
          );
        },
      },
    });

    expect(result.stopReason).toBe("quota-exceeded");
    expect(result.quotaError).toContain("quotaExceeded");
    expect(result.succeeded).toBe(1);
    expect(result.processed).toBe(2);
    expect(onQuotaPaused).toHaveBeenCalledTimes(1);

    // Ep1 done, Ep2 kept as "rendered" (ready for next-day upload without re-render), Ep3 untouched
    expect(result.state.items[0].status).toBe("done");
    expect(result.state.items[1].status).toBe("rendered");
    expect(result.state.items[1].outputRelPath).toBeTruthy();
    expect(result.state.items[2].status).toBe("pending");
    expect(result.state.lock).toBeNull();
  });

  it("isolates per-episode errors so subsequent items continue, and supports targeted retry", async () => {
    const ep1 = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
    });
    const ep2 = makeItem({
      relPath: "001-100/EP.002.mp3",
      srtRelPath: "001-100/EP.002.srt",
    });

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.002.srt`]: SAMPLE_SRT,
    });

    const onItemError = vi.fn();
    let failFirst = true;

    const firstRun = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep1, ep2],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      callbacks: { onItemError },
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          if (failFirst && req.mediaPath.includes("EP.001")) {
            throw new Error("ffmpeg exited with code 1");
          }
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => ({
          videoId: "vid-ok",
          url: "https://youtu.be/vid-ok",
        }),
      },
    });

    expect(firstRun.stopReason).toBe("completed");
    expect(firstRun.failed).toBe(1);
    expect(firstRun.succeeded).toBe(1);
    expect(onItemError).toHaveBeenCalledTimes(1);
    expect(firstRun.state.items[0].status).toBe("failed");
    expect(firstRun.state.items[0].error).toContain("ffmpeg exited");
    expect(firstRun.state.items[1].status).toBe("done");

    // Targeted retry of only the failed episode
    failFirst = false;
    const retryRun = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: firstRun.state,
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      retryFailed: true,
      onlyRelPaths: [ep1.relPath],
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => ({
          videoId: "vid-retried",
          url: "https://youtu.be/vid-retried",
        }),
      },
    });

    expect(retryRun.processed).toBe(1);
    expect(retryRun.succeeded).toBe(1);
    expect(retryRun.state.items[0].status).toBe("done");
    expect(retryRun.state.items[0].videoId).toBe("vid-retried");
    expect(retryRun.state.items[0].error).toBeUndefined();
  });

  it("deletes rendered .mp4 after upload only when deleteMp4AfterUpload is true", async () => {
    const ep1 = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
    });

    const { files, deletedPaths, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
    });

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        deleteMp4AfterUpload: true,
        items: [ep1],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => ({
          videoId: "vid-clean",
          url: "https://youtu.be/vid-clean",
        }),
      },
    });

    expect(result.succeeded).toBe(1);
    expect(deletedPaths).toHaveLength(1);
    expect(deletedPaths[0]).toMatch(/_16x9\.mp4$/);
  });

  it("refuses to start when another PC holds a fresh lock and refreshes heartbeat while running", async () => {
    const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);
    const activeOtherLock = createHostLock(
      "PC-OTHER",
      "sess-other",
      new Date(nowMs - 10_000).toISOString(),
    );

    const blocked = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        lock: activeOtherLock,
        items: [makeItem()],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      deps: {
        now: () => new Date(nowMs),
      },
    });

    expect(blocked.stopReason).toBe("locked-by-other");
    expect(blocked.lockConflict?.isLockedByOther).toBe(true);
    expect(blocked.processed).toBe(0);

    // Heartbeat refresh while running + lock released on finish
    let intervalCallback: (() => void) | null = null;
    const clearIntervalSpy = vi.fn();
    let clockMs = nowMs;
    const heartbeatTimestamps: string[] = [];

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001 Story One.srt`]: SAMPLE_SRT,
    });

    const ran = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [makeItem()],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 30_000,
      deps: {
        fileOps,
        now: () => new Date(clockMs),
        setIntervalFn: ((cb: () => void) => {
          intervalCallback = cb;
          return 999 as unknown as ReturnType<typeof globalThis.setInterval>;
        }) as typeof globalThis.setInterval,
        clearIntervalFn: clearIntervalSpy as unknown as typeof globalThis.clearInterval,
        saveState: async (_dir, snap) => {
          if (snap.lock?.heartbeatAt) {
            heartbeatTimestamps.push(snap.lock.heartbeatAt);
          }
          return `${FOLDER}\\autopilot-state.json`;
        },
        renderAmbientVideo: async (req) => {
          // Simulate a heartbeat tick mid-render
          clockMs += 30_000;
          intervalCallback?.();
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => ({
          videoId: "vid-hb",
          url: "https://youtu.be/vid-hb",
        }),
      },
    });

    expect(ran.stopReason).toBe("completed");
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    expect(new Set(heartbeatTimestamps).size).toBeGreaterThanOrEqual(2);
    expect(ran.state.lock).toBeNull();
  });

  it("stops cleanly on AbortSignal between render and upload without losing rendered checkpoint", async () => {
    const controller = new AbortController();
    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001 Story One.srt`]: SAMPLE_SRT,
    });
    const uploadSpy = vi.fn();

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [makeItem()],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      signal: controller.signal,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          controller.abort();
          return { files: [mp4] };
        },
        uploadYouTubeVideo: uploadSpy,
      },
    });

    expect(result.stopReason).toBe("aborted");
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(result.state.items[0].status).toBe("rendered");
    expect(result.state.items[0].outputRelPath).toBeTruthy();
    expect(result.state.lock).toBeNull();
  });
});
