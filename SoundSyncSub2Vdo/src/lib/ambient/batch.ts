import { invoke } from "@tauri-apps/api/core";
import type { ScannedMedia } from "../batch/queue";
import type { UnmatchedTxt } from "../align/batch";
import {
  buildVideoOutputName,
  formatEpisodeTitle,
  type TitleRuleMode,
} from "./title";
import { fileStem } from "./types";

import type { StorageLike } from "../storage/migrate";

export const BATCH_SAVE_COVERS_KEY = "soundsyncsub2vdo.batch-save-covers";

function defaultStorage(): StorageLike | undefined {
  return typeof localStorage !== "undefined" ? localStorage : undefined;
}

export function loadBatchSaveCoversPref(
  storage: StorageLike | undefined = defaultStorage(),
): boolean {
  try {
    return storage?.getItem(BATCH_SAVE_COVERS_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveBatchSaveCoversPref(
  enabled: boolean,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(BATCH_SAVE_COVERS_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export function resolveBatchEpisodeMeta(
  item: Pick<BatchVideoItem, "path" | "customTitle">,
  titleMode: TitleRuleMode,
  titleDelimiter: string,
): { batchTitle: string; batchOutName: string } {
  const stem = fileStem(item.path);
  const custom = item.customTitle?.trim();
  const batchTitle = custom
    ? custom
    : formatEpisodeTitle(stem, titleMode, titleDelimiter);
  const batchOutName = buildVideoOutputName(stem, batchTitle, stem);
  return { batchTitle, batchOutName };
}

export interface VideoFolderScan {
  media: ScannedMedia[];
  unmatchedSrts: UnmatchedTxt[];
}

export interface BatchVideoItem {
  path: string;
  name: string;
  srtPath: string;
  hasSrt: boolean;
  selected: boolean;
  status: "pending" | "running" | "done" | "error";
  pct: number;
  error?: string;
  customTitle?: string;
}

export async function scanVideoFolder(
  folder: string,
  recursive: boolean,
): Promise<VideoFolderScan> {
  return invoke<VideoFolderScan>("scan_video_folder", { folder, recursive });
}

export async function listPhotosInFolder(folder: string): Promise<string[]> {
  return invoke<string[]>("list_photos_in_folder", { folder });
}

export function buildBatchVideoItems(media: ScannedMedia[]): BatchVideoItem[] {
  return media.map((m) => ({
    path: m.path,
    name: m.name,
    srtPath: m.hasSrt ? m.srtPath : "",
    hasSrt: m.hasSrt,
    selected: m.hasSrt,
    status: "pending",
    pct: 0,
  }));
}

export function linkSrtToVideoItem(
  items: BatchVideoItem[],
  mediaPath: string,
  srtPath: string,
): BatchVideoItem[] {
  return items.map((it) =>
    it.path === mediaPath
      ? {
          ...it,
          srtPath,
          hasSrt: true,
          selected: true,
          status: "pending",
          error: undefined,
        }
      : it,
  );
}

/**
 * Build an ordered `|`-separated photo list for `make_video.py`, shared by every
 * item in the batch.
 */
export function buildBatchPhotoList(
  singlePhoto: string,
  photoPool: string[],
): string {
  return photoPool.length > 0 ? photoPool.join("|") : singlePhoto;
}
