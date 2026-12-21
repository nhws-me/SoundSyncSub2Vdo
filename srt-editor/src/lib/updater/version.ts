/**
 * Pure updater & download-progress helpers (no Tauri runtime dependency)
 * so version comparison, release-note formatting, byte display, error
 * classification, and state transitions stay unit-tested with Vitest.
 */

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error";

export type UpdaterErrorCode =
  | "not-configured"
  | "not-tauri"
  | "no-release"
  | "network"
  | "unknown";

export interface UpdateState {
  phase: UpdatePhase;
  info: UpdateInfo | null;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  errorCode: UpdaterErrorCode | null;
  errorMessage: string | null;
  lastCheckedAt: number | null;
}

export type UpdateAction =
  | { type: "check-start" }
  | { type: "check-available"; info: UpdateInfo; checkedAt: number }
  | { type: "check-up-to-date"; checkedAt: number }
  | { type: "check-error"; code: UpdaterErrorCode; message: string; silent?: boolean }
  | { type: "download-start"; totalBytes?: number | null }
  | { type: "download-progress"; chunkLength: number; totalBytes?: number | null }
  | { type: "download-finished" }
  | { type: "download-error"; code: UpdaterErrorCode; message: string }
  | { type: "clear-error" };

const SEMVER_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(raw: string): SemverParts | null {
  const trimmed = raw.trim();
  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split(".").filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  // A normal release has higher precedence than a prerelease of the same version.
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;

  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ai = a[i];
    const bi = b[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;

    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number.parseInt(ai, 10) - Number.parseInt(bi, 10);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (aNum !== bNum) {
      // Numeric identifiers always have lower precedence than non-numeric.
      return aNum ? -1 : 1;
    } else {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

/**
 * Compare two SemVer strings (`1.2.4`, `v1.3.0-beta.1`, etc.).
 * Returns `-1` if `a < b`, `0` if equal, `1` if `a > b`.
 * Falls back to lexical compare when either string is not valid SemVer.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    const na = a.trim().replace(/^v/i, "");
    const nb = b.trim().replace(/^v/i, "");
    if (na === nb) return 0;
    return na > nb ? 1 : -1;
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return comparePrerelease(pa.prerelease, pb.prerelease);
}

/** True when `candidate` is strictly newer than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (!candidate.trim() || !current.trim()) return false;
  return compareVersions(candidate, current) > 0;
}

/** Format a byte count into human-readable B / KB / MB / GB. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const decimals = unitIdx === 0 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[unitIdx]}`;
}

/** Percentage 0..100 or `null` when total size is unknown/zero. */
export function calcDownloadPercent(
  downloaded: number,
  total: number | null | undefined,
): number | null {
  if (total == null || !Number.isFinite(total) || total <= 0) return null;
  const safe = Math.max(0, Number.isFinite(downloaded) ? downloaded : 0);
  return Math.min(100, Math.max(0, Math.round((safe / total) * 1000) / 10));
}

/**
 * Clean up markdown/plaintext release notes into readable lines for the modal.
 * Strips leading bullet/heading syntax so the UI can render consistent rows.
 */
export function summarizeReleaseNotes(body: string | null | undefined): string[] {
  if (!body) return [];
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-*_]{3,}$/.test(line))
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^[-*•]\s+/, "")
        .trim(),
    )
    .filter(Boolean);
}

export function normalizeUpdaterError(err: unknown): {
  code: UpdaterErrorCode;
  message: string;
} {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : String(err ?? "Unknown updater error");
  const lower = message.toLowerCase();

  if (
    lower.includes("pubkey") ||
    lower.includes("public key") ||
    lower.includes("minisign") ||
    lower.includes("invalid encoding") ||
    lower.includes("empty key")
  ) {
    return { code: "not-configured", message };
  }
  if (lower.includes("__tauri_internals__") || lower.includes("tauri runtime")) {
    return { code: "not-tauri", message };
  }
  if (
    lower.includes("valid release json") ||
    lower.includes("404") ||
    lower.includes("not found") ||
    lower.includes("no release")
  ) {
    return { code: "no-release", message };
  }
  if (
    lower.includes("network") ||
    lower.includes("dns") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("connection") ||
    lower.includes("failed to send") ||
    lower.includes("error sending request") ||
    lower.includes("offline") ||
    lower.includes("unreachable")
  ) {
    return { code: "network", message };
  }
  return { code: "unknown", message };
}

export function createInitialUpdateState(): UpdateState {
  return {
    phase: "idle",
    info: null,
    downloadedBytes: 0,
    totalBytes: null,
    percent: null,
    errorCode: null,
    errorMessage: null,
    lastCheckedAt: null,
  };
}

export function reduceUpdateState(
  state: UpdateState,
  action: UpdateAction,
): UpdateState {
  switch (action.type) {
    case "check-start":
      return {
        ...state,
        phase: "checking",
        errorCode: null,
        errorMessage: null,
      };
    case "check-available":
      return {
        ...state,
        phase: "available",
        info: action.info,
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        errorCode: null,
        errorMessage: null,
        lastCheckedAt: action.checkedAt,
      };
    case "check-up-to-date":
      return {
        ...state,
        phase: "up-to-date",
        info: null,
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        errorCode: null,
        errorMessage: null,
        lastCheckedAt: action.checkedAt,
      };
    case "check-error":
      if (action.silent) {
        // Silent boot checks never interrupt the user with an error banner.
        return {
          ...state,
          phase: state.info ? "available" : "idle",
          errorCode: null,
          errorMessage: null,
        };
      }
      return {
        ...state,
        phase: "error",
        errorCode: action.code,
        errorMessage: action.message,
      };
    case "download-start":
      return {
        ...state,
        phase: "downloading",
        downloadedBytes: 0,
        totalBytes: action.totalBytes ?? null,
        percent: action.totalBytes ? 0 : null,
        errorCode: null,
        errorMessage: null,
      };
    case "download-progress": {
      const nextDownloaded =
        state.downloadedBytes + Math.max(0, action.chunkLength);
      const nextTotal =
        action.totalBytes !== undefined ? action.totalBytes : state.totalBytes;
      return {
        ...state,
        phase: "downloading",
        downloadedBytes: nextDownloaded,
        totalBytes: nextTotal,
        percent: calcDownloadPercent(nextDownloaded, nextTotal),
      };
    }
    case "download-finished":
      return {
        ...state,
        phase: "installing",
        percent: 100,
      };
    case "download-error":
      return {
        ...state,
        phase: "error",
        errorCode: action.code,
        errorMessage: action.message,
      };
    case "clear-error":
      return {
        ...state,
        phase: state.info ? "available" : "idle",
        errorCode: null,
        errorMessage: null,
      };
  }
}
