import { invoke } from "@tauri-apps/api/core";
import type { SubtitleBlock } from "../blocks/types";

export type ClipFormat = "wav" | "mp3" | "m4a";
export type ClipExportMode = "split" | "merge" | "both";

export interface ClipRange {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface ExportClipsResult {
  files: string[];
}

/**
 * Build clamped clip ranges from selected blocks (or all blocks if none are
 * selected), applying start/end padding in seconds.
 */
export function buildClipRanges(
  blocks: SubtitleBlock[],
  selectedIds: string[],
  padStartSec = 0,
  padEndSec = 0,
  maxDurationSec?: number,
): ClipRange[] {
  const selectedSet = new Set(selectedIds);
  const chosen =
    selectedSet.size > 0
      ? blocks.filter((b) => selectedSet.has(b.id))
      : blocks;

  const padS = Math.max(0, padStartSec);
  const padE = Math.max(0, padEndSec);

  return chosen
    .map((b, i) => {
      const startSec = Math.max(0, Math.round((b.start - padS) * 1000) / 1000);
      let endSec = Math.round((b.end + padE) * 1000) / 1000;
      if (maxDurationSec !== undefined && maxDurationSec > 0) {
        endSec = Math.min(maxDurationSec, endSec);
      }
      return {
        index: i + 1,
        startSec,
        endSec: Math.max(startSec + 0.05, endSec),
        text: b.text,
      };
    })
    .filter((r) => r.endSec > r.startSec);
}

export function buildMergedSubtitles(
  blocks: SubtitleBlock[],
  selectedIds: string[],
  padStartSec = 0,
  padEndSec = 0,
  maxDurationSec?: number,
): SubtitleBlock[] {
  const ranges = buildClipRanges(
    blocks,
    selectedIds,
    padStartSec,
    padEndSec,
    maxDurationSec,
  );
  const selectedSet = new Set(selectedIds);
  const chosen =
    selectedSet.size > 0
      ? blocks.filter((b) => selectedSet.has(b.id))
      : blocks;

  let cursor = 0;
  return ranges.map((r, i) => {
    const dur = Math.max(0.05, r.endSec - r.startSec);
    const orig = chosen[i];
    const leadPad = orig ? Math.max(0, orig.start - r.startSec) : 0;
    const tailPad = orig ? Math.max(0, r.endSec - orig.end) : 0;
    const start = Math.round((cursor + leadPad) * 1000) / 1000;
    const rawEnd = cursor + dur - tailPad;
    const end = Math.round(Math.max(start + 0.05, Math.min(cursor + dur, rawEnd)) * 1000) / 1000;
    cursor += dur;
    return {
      id: orig?.id ?? `merged-${i + 1}`,
      start,
      end,
      text: r.text,
    };
  });
}

export function calculateTotalClipDuration(
  blocks: SubtitleBlock[],
  selectedIds: string[],
  padStartSec = 0,
  padEndSec = 0,
  maxDurationSec?: number,
): number {
  const ranges = buildClipRanges(
    blocks,
    selectedIds,
    padStartSec,
    padEndSec,
    maxDurationSec,
  );
  return ranges.reduce((sum, r) => sum + Math.max(0, r.endSec - r.startSec), 0);
}

export function formatClipDurationSummary(totalSec: number): string {
  const rounded = Math.max(0, Math.round(totalSec));
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  const ss = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${ss}`;
  }
  return `${mins}:${ss}`;
}

export function deriveMergedSrtPath(
  exportedFiles: string[],
  outDir: string,
  baseName: string,
): string {
  const mergedAudio = exportedFiles.find((f) => /_merged\.[^.\\/]+$/i.test(f));
  if (mergedAudio) {
    return mergedAudio.replace(/\.[^.\\/]+$/, ".srt");
  }
  const sep = outDir.includes("\\") ? "\\" : "/";
  const cleanDir = outDir.replace(/[\\/]+$/, "");
  const safeStem = baseName.replace(/[<>:"/\\|?*]/g, "_").trim() || "clip";
  return `${cleanDir}${sep}${safeStem}_merged.srt`;
}

export async function exportAudioClips(params: {
  mediaPath: string;
  outDir: string;
  baseName: string;
  format: ClipFormat;
  mode: ClipExportMode;
  ranges: ClipRange[];
  fadeSec?: number;
  normalize?: boolean;
}): Promise<ExportClipsResult> {
  return invoke<ExportClipsResult>("export_audio_clips", params);
}
