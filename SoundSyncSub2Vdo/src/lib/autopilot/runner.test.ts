import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LONG_STYLE, DEFAULT_SHORT_STYLE } from "../ambient/types";
import { DEFAULT_INTRO_COVER_CONFIG } from "../ambient/coverIntro";
import type { SubtitleDisplayConfig } from "../ambient/subtitleMode";
import {
  buildAutopilotCoverExportRequest,
  buildAutopilotRenderRequest,
  resolveAutopilotDescription,
  resolveAutopilotInVideoTitle,
  runAutopilotQueue,
  type AutopilotActiveLanes,
  type AutopilotCoverExportRequest,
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
    videoBatchSaveCovers: false,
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

  it("always applies VideoTab videoTitleMode/videoTitleDelimiter to in-video title while keeping full title for YouTube", () => {
    const item = makeItem({
      relPath: "001-100/EP.082 มีท้องและถูกทิ้ง.mp3",
      srtRelPath: "001-100/EP.082 มีท้องและถูกทิ้ง.srt",
      title: "EP.082 มีท้องและถูกทิ้ง",
    });

    const stripReq = buildAutopilotRenderRequest(
      makeMockVideoState({ videoTitleMode: "strip-prefix" }),
      item,
      FOLDER,
      SAMPLE_SRT,
    );
    expect(stripReq.title).toBe("มีท้องและถูกทิ้ง");
    expect(stripReq.jobs[0].title).toBe("มีท้องและถูกทิ้ง");
    expect(stripReq.outName).toBe("EP.082 มีท้องและถูกทิ้ง");

    const delimItem = makeItem({
      relPath: "001-100/EP.082 - เรื่องจริง.mp3",
      srtRelPath: "001-100/EP.082 - เรื่องจริง.srt",
      title: "EP.082 - เรื่องจริง",
    });
    const delimReq = buildAutopilotRenderRequest(
      makeMockVideoState({
        videoTitleMode: "after-delimiter",
        videoTitleDelimiter: "-",
      }),
      delimItem,
      FOLDER,
      SAMPLE_SRT,
    );
    expect(delimReq.title).toBe("เรื่องจริง");
    expect(delimReq.outName).toBe("EP.082 - เรื่องจริง");
    expect(
      resolveAutopilotInVideoTitle(
        "EP.082",
        `${FOLDER}\\001-100\\EP.082.mp3`,
        "strip-prefix",
        "",
      ),
    ).toBe("EP.082");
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

  it("auto-pauses immediately on YouTube quotaExceeded, cancels in-flight render, and preserves rendered checkpoint", async () => {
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
    let rejectEp3Render!: (err: Error) => void;
    let ep3RenderStarted!: () => void;
    const ep3RenderStartedPromise = new Promise<void>((r) => {
      ep3RenderStarted = r;
    });
    const cancelRenderSpy = vi.fn(async () => {
      rejectEp3Render?.(new Error("Render cancelled"));
    });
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
        cancelAmbientVideo: cancelRenderSpy,
        renderAmbientVideo: async (req) => {
          if (req.mediaPath.includes("EP.003")) {
            ep3RenderStarted();
            return await new Promise((_, reject) => {
              rejectEp3Render = reject;
            });
          }
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => {
          uploadAttempt++;
          if (uploadAttempt === 1) {
            return { videoId: "vid-1", url: "https://youtu.be/vid-1" };
          }
          // Wait until EP.003 is actively rendering so we verify both lanes stop together
          await ep3RenderStartedPromise;
          throw new Error(
            'YouTube API HTTP 403: {"error":{"errors":[{"reason":"quotaExceeded"}]}}',
          );
        },
      },
    });

    expect(result.stopReason).toBe("quota-exceeded");
    expect(result.quotaError).toContain("quotaExceeded");
    expect(result.succeeded).toBe(1);
    expect(onQuotaPaused).toHaveBeenCalledTimes(1);
    expect(cancelRenderSpy).toHaveBeenCalledTimes(1);

    // Ep1 done, Ep2 kept as "rendered" (ready for next-day upload without re-render), Ep3 reverted to "pending"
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

  it("runs render and upload concurrently in 2 lanes and enforces maxRenderedBuffer = 2 backpressure", async () => {
    const items = [1, 2, 3, 4, 5].map((n) =>
      makeItem({
        relPath: `001-100/EP.00${n}.mp3`,
        srtRelPath: `001-100/EP.00${n}.srt`,
        title: `EP.00${n} Story`,
        publishAt: `2027-01-0${n}T12:00:00.000Z`,
      }),
    );

    const { files, fileOps } = createVirtualFs(
      Object.fromEntries(
        items.map((it) => [`${FOLDER}\\${it.srtRelPath.replace(/\//g, "\\")}`, SAMPLE_SRT]),
      ),
    );

    let releaseEp1Upload!: () => void;
    const ep1UploadGate = new Promise<void>((r) => {
      releaseEp1Upload = r;
    });
    let ep3Rendered!: () => void;
    const ep3RenderedPromise = new Promise<void>((r) => {
      ep3Rendered = r;
    });

    const renderedOrder: string[] = [];
    const laneSnapshots: AutopilotActiveLanes[] = [];
    let sawConcurrentRenderDuringEp1Upload = false;
    let ep1Uploading = false;

    const runPromise = runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        schedule: {
          startDate: "2027-01-01",
          times: ["19:00"],
          intervalDays: 1,
          timezoneOffset: "+07:00",
        },
        items,
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      maxRenderedBuffer: 2,
      callbacks: {
        onActiveLanesChange: (lanes) => laneSnapshots.push({ ...lanes }),
      },
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          if (ep1Uploading) sawConcurrentRenderDuringEp1Upload = true;
          renderedOrder.push(req.outName);
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          if (req.outName.includes("EP.003")) ep3Rendered();
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async (req) => {
          if (req.title.includes("EP.001")) {
            ep1Uploading = true;
            await ep1UploadGate;
            ep1Uploading = false;
          }
          return {
            videoId: `vid-${req.title}`,
            url: `https://youtu.be/${req.title}`,
          };
        },
      },
    });

    // Wait until EP.003 finishes rendering while EP.001 is still uploading.
    await ep3RenderedPromise;
    await new Promise((r) => setTimeout(r, 20));

    // Backpressure: EP.001 is uploading, EP.002 & EP.003 fill buffer (2), so EP.004 must NOT start yet!
    expect(renderedOrder).toEqual([
      "EP.001",
      "EP.002",
      "EP.003",
    ]);
    expect(sawConcurrentRenderDuringEp1Upload).toBe(true);

    // Release EP.001 upload -> pipeline drains remaining items cleanly.
    releaseEp1Upload();
    const result = await runPromise;

    expect(result.stopReason).toBe("completed");
    expect(result.succeeded).toBe(5);
    expect(renderedOrder).toEqual([
      "EP.001",
      "EP.002",
      "EP.003",
      "EP.004",
      "EP.005",
    ]);
    expect(laneSnapshots.some((l) => l.bufferedCount === 2)).toBe(true);
    // Auto-advanced schedule.startDate past the last uploaded date (2027-01-05 -> 2027-01-06)
    expect(result.state.schedule.startDate).toBe("2027-01-06");
  });

  it("supports graceful stopAfterCurrent without cancelling in-flight jobs", async () => {
    const items = [1, 2, 3].map((n) =>
      makeItem({
        relPath: `001-100/EP.00${n}.mp3`,
        srtRelPath: `001-100/EP.00${n}.srt`,
        title: `EP.00${n}`,
        publishAt: `2027-01-0${n}T12:00:00.000Z`,
      }),
    );

    const { files, fileOps } = createVirtualFs(
      Object.fromEntries(
        items.map((it) => [`${FOLDER}\\${it.srtRelPath.replace(/\//g, "\\")}`, SAMPLE_SRT]),
      ),
    );

    const gracefulController = new AbortController();
    const cancelRenderSpy = vi.fn(async () => {});
    const cancelUploadSpy = vi.fn(async () => {});

    let releaseEp1Upload!: () => void;
    const ep1UploadGate = new Promise<void>((r) => {
      releaseEp1Upload = r;
    });
    let releaseEp2Render!: () => void;
    const ep2RenderGate = new Promise<void>((r) => {
      releaseEp2Render = r;
    });
    let bothInFlight!: () => void;
    let inFlightCount = 0;
    const bothInFlightPromise = new Promise<void>((r) => {
      bothInFlight = r;
    });
    const markInFlight = () => {
      inFlightCount++;
      if (inFlightCount === 2) bothInFlight();
    };

    const runPromise = runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        schedule: {
          startDate: "2027-01-01",
          times: ["19:00"],
          intervalDays: 1,
          timezoneOffset: "+07:00",
        },
        items,
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      stopAfterCurrentSignal: gracefulController.signal,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        cancelAmbientVideo: cancelRenderSpy,
        cancelYouTubeUpload: cancelUploadSpy,
        renderAmbientVideo: async (req) => {
          if (req.outName.includes("EP.002")) {
            markInFlight();
            await ep2RenderGate;
          }
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async (req) => {
          if (req.title.includes("EP.001")) {
            markInFlight();
            await ep1UploadGate;
          }
          return { videoId: "vid-1", url: "https://youtu.be/vid-1" };
        },
      },
    });

    await bothInFlightPromise;
    // Trigger graceful stop while EP.001 is uploading and EP.002 is rendering
    gracefulController.abort();
    releaseEp1Upload();
    releaseEp2Render();

    const result = await runPromise;
    expect(result.stopReason).toBe("stopped-gracefully");
    expect(cancelRenderSpy).not.toHaveBeenCalled();
    expect(cancelUploadSpy).not.toHaveBeenCalled();
    // EP.001 finished uploading, EP.002 finished rendering (checkpointed), EP.003 never started
    expect(result.state.items[0].status).toBe("done");
    expect(result.state.items[1].status).toBe("rendered");
    expect(result.state.items[2].status).toBe("pending");
    // schedule.startDate advanced from 2027-01-01 -> 2027-01-02 after EP.001 finished
    expect(result.state.schedule.startDate).toBe("2027-01-02");
  });

  it("immediate abort calls cancelAmbientVideo + cancelYouTubeUpload and reverts interrupted items cleanly", async () => {
    const items = [1, 2].map((n) =>
      makeItem({
        relPath: `001-100/EP.00${n}.mp3`,
        srtRelPath: `001-100/EP.00${n}.srt`,
        title: `EP.00${n}`,
      }),
    );

    const { files, fileOps } = createVirtualFs(
      Object.fromEntries(
        items.map((it) => [`${FOLDER}\\${it.srtRelPath.replace(/\//g, "\\")}`, SAMPLE_SRT]),
      ),
    );

    const abortController = new AbortController();
    let rejectEp2Render!: (err: Error) => void;
    let rejectEp1Upload!: (err: Error) => void;
    let bothActive!: () => void;
    let activeCount = 0;
    const bothActivePromise = new Promise<void>((r) => {
      bothActive = r;
    });
    const markActive = () => {
      activeCount++;
      if (activeCount === 2) bothActive();
    };

    const cancelRenderSpy = vi.fn(async () => {
      rejectEp2Render?.(new Error("Render cancelled"));
    });
    const cancelUploadSpy = vi.fn(async () => {
      rejectEp1Upload?.(new Error("Upload cancelled"));
    });

    const runPromise = runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items,
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      signal: abortController.signal,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        cancelAmbientVideo: cancelRenderSpy,
        cancelYouTubeUpload: cancelUploadSpy,
        renderAmbientVideo: async (req) => {
          if (req.outName.includes("EP.002")) {
            markActive();
            return await new Promise((_, reject) => {
              rejectEp2Render = reject;
            });
          }
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async () => {
          markActive();
          return await new Promise((_, reject) => {
            rejectEp1Upload = reject;
          });
        },
      },
    });

    await bothActivePromise;
    abortController.abort();

    const result = await runPromise;
    expect(result.stopReason).toBe("aborted");
    expect(cancelRenderSpy).toHaveBeenCalledTimes(1);
    expect(cancelUploadSpy).toHaveBeenCalledTimes(1);
    // EP.001 was mid-upload -> reverts to rendered; EP.002 was mid-render -> reverts to pending
    expect(result.state.items[0].status).toBe("rendered");
    expect(result.state.items[1].status).toBe("pending");
    expect(result.state.lock).toBeNull();
  });

  it("applies videoTitleMode identically to cover/in-video title AND YouTube upload title while keeping file names intact", async () => {
    const ep = makeItem({
      relPath: "001-100/EP.081 มีท้องและถูกทิ้ง.mp3",
      srtRelPath: "001-100/EP.081 มีท้องและถูกทิ้ง.srt",
      title: "EP.081 มีท้องและถูกทิ้ง",
    });

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.081 มีท้องและถูกทิ้ง.srt`]: SAMPLE_SRT,
    });

    const renderCalls: AutopilotRenderRequest[] = [];
    const uploadCalls: AutopilotUploadRequest[] = [];

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep],
      },
      videoState: makeMockVideoState({ videoTitleMode: "strip-prefix" }),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          renderCalls.push(req);
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async (req) => {
          uploadCalls.push(req);
          return { videoId: "vid-81", url: "https://youtu.be/vid-81" };
        },
      },
    });

    expect(result.succeeded).toBe(1);
    expect(renderCalls[0].title).toBe("มีท้องและถูกทิ้ง");
    expect(renderCalls[0].jobs[0].title).toBe("มีท้องและถูกทิ้ง");
    expect(renderCalls[0].outName).toBe("EP.081 มีท้องและถูกทิ้ง");
    expect(uploadCalls[0].title).toBe("มีท้องและถูกทิ้ง");
  });

  it("auto-exports .jpg cover when videoBatchSaveCovers is true, preserves .jpg even with deleteMp4AfterUpload, and skips cover when render is skipped", async () => {
    const ep1 = makeItem({
      relPath: "001-100/EP.081 มีท้องและถูกทิ้ง.mp3",
      srtRelPath: "001-100/EP.081 มีท้องและถูกทิ้ง.srt",
      title: "EP.081 มีท้องและถูกทิ้ง",
    });
    const ep2 = makeItem({
      relPath: "001-100/EP.082 เดิมมีอยู่แล้ว.mp3",
      srtRelPath: "001-100/EP.082 เดิมมีอยู่แล้ว.srt",
      title: "EP.082 เดิมมีอยู่แล้ว",
      status: "rendered",
      outputRelPath: "001-100/EP.082 เดิมมีอยู่แล้ว_16x9.mp4",
    });

    const { files, deletedPaths, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.081 มีท้องและถูกทิ้ง.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.082 เดิมมีอยู่แล้ว.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.082 เดิมมีอยู่แล้ว_16x9.mp4`]: "EXISTING_MP4",
    });

    const coverCalls: AutopilotCoverExportRequest[] = [];
    const logs: Array<{ msg: string; level?: string }> = [];

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        deleteMp4AfterUpload: true,
        items: [ep1, ep2],
      },
      videoState: makeMockVideoState({
        videoTitleMode: "strip-prefix",
        videoBatchSaveCovers: true,
      }),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      callbacks: {
        onLog: (msg, level) => logs.push({ msg, level }),
      },
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        exportAmbientCover: async (req) => {
          coverCalls.push(req);
          const jpg = `${req.outDir}\\${req.outName}_cover_16x9.jpg`;
          files.set(jpg.toLowerCase(), "JPG");
          return [jpg];
        },
        uploadYouTubeVideo: async () => ({
          videoId: "vid-ok",
          url: "https://youtu.be/vid-ok",
        }),
      },
    });

    expect(result.stopReason).toBe("completed");
    expect(result.succeeded).toBe(2);
    expect(result.skippedRender).toBe(1);

    // Only ep1 (newly rendered) exported a cover; ep2 (skip render) skipped cover export
    expect(coverCalls).toHaveLength(1);
    expect(coverCalls[0].outDir).toBe(`${FOLDER}\\001-100`);
    expect(coverCalls[0].outName).toBe("EP.081 มีท้องและถูกทิ้ง");
    expect(coverCalls[0].title).toBe("มีท้องและถูกทิ้ง");
    expect(coverCalls[0].photoPath).toBe("C:\\photos\\bg1.jpg");

    // deleteMp4AfterUpload deleted .mp4 files only, NEVER the exported .jpg cover
    expect(deletedPaths.every((p) => p.endsWith(".mp4"))).toBe(true);
    expect(
      files.has(
        `${FOLDER}\\001-100\\EP.081 มีท้องและถูกทิ้ง_cover_16x9.jpg`.toLowerCase(),
      ),
    ).toBe(true);
    expect(logs.some((l) => l.msg.includes("Saved 1 cover image"))).toBe(true);
  });

  it("logs cover export errors as warnings without failing the episode or blocking YouTube upload", async () => {
    const ep = makeItem({
      relPath: "001-100/EP.083.mp3",
      srtRelPath: "001-100/EP.083.srt",
      title: "EP.083",
    });

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.083.srt`]: SAMPLE_SRT,
    });

    const logs: Array<{ msg: string; level?: string }> = [];
    const uploadSpy = vi.fn(async () => ({
      videoId: "vid-83",
      url: "https://youtu.be/vid-83",
    }));

    const renderReq = buildAutopilotRenderRequest(
      makeMockVideoState({ videoBatchSaveCovers: true }),
      ep,
      FOLDER,
      SAMPLE_SRT,
    );
    expect(buildAutopilotCoverExportRequest(renderReq).photoPath).toBe(
      "C:\\photos\\bg1.jpg",
    );

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep],
      },
      videoState: makeMockVideoState({ videoBatchSaveCovers: true }),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      callbacks: {
        onLog: (msg, level) => logs.push({ msg, level }),
      },
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "MP4");
          return { files: [mp4] };
        },
        exportAmbientCover: async () => {
          throw new Error("Pillow failed to save cover");
        },
        uploadYouTubeVideo: uploadSpy,
      },
    });

    expect(result.stopReason).toBe("completed");
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(result.state.items[0].status).toBe("done");
    expect(
      logs.some(
        (l) =>
          l.level === "err" &&
          l.msg.includes("Cover export warning") &&
          l.msg.includes("Pillow failed"),
      ),
    ).toBe(true);
  });

  it("renders to custom local outputDir (outside OneDrive) and supports skip-if-rendered resume", async () => {
    const localOutDir = "D:\\RenderedVideos";
    const ep1 = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
      title: "EP.001",
    });
    const ep2 = makeItem({
      relPath: "001-100/EP.002.mp3",
      srtRelPath: "001-100/EP.002.srt",
      title: "EP.002",
      status: "rendered",
      outputRelPath: "D:/RenderedVideos/EP.002_16x9.mp4",
    });

    const { files, fileOps } = createVirtualFs({
      [`${FOLDER}\\001-100\\EP.001.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.002.srt`]: SAMPLE_SRT,
      ["D:\\RenderedVideos\\EP.002_16x9.mp4"]: "PRE_RENDERED_LOCAL_MP4",
    });

    const renderCalls: AutopilotRenderRequest[] = [];
    const uploadCalls: AutopilotUploadRequest[] = [];

    // Also verify fallback to videoState.videoOutDir when options.outputDir is omitted
    const reqFromVideoOutDir = buildAutopilotRenderRequest(
      makeMockVideoState({ videoOutDir: localOutDir }),
      ep1,
      FOLDER,
      SAMPLE_SRT,
    );
    expect(reqFromVideoOutDir.outDir).toBe(localOutDir);

    const result = await runAutopilotQueue({
      folderPath: FOLDER,
      outputDir: localOutDir,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep1, ep2],
      },
      videoState: makeMockVideoState({ videoOutDir: "E:\\OtherDir" }),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        renderAmbientVideo: async (req) => {
          renderCalls.push(req);
          const mp4 = `${req.outDir}\\${req.outName}_16x9.mp4`;
          files.set(mp4.toLowerCase(), "LOCAL_MP4");
          return { files: [mp4] };
        },
        uploadYouTubeVideo: async (req) => {
          uploadCalls.push(req);
          return { videoId: `vid-${uploadCalls.length}`, url: `https://youtu.be/vid-${uploadCalls.length}` };
        },
      },
    });

    expect(result.stopReason).toBe("completed");
    expect(result.succeeded).toBe(2);
    expect(result.skippedRender).toBe(1);
    expect(renderCalls).toHaveLength(1);
    expect(renderCalls[0].outDir).toBe(localOutDir);
    expect(result.state.items[0].outputRelPath).toBe("D:/RenderedVideos/EP.001_16x9.mp4");
    expect(uploadCalls.map((u) => u.videoPath).sort()).toEqual([
      "D:\\RenderedVideos\\EP.001_16x9.mp4",
      "D:\\RenderedVideos\\EP.002_16x9.mp4",
    ]);
  });

  it("deletes incomplete .mp4 of an aborted render while preserving completed .mp4 files and pre-existing files", async () => {
    const ep1Done = makeItem({
      relPath: "001-100/EP.001.mp3",
      srtRelPath: "001-100/EP.001.srt",
      title: "EP.001",
      status: "done",
      outputRelPath: "001-100/EP.001_16x9.mp4",
    });
    const ep2Rendered = makeItem({
      relPath: "001-100/EP.002.mp3",
      srtRelPath: "001-100/EP.002.srt",
      title: "EP.002",
      status: "rendered",
      outputRelPath: "001-100/EP.002_16x9.mp4",
    });
    const ep3Rendering = makeItem({
      relPath: "001-100/EP.003.mp3",
      srtRelPath: "001-100/EP.003.srt",
      title: "EP.003",
      status: "pending",
    });

    const ep1Mp4 = `${FOLDER}\\001-100\\EP.001_16x9.mp4`;
    const ep2Mp4 = `${FOLDER}\\001-100\\EP.002_16x9.mp4`;
    const ep3Mp4 = `${FOLDER}\\001-100\\EP.003_16x9.mp4`;

    const { files, deletedPaths, fileOps } = createVirtualFs({
      [ep1Mp4]: "DONE_MP4",
      [ep2Mp4]: "RENDERED_MP4",
      [`${FOLDER}\\001-100\\EP.002.srt`]: SAMPLE_SRT,
      [`${FOLDER}\\001-100\\EP.003.srt`]: SAMPLE_SRT,
    });

    const abortController = new AbortController();
    let rejectEp3Render!: (err: Error) => void;
    let rejectEp2Upload!: (err: Error) => void;
    let bothReady!: () => void;
    let readyCount = 0;
    const bothReadyPromise = new Promise<void>((r) => {
      bothReady = r;
    });
    const markReady = () => {
      readyCount++;
      if (readyCount === 2) bothReady();
    };

    const runPromise = runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep1Done, ep2Rendered, ep3Rendering],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      signal: abortController.signal,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        cancelAmbientVideo: async () => {
          rejectEp3Render?.(new Error("Stopped by user"));
        },
        cancelYouTubeUpload: async () => {
          rejectEp2Upload?.(new Error("Upload cancelled"));
        },
        renderAmbientVideo: async (req) => {
          if (req.outName.includes("EP.003")) {
            // Simulate ffmpeg having already written a partial .mp4 before cancel
            files.set(ep3Mp4.toLowerCase(), "PARTIAL_BROKEN_MP4");
            markReady();
            return await new Promise((_, reject) => {
              rejectEp3Render = reject;
            });
          }
          return { files: [] };
        },
        uploadYouTubeVideo: async () => {
          markReady();
          return await new Promise((_, reject) => {
            rejectEp2Upload = reject;
          });
        },
      },
    });

    await bothReadyPromise;
    abortController.abort();
    const result = await runPromise;

    expect(result.stopReason).toBe("aborted");
    // Only the incomplete EP.003 .mp4 is deleted
    expect(deletedPaths).toEqual([ep3Mp4]);
    expect(files.has(ep3Mp4.toLowerCase())).toBe(false);
    // Completed/rendered episodes remain untouched
    expect(files.has(ep1Mp4.toLowerCase())).toBe(true);
    expect(files.has(ep2Mp4.toLowerCase())).toBe(true);
    expect(result.state.items[0].status).toBe("done");
    expect(result.state.items[1].status).toBe("rendered");
    expect(result.state.items[2].status).toBe("pending");
    expect(result.state.items[2].outputRelPath).toBeUndefined();
  });

  it("does not delete a pre-existing .mp4 if abort occurs during a render where outputRelPath was unset", async () => {
    const ep = makeItem({
      relPath: "001-100/EP.004.mp3",
      srtRelPath: "001-100/EP.004.srt",
      title: "EP.004",
      status: "pending",
      outputRelPath: undefined,
    });
    const preexistingMp4 = `${FOLDER}\\001-100\\EP.004_16x9.mp4`;
    const { files, deletedPaths, fileOps } = createVirtualFs({
      [preexistingMp4]: "PREEXISTING_COMPLETE_MP4",
      [`${FOLDER}\\001-100\\EP.004.srt`]: SAMPLE_SRT,
    });

    const abortController = new AbortController();
    let rejectRender!: (err: Error) => void;
    let renderStarted!: () => void;
    const renderStartedPromise = new Promise<void>((r) => {
      renderStarted = r;
    });

    const runPromise = runAutopilotQueue({
      folderPath: FOLDER,
      initialState: {
        ...createEmptyAutopilotState(),
        items: [ep],
      },
      videoState: makeMockVideoState(),
      hostId: "PC-MAIN",
      heartbeatIntervalMs: 0,
      signal: abortController.signal,
      deps: {
        fileOps,
        saveState: async () => `${FOLDER}\\autopilot-state.json`,
        cancelAmbientVideo: async () => {
          rejectRender?.(new Error("Stopped by user"));
        },
        renderAmbientVideo: async () => {
          renderStarted();
          return await new Promise((_, reject) => {
            rejectRender = reject;
          });
        },
      },
    });

    await renderStartedPromise;
    abortController.abort();
    const result = await runPromise;

    expect(result.stopReason).toBe("aborted");
    expect(deletedPaths).toEqual([]);
    expect(files.has(preexistingMp4.toLowerCase())).toBe(true);
    expect(result.state.items[0].status).toBe("pending");
  });
});
