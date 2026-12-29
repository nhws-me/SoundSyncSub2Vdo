import { describe, expect, it } from "vitest";
import {
  createHostLock,
  evaluateLockStatus,
  getSubfolderKey,
  markItemsUpToRowAsDone,
  markSubfolderAsDone,
  mergeScannedItems,
  parseAutopilotState,
  recoverStaleAutopilotItems,
  recoverStaleAutopilotState,
  refreshHostLock,
  resetDoneItemForReupload,
  summarizeAutopilotItems,
} from "./state";
import {
  createEmptyAutopilotState,
  DEFAULT_LOCK_STALE_MS,
  type AutopilotItem,
} from "./types";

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

describe("mergeScannedItems", () => {
  it("preserves done and rendered items while adding new items in natural order", () => {
    const existing: AutopilotItem[] = [
      makeItem("001-100/EP.001.mp3", {
        status: "done",
        videoId: "vid1",
        youtubeUrl: "https://youtu.be/vid1",
        title: "Custom Title 1",
        publishAt: "2027-01-03T12:00:00.000Z",
      }),
      makeItem("101-200/EP.101.mp3", {
        status: "rendered",
        outputRelPath: "101-200/EP.101.mp4",
      }),
      makeItem("001-100/EP.002.mp3", {
        status: "pending",
        included: false,
        title: "Edited Title 2",
      }),
    ];

    const scanned: AutopilotItem[] = [
      makeItem("1001-1100/EP.1001.mp3", { status: "pending" }),
      makeItem("001-100\\EP.001.mp3", { status: "pending", title: "Fresh Scan 1", sizeBytes: 1234 }),
      makeItem("101-200/EP.101.mp3", { status: "pending", title: "Fresh Scan 101" }),
      makeItem("001-100/EP.002.mp3", { status: "pending", included: true, txtRelPath: "001-100/EP.002.txt" }),
    ];

    const merged = mergeScannedItems(existing, scanned);
    expect(merged.map((i) => i.relPath)).toEqual([
      "001-100/EP.001.mp3",
      "001-100/EP.002.mp3",
      "101-200/EP.101.mp3",
      "1001-1100/EP.1001.mp3",
    ]);

    expect(merged[0].status).toBe("done");
    expect(merged[0].title).toBe("Custom Title 1");
    expect(merged[0].videoId).toBe("vid1");
    expect(merged[0].sizeBytes).toBe(1234);

    expect(merged[1].included).toBe(false);
    expect(merged[1].title).toBe("Edited Title 2");
    expect(merged[1].txtRelPath).toBe("001-100/EP.002.txt");

    expect(merged[2].status).toBe("rendered");
    expect(merged[2].outputRelPath).toBe("101-200/EP.101.mp4");

    expect(merged[3].status).toBe("pending");
  });
});

describe("bulk mark done helpers", () => {
  const items: AutopilotItem[] = [
    makeItem("000 - 2545/intro.mp3"),
    makeItem("001-100/EP.001.mp3"),
    makeItem("001-100/EP.002.mp3", { status: "failed", error: "boom" }),
    makeItem("001-100/EP.003.mp3"),
    makeItem("101-200/EP.101.mp3"),
  ];

  it("marks items up to target row as done and clears errors", () => {
    const next = markItemsUpToRowAsDone(items, "001-100\\EP.002.mp3", "2027-01-02T00:00:00.000Z");
    expect(next.map((i) => i.status)).toEqual(["done", "done", "done", "pending", "pending"]);
    expect(next[2].error).toBeUndefined();
    expect(next[2].updatedAt).toBe("2027-01-02T00:00:00.000Z");
  });

  it("marks an entire subfolder as done without touching siblings", () => {
    const next = markSubfolderAsDone(items, "001-100", "2027-01-02T00:00:00.000Z");
    expect(next.map((i) => i.status)).toEqual(["pending", "done", "done", "done", "pending"]);
    expect(getSubfolderKey("001-100/EP.001.mp3")).toBe("001-100");
    expect(getSubfolderKey("root.mp3")).toBe("");
  });

  it("summarizes item statuses accurately", () => {
    const next = markSubfolderAsDone(items, "001-100");
    expect(summarizeAutopilotItems(next)).toEqual({
      total: 5,
      included: 5,
      pending: 2,
      rendering: 0,
      rendered: 0,
      uploading: 0,
      done: 3,
      failed: 0,
      skipped: 0,
    });
  });
});

