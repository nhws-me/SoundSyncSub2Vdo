import {
  joinRootAndRelPath,
  naturalCompare,
  normalizeAutopilotOutputPath,
  normalizePosixRelPath,
} from "./schedule";
import {
  type AutopilotItem,
  type AutopilotItemStatus,
  type AutopilotState,
  type AutopilotSummary,
} from "./types";

export {
  createHostLock,
  evaluateLockStatus,
  parseAutopilotState,
  refreshHostLock,
} from "./lock";

const PROTECTED_STATUSES = new Set<AutopilotItemStatus>([
  "done",
  "rendered",
  "uploading",
]);

const ORPHAN_ACTIVE_STATUSES = new Set<AutopilotItemStatus>([
  "rendering",
  "uploading",
]);

export interface StaleRecoveryResult {
  items: AutopilotItem[];
  recoveredCount: number;
  recoveredToPending: number;
  recoveredToRendered: number;
}

/**
 * Reset orphaned `rendering` / `uploading` items when no local runner is active.
 * Items whose `outputRelPath` is in `existingOutputRelPaths` revert to `"rendered"`;
 * all other orphaned items revert to `"pending"`.
 */
export function recoverStaleAutopilotItems(
  items: readonly AutopilotItem[],
  existingOutputRelPaths: ReadonlySet<string> = new Set(),
  nowIso: string = new Date().toISOString(),
): StaleRecoveryResult {
  const normalizedExisting = new Set<string>();
  for (const p of existingOutputRelPaths) {
    const norm = normalizeAutopilotOutputPath(p);
    if (norm) normalizedExisting.add(norm.toLowerCase());
  }

  let recoveredCount = 0;
  let recoveredToPending = 0;
  let recoveredToRendered = 0;

  const nextItems = items.map((item) => {
    if (!ORPHAN_ACTIVE_STATUSES.has(item.status)) return item;
    const outputNorm = item.outputRelPath
      ? normalizeAutopilotOutputPath(item.outputRelPath)
      : "";
    const hasMp4 =
      Boolean(outputNorm) && normalizedExisting.has(outputNorm.toLowerCase());
    const nextStatus: AutopilotItemStatus = hasMp4 ? "rendered" : "pending";
    recoveredCount++;
    if (hasMp4) recoveredToRendered++;
    else recoveredToPending++;
    return {
      ...item,
      status: nextStatus,
      updatedAt: nowIso,
    };
  });

  return {
    items: nextItems,
    recoveredCount,
    recoveredToPending,
    recoveredToRendered,
  };
}

/**
 * Async wrapper around `recoverStaleAutopilotItems` that checks disk existence
 * for orphaned `rendering`/`uploading` items that have an `outputRelPath`.
 */
export async function recoverStaleAutopilotState(
  state: AutopilotState,
  folderPath: string,
  existsFn: (absPath: string) => Promise<boolean>,
  nowIso: string = new Date().toISOString(),
): Promise<{
  state: AutopilotState;
  recoveredCount: number;
  recoveredToPending: number;
  recoveredToRendered: number;
}> {
  const orphaned = state.items.filter((it) =>
    ORPHAN_ACTIVE_STATUSES.has(it.status),
  );
  if (orphaned.length === 0) {
    return {
      state,
      recoveredCount: 0,
      recoveredToPending: 0,
      recoveredToRendered: 0,
    };
  }

  const existingOutputs = new Set<string>();
  for (const item of orphaned) {
    if (!item.outputRelPath) continue;
    const absPath = joinRootAndRelPath(folderPath, item.outputRelPath);
    const exists = await existsFn(absPath).catch(() => false);
    if (exists) {
      existingOutputs.add(normalizeAutopilotOutputPath(item.outputRelPath));
    }
  }

  const result = recoverStaleAutopilotItems(state.items, existingOutputs, nowIso);
  if (result.recoveredCount === 0) {
    return { state, ...result };
  }

  return {
    state: {
      ...state,
      updatedAt: nowIso,
      items: result.items,
    },
    recoveredCount: result.recoveredCount,
    recoveredToPending: result.recoveredToPending,
    recoveredToRendered: result.recoveredToRendered,
  };
}

/** Return the POSIX parent folder path for a relative file path, or `""` for root files. */
export function getSubfolderKey(relPath: string): string {
  const norm = normalizePosixRelPath(relPath);
  const slashIdx = norm.lastIndexOf("/");
  return slashIdx === -1 ? "" : norm.slice(0, slashIdx);
}

export interface MergeScannedOptions {
  /** Sort merged items using Natural Numeric Sort (default `true`). */
  sort?: boolean;
  /** Timestamp applied when adding new items. */
  nowIso?: string;
}

/**
 * Merge newly scanned folder entries into an existing Autopilot state list.
 * Existing `done`, `rendered`, and `uploading` items are never overwritten or
 * reset; existing items missing from the current scan are retained.
 */
