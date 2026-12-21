import { describe, expect, it } from "vitest";
import {
  calcDownloadPercent,
  compareVersions,
  createInitialUpdateState,
  formatBytes,
  isNewerVersion,
  normalizeUpdaterError,
  parseSemver,
  reduceUpdateState,
  summarizeReleaseNotes,
} from "./version";

describe("parseSemver", () => {
  it("parses standard and v-prefixed versions", () => {
    expect(parseSemver("1.2.4")).toEqual({
      major: 1,
      minor: 2,
      patch: 4,
      prerelease: [],
    });
    expect(parseSemver(" v2.10.0-beta.1+build.42 ")).toEqual({
      major: 2,
      minor: 10,
      patch: 0,
      prerelease: ["beta", "1"],
    });
  });

  it("returns null for invalid versions", () => {
    expect(parseSemver("")).toBeNull();
    expect(parseSemver("1.2")).toBeNull();
    expect(parseSemver("latest")).toBeNull();
  });
});

describe("compareVersions & isNewerVersion", () => {
  it("orders major, minor, and patch numerically", () => {
    expect(compareVersions("1.2.4", "1.2.4")).toBe(0);
    expect(compareVersions("v1.2.5", "1.2.4")).toBe(1);
    expect(compareVersions("1.2.10", "1.2.9")).toBe(1);
    expect(compareVersions("1.3.0", "1.2.99")).toBe(1);
    expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.2.3", "1.2.4")).toBe(-1);
  });

  it("handles prerelease precedence per SemVer", () => {
    expect(compareVersions("1.3.0", "1.3.0-rc.1")).toBe(1);
    expect(compareVersions("1.3.0-beta.2", "1.3.0-beta.1")).toBe(1);
    expect(compareVersions("1.3.0-beta.10", "1.3.0-beta.2")).toBe(1);
    expect(compareVersions("1.3.0-alpha", "1.3.0-beta")).toBe(-1);
  });

  it("determines whether a candidate is newer", () => {
    expect(isNewerVersion("1.2.5", "1.2.4")).toBe(true);
    expect(isNewerVersion("1.2.4", "1.2.4")).toBe(false);
    expect(isNewerVersion("1.2.3", "1.2.4")).toBe(false);
    expect(isNewerVersion("", "1.2.4")).toBe(false);
  });
});

describe("formatBytes & calcDownloadPercent", () => {
  it("formats bytes across units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(null)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12.4 * 1024 * 1024)).toBe("12.4 MB");
    expect(formatBytes(120 * 1024 * 1024)).toBe("120 MB");
  });

  it("calculates clamped download percentages", () => {
    expect(calcDownloadPercent(50, 200)).toBe(25);
    expect(calcDownloadPercent(250, 200)).toBe(100);
    expect(calcDownloadPercent(50, null)).toBeNull();
    expect(calcDownloadPercent(50, 0)).toBeNull();
  });
});

describe("summarizeReleaseNotes", () => {
  it("strips markdown bullets and headings cleanly", () => {
    const notes = summarizeReleaseNotes(`
      ## What's New
      - Auto-updater support
      * First-run FFmpeg downloader
      ---
      • Smaller 12 MB updates
    `);
    expect(notes).toEqual([
      "What's New",
      "Auto-updater support",
      "First-run FFmpeg downloader",
      "Smaller 12 MB updates",
    ]);
  });

  it("returns empty array for blank notes", () => {
    expect(summarizeReleaseNotes(undefined)).toEqual([]);
    expect(summarizeReleaseNotes("   \n  ")).toEqual([]);
  });
});

describe("normalizeUpdaterError", () => {
  it("classifies configuration, missing release, network, and unknown errors", () => {
    expect(
      normalizeUpdaterError(new Error("Invalid pubkey encoding")).code,
    ).toBe("not-configured");
    expect(
      normalizeUpdaterError(
        "Could not fetch a valid release JSON from the remote",
      ).code,
    ).toBe("no-release");
    expect(normalizeUpdaterError("HTTP 404 Not Found").code).toBe("no-release");
    expect(
      normalizeUpdaterError("error sending request for url: dns error").code,
    ).toBe("network");
    expect(normalizeUpdaterError("something unexpected").code).toBe("unknown");
  });
});

describe("reduceUpdateState", () => {
  it("walks through check -> available -> downloading -> installing", () => {
    let s = createInitialUpdateState();
    s = reduceUpdateState(s, { type: "check-start" });
    expect(s.phase).toBe("checking");

    s = reduceUpdateState(s, {
      type: "check-available",
      info: {
        version: "1.3.0",
        currentVersion: "1.2.4",
        body: "- Faster updates",
      },
      checkedAt: 1000,
    });
    expect(s.phase).toBe("available");
    expect(s.info?.version).toBe("1.3.0");

    s = reduceUpdateState(s, { type: "download-start", totalBytes: 1000 });
    expect(s.phase).toBe("downloading");
    expect(s.percent).toBe(0);

    s = reduceUpdateState(s, { type: "download-progress", chunkLength: 250 });
    expect(s.downloadedBytes).toBe(250);
    expect(s.percent).toBe(25);

    s = reduceUpdateState(s, { type: "download-finished" });
    expect(s.phase).toBe("installing");
    expect(s.percent).toBe(100);
  });

  it("keeps silent check failures unobtrusive while surfacing manual check errors", () => {
    let s = createInitialUpdateState();
    s = reduceUpdateState(s, { type: "check-start" });
    s = reduceUpdateState(s, {
      type: "check-error",
      code: "network",
      message: "offline",
      silent: true,
    });
    expect(s.phase).toBe("idle");
    expect(s.errorMessage).toBeNull();

    s = reduceUpdateState(s, {
      type: "check-error",
      code: "network",
      message: "offline",
      silent: false,
    });
    expect(s.phase).toBe("error");
    expect(s.errorCode).toBe("network");
  });
});