describe("cross-PC lock and heartbeat helpers", () => {
  it("distinguishes unlocked, owned, other-active, and stale locks", () => {
    const baseMs = Date.parse("2027-01-03T12:00:00.000Z");
    expect(evaluateLockStatus(null, "PC-A", "s1", baseMs).state).toBe("unlocked");

    const lock = createHostLock("PC-A", "s1", "2027-01-03T12:00:00.000Z");
    expect(evaluateLockStatus(lock, "PC-A", "s1", baseMs + 10_000).state).toBe("owned");

    const otherActive = evaluateLockStatus(
      lock,
      "PC-B",
      "s2",
      baseMs + 30_000,
      DEFAULT_LOCK_STALE_MS,
    );
    expect(otherActive.state).toBe("other-active");
    expect(otherActive.isLockedByOther).toBe(true);

    const refreshed = refreshHostLock(lock, "2027-01-03T12:01:30.000Z");
    expect(
      evaluateLockStatus(refreshed, "PC-B", "s2", baseMs + 150_000, DEFAULT_LOCK_STALE_MS)
        .isLockedByOther,
    ).toBe(true);

    const stale = evaluateLockStatus(
      lock,
      "PC-B",
      "s2",
      baseMs + DEFAULT_LOCK_STALE_MS + 1000,
      DEFAULT_LOCK_STALE_MS,
    );
    expect(stale.state).toBe("stale");
    expect(stale.isLockedByOther).toBe(false);
    expect(stale.isStale).toBe(true);
  });
});

describe("parseAutopilotState", () => {
  it("parses valid state JSON and normalizes paths", () => {
    const empty = createEmptyAutopilotState("2027-01-03T00:00:00.000Z");
    empty.items.push(makeItem("001-100\\EP.001.mp3"));
    const parsed = parseAutopilotState(JSON.stringify(empty));
    expect(parsed).not.toBeNull();
    expect(parsed!.items[0].relPath).toBe("001-100/EP.001.mp3");
    expect(parsed!.deleteMp4AfterUpload).toBe(false);
    expect(parseAutopilotState("{broken")).toBeNull();
  });
});

describe("stale state recovery helpers", () => {
  it("recovers orphaned rendering/uploading items to rendered when MP4 exists or pending when missing", () => {
    const items: AutopilotItem[] = [
      makeItem("001-100/EP.001.mp3", { status: "done" }),
      makeItem("001-100/EP.002.mp3", {
        status: "uploading",
        outputRelPath: "001-100/EP.002_16x9.mp4",
      }),
      makeItem("001-100/EP.003.mp3", {
        status: "uploading",
        outputRelPath: "001-100/EP.003_16x9.mp4",
      }),
      makeItem("001-100/EP.004.mp3", { status: "rendering" }),
      makeItem("001-100/EP.005.mp3", { status: "failed", error: "err" }),
    ];

    const res = recoverStaleAutopilotItems(
      items,
      new Set(["001-100\\EP.002_16x9.mp4"]),
      "2027-01-05T00:00:00.000Z",
    );

    expect(res.recoveredCount).toBe(3);
    expect(res.recoveredToRendered).toBe(1);
    expect(res.recoveredToPending).toBe(2);
    expect(res.items.map((i) => i.status)).toEqual([
      "done",
      "rendered",
      "pending",
      "pending",
      "failed",
    ]);
  });

  it("checks disk existence via existsFn in recoverStaleAutopilotState", async () => {
    const base = createEmptyAutopilotState("2027-01-01T00:00:00.000Z");
    base.items = [
      makeItem("001-100/EP.001.mp3", {
        status: "uploading",
        outputRelPath: "001-100/EP.001_16x9.mp4",
      }),
      makeItem("001-100/EP.002.mp3", { status: "rendering" }),
    ];

    const res = await recoverStaleAutopilotState(
      base,
      "C:\\OneDrive\\Show",
      async (abs) => abs.toLowerCase().endsWith("ep.001_16x9.mp4"),
      "2027-01-05T00:00:00.000Z",
    );

    expect(res.recoveredCount).toBe(2);
    expect(res.state.items[0].status).toBe("rendered");
    expect(res.state.items[1].status).toBe("pending");
    expect(res.state.updatedAt).toBe("2027-01-05T00:00:00.000Z");
  });

  it("handles absolute outputRelPath outside OneDrive root in parseAutopilotState & recoverStaleAutopilotState", async () => {
    const base = createEmptyAutopilotState("2027-01-01T00:00:00.000Z");
    base.items = [
      makeItem("001-100/EP.001.mp3", {
        status: "uploading",
        outputRelPath: "D:/LocalVideos/EP.001_16x9.mp4",
      }),
      makeItem("001-100/EP.002.mp3", {
        status: "uploading",
        outputRelPath: "/tmp/renders/EP.002_16x9.mp4",
      }),
    ];

    const parsed = parseAutopilotState(JSON.stringify(base))!;
    expect(parsed.items[0].outputRelPath).toBe("D:/LocalVideos/EP.001_16x9.mp4");
    expect(parsed.items[1].outputRelPath).toBe("/tmp/renders/EP.002_16x9.mp4");

    const checkedPaths: string[] = [];
    const res = await recoverStaleAutopilotState(
      parsed,
      "C:\\OneDrive\\Show",
      async (abs) => {
        checkedPaths.push(abs);
        return abs === "D:\\LocalVideos\\EP.001_16x9.mp4";
      },
      "2027-01-05T00:00:00.000Z",
    );

    expect(checkedPaths).toEqual([
      "D:\\LocalVideos\\EP.001_16x9.mp4",
      "/tmp/renders/EP.002_16x9.mp4",
    ]);
    expect(res.recoveredCount).toBe(2);
    expect(res.state.items[0].status).toBe("rendered");
    expect(res.state.items[1].status).toBe("pending");
  });

  it("treats a fresh same-host lock with a different session as locked-by-other when idle", () => {
    const lock = {
      activeHost: "pc-a",
      sessionId: "run-12345",
      startedAt: "2026-12-29T12:00:00.000Z",
      heartbeatAt: "2026-12-29T12:00:30.000Z",
    };
    const nowMs = Date.parse("2026-12-29T12:01:00.000Z");
    const idleCheck = evaluateLockStatus(lock, "pc-a", "__idle__", nowMs);
    expect(idleCheck.state).toBe("other-active");
    expect(idleCheck.isLockedByOther).toBe(true);
    expect(idleCheck.isStale).toBe(false);

    const expiredMs = Date.parse("2026-12-29T12:03:00.000Z");
    const staleCheck = evaluateLockStatus(lock, "pc-a", "__idle__", expiredMs);
    expect(staleCheck.state).toBe("stale");
    expect(staleCheck.isLockedByOther).toBe(false);
    expect(staleCheck.isStale).toBe(true);
  });
});