export function mergeScannedItems(
  existing: readonly AutopilotItem[],
  scanned: readonly AutopilotItem[],
  options?: MergeScannedOptions,
): AutopilotItem[] {
  const shouldSort = options?.sort ?? true;
  const nowIso = options?.nowIso ?? new Date().toISOString();

  const byRelPath = new Map<string, AutopilotItem>();
  for (const item of existing) {
    const relPath = normalizePosixRelPath(item.relPath);
    if (!relPath) continue;
    byRelPath.set(relPath, {
      ...item,
      relPath,
      srtRelPath: normalizePosixRelPath(item.srtRelPath),
      txtRelPath: item.txtRelPath
        ? normalizePosixRelPath(item.txtRelPath)
        : undefined,
      outputRelPath: item.outputRelPath
        ? normalizeAutopilotOutputPath(item.outputRelPath)
        : undefined,
    });
  }

  for (const incoming of scanned) {
    const relPath = normalizePosixRelPath(incoming.relPath);
    if (!relPath) continue;

    const incomingSrt = normalizePosixRelPath(incoming.srtRelPath);
    const incomingTxt = incoming.txtRelPath
      ? normalizePosixRelPath(incoming.txtRelPath)
      : undefined;
    const incomingOutput = incoming.outputRelPath
      ? normalizeAutopilotOutputPath(incoming.outputRelPath)
      : undefined;

    const prev = byRelPath.get(relPath);
    if (!prev) {
      byRelPath.set(relPath, {
        ...incoming,
        relPath,
        srtRelPath: incomingSrt,
        txtRelPath: incomingTxt,
        outputRelPath: incomingOutput,
        updatedAt: incoming.updatedAt || nowIso,
      });
      continue;
    }

    if (PROTECTED_STATUSES.has(prev.status)) {
      // Never overwrite status, output path, title, schedule, or YouTube IDs.
      byRelPath.set(relPath, {
        ...prev,
        srtRelPath: prev.srtRelPath || incomingSrt,
        txtRelPath: prev.txtRelPath ?? incomingTxt,
        outputRelPath: prev.outputRelPath ?? incomingOutput,
        sizeBytes: incoming.sizeBytes ?? prev.sizeBytes,
        isCloudOnly: incoming.isCloudOnly ?? prev.isCloudOnly,
      });
      continue;
    }

    byRelPath.set(relPath, {
      ...prev,
      srtRelPath: incomingSrt || prev.srtRelPath,
      txtRelPath: incomingTxt ?? prev.txtRelPath,
      outputRelPath: prev.outputRelPath ?? incomingOutput,
      sizeBytes: incoming.sizeBytes ?? prev.sizeBytes,
      isCloudOnly: incoming.isCloudOnly ?? prev.isCloudOnly,
    });
  }

  const merged = [...byRelPath.values()];
  if (!shouldSort) return merged;
  return merged.sort((a, b) => naturalCompare(a.relPath, b.relPath));
}

/**
 * Mark every item from the beginning of the list up to and including
 * `targetRelPath` as `done` (e.g. skip already-uploaded EP.001–EP.080).
 */
export function markItemsUpToRowAsDone(
  items: readonly AutopilotItem[],
  targetRelPath: string,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const target = normalizePosixRelPath(targetRelPath);
  const targetIdx = items.findIndex(
    (it) => normalizePosixRelPath(it.relPath) === target,
  );
  if (targetIdx === -1) return [...items];

  return items.map((item, idx) => {
    if (idx > targetIdx) return item;
    if (item.status === "done") return item;
    return {
      ...item,
      status: "done",
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

/**
 * Mark every item inside `subfolderRelPath` (including nested subfolders)
 * as `done` (e.g. mark entire `"000 - 2545"` folder as already uploaded).
 */
export function markSubfolderAsDone(
  items: readonly AutopilotItem[],
  subfolderRelPath: string,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const prefix = normalizePosixRelPath(subfolderRelPath);
  if (!prefix) return [...items];
  const folderPrefix = `${prefix}/`;

  return items.map((item) => {
    const rel = normalizePosixRelPath(item.relPath);
    if (!rel.startsWith(folderPrefix)) return item;
    if (item.status === "done") return item;
    return {
      ...item,
      status: "done",
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

export type AutopilotReuploadMode = "upload-only" | "rerender-and-upload";

/**
 * Reset a `done` Autopilot item so it runs again on the next start:
 * - `"upload-only"` -> status `"rendered"` (keeps existing `outputRelPath` / `.mp4`)
 * - `"rerender-and-upload"` -> status `"pending"` (clears `outputRelPath` so runner re-renders)
 * Always clears `videoId`, `youtubeUrl`, and `error`, sets `included = true`,
 * and preserves `publishAt`. Non-`done` items are returned unchanged.
 */
export function resetDoneItemForReupload(
  items: readonly AutopilotItem[],
  targetRelPath: string,
  mode: AutopilotReuploadMode,
  nowIso: string = new Date().toISOString(),
): AutopilotItem[] {
  const target = normalizePosixRelPath(targetRelPath);
  if (!target) return [...items];

  return items.map((item) => {
    if (normalizePosixRelPath(item.relPath) !== target) return item;
    if (item.status !== "done") return item;
    return {
      ...item,
      status: mode === "upload-only" ? "rendered" : "pending",
      outputRelPath:
        mode === "upload-only" ? item.outputRelPath : undefined,
      included: true,
      videoId: undefined,
      youtubeUrl: undefined,
      error: undefined,
      updatedAt: nowIso,
    };
  });
}

/** Compute aggregate counts for display and resume banners. */
export function summarizeAutopilotItems(
  items: readonly AutopilotItem[],
): AutopilotSummary {
  const summary: AutopilotSummary = {
    total: items.length,
    included: 0,
    pending: 0,
    rendering: 0,
    rendered: 0,
    uploading: 0,
    done: 0,
    failed: 0,
    skipped: 0,
  };
  for (const item of items) {
    if (item.included) summary.included++;
    summary[item.status]++;
  }
  return summary;
}