describe("resetDoneItemForReupload", () => {
  const baseDone = makeItem("001-100/EP.001.mp3", {
    status: "done",
    included: false,
    outputRelPath: "001-100/EP.001_16x9.mp4",
    publishAt: "2027-01-10T12:00:00.000Z",
    videoId: "yt123",
    youtubeUrl: "https://youtu.be/yt123",
    error: "old error",
  });
  const pendingSibling = makeItem("001-100/EP.002.mp3", {
    status: "pending",
    publishAt: "2027-01-11T12:00:00.000Z",
  });

  it("resets a done row to rendered (upload-only) while keeping outputRelPath and publishAt", () => {
    const next = resetDoneItemForReupload(
      [baseDone, pendingSibling],
      "001-100\\EP.001.mp3",
      "upload-only",
      "2027-01-12T00:00:00.000Z",
    );

    expect(next[0].status).toBe("rendered");
    expect(next[0].included).toBe(true);
    expect(next[0].outputRelPath).toBe("001-100/EP.001_16x9.mp4");
    expect(next[0].publishAt).toBe("2027-01-10T12:00:00.000Z");
    expect(next[0].videoId).toBeUndefined();
    expect(next[0].youtubeUrl).toBeUndefined();
    expect(next[0].error).toBeUndefined();
    expect(next[0].updatedAt).toBe("2027-01-12T00:00:00.000Z");
    expect(next[1]).toBe(pendingSibling);
  });

  it("resets a done row to pending (rerender-and-upload), clearing outputRelPath and keeping publishAt", () => {
    const next = resetDoneItemForReupload(
      [baseDone, pendingSibling],
      "001-100/EP.001.mp3",
      "rerender-and-upload",
      "2027-01-12T01:00:00.000Z",
    );

    expect(next[0].status).toBe("pending");
    expect(next[0].included).toBe(true);
    expect(next[0].outputRelPath).toBeUndefined();
    expect(next[0].publishAt).toBe("2027-01-10T12:00:00.000Z");
    expect(next[0].videoId).toBeUndefined();
    expect(next[0].youtubeUrl).toBeUndefined();
    expect(next[0].error).toBeUndefined();
    expect(next[0].updatedAt).toBe("2027-01-12T01:00:00.000Z");
    expect(next[1]).toBe(pendingSibling);
  });

  it("leaves non-done rows untouched", () => {
    const next = resetDoneItemForReupload(
      [pendingSibling],
      "001-100/EP.002.mp3",
      "upload-only",
      "2027-01-12T02:00:00.000Z",
    );
    expect(next[0]).toBe(pendingSibling);
  });
});
