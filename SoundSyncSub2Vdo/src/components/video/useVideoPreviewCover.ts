import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import {
  resolveBatchEpisodeMeta,
  type BatchVideoItem,
} from "../../lib/ambient/batch";
import { fileStem } from "../../lib/ambient/types";
import { buildVideoOutputName } from "../../lib/ambient/title";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import {
  buildAspectJobFromState,
  getAspectCoverPhoto,
} from "./videoJobBuilder";

export interface ExportCoverProgress {
  current: number;
  total: number;
  name: string;
}

type UseVideoPreviewCoverArgs = {
  effectiveAudio: string;
  effectivePhotos: string[];
  renderedTitle: string;
  isBatchMode: boolean;
  selectedBatch: BatchVideoItem[];
};

export function useVideoPreviewCover({
  effectiveAudio,
  effectivePhotos,
  renderedTitle,
  isBatchMode,
  selectedBatch,
}: UseVideoPreviewCoverArgs) {
  const t = useT();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState<AspectRatioKey>("16:9");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [exportingCover, setExportingCover] = useState(false);
  const [exportCoverProgress, setExportCoverProgress] =
    useState<ExportCoverProgress | null>(null);
  const cancelExportRef = useRef(false);

  const cancelExportCovers = () => {
    cancelExportRef.current = true;
  };

  const runPreviewFrame = async (ratio: AspectRatioKey) => {
    const s = useAppStore.getState();
    const aspectCoverPhoto = getAspectCoverPhoto(s, ratio);
    const basePhoto =
      effectivePhotos[0] || (s.videoIntroCard ? aspectCoverPhoto.trim() : "");
    if (!basePhoto) {
      toast.err(t("video.needPhotoForPreview"));
      return;
    }
    setPreviewOpen(true);
    setPreviewRatio(ratio);
    setPreviewLoading(true);
    setPreviewError(null);
    const job = buildAspectJobFromState(
      s,
      ratio,
      effectivePhotos,
      renderedTitle,
      true,
    );
    try {
      const dataUrl = await invoke<string>("preview_ambient_frame", {
        pythonPath: s.settings.alignment.pythonPath,
        photoPath: basePhoto,
        job,
        fontFamily: s.videoFont,
        title: job.title || renderedTitle || s.videoTitle || t("video.sampleTitle"),
        speaker: s.videoSpeaker,
        cycleSecs: s.videoCycleSecs,
        introCard: s.videoIntroCard,
      });
      setPreviewDataUrl(dataUrl);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewLoading(false);
    }
  };

  const exportCoversForRatios = async (ratios: AspectRatioKey[]) => {
    if (exportingCover || ratios.length === 0) return;
    const s = useAppStore.getState();
    if (!s.videoOutDir.trim()) {
      toast.err(t("video.needOutDirForCover"));
      return;
    }
    const basePhoto = effectivePhotos[0] ?? "";
    const hasPhotoForAll = ratios.every(
      (r) =>
        Boolean(basePhoto) ||
        (s.videoIntroCard && Boolean(getAspectCoverPhoto(s, r).trim())),
    );
    if (!hasPhotoForAll) {
      toast.err(t("video.needPhotoForPreview"));
      return;
    }

    const origBase =
      s.videoOutName.trim() ||
      (effectiveAudio ? fileStem(effectiveAudio) : "") ||
      "output";
    const finalOutName = buildVideoOutputName(origBase, renderedTitle, s.videoTitle);
    const jobs = ratios.map((r) =>
      buildAspectJobFromState(s, r, effectivePhotos, renderedTitle, true),
    );

    setExportingCover(true);
    try {
      const files = await invoke<string[]>("export_ambient_cover", {
        pythonPath: s.settings.alignment.pythonPath,
        photoPath: basePhoto,
        outDir: s.videoOutDir.trim(),
        outName: finalOutName,
        jobs,
        fontFamily: s.videoFont,
        title: renderedTitle || s.videoTitle || t("video.sampleTitle"),
        speaker: s.videoSpeaker,
        cycleSecs: s.videoCycleSecs,
        introCard: s.videoIntroCard,
      });
      if (files.length > 0) {
        toast.ok(t("video.exportCoverDone", { count: files.length }), {
          label: t("video.openFolder"),
          onClick: () => {
            void revealItemInDir(files[0]);
          },
        });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.err(t("video.exportCoverFailed", { error: msg }));
    } finally {
      setExportingCover(false);
    }
  };

  const exportBatchCovers = async (ratios: AspectRatioKey[]) => {
    if (exportingCover || ratios.length === 0 || selectedBatch.length === 0) {
      return;
    }
    const s = useAppStore.getState();
    const outDir = s.videoOutDir.trim();
    if (!outDir) {
      toast.err(t("video.needOutDirForCover"));
      return;
    }
    const basePhoto = effectivePhotos[0] ?? "";
    const hasPhotoForAll = ratios.every(
      (r) =>
        Boolean(basePhoto) ||
        (s.videoIntroCard && Boolean(getAspectCoverPhoto(s, r).trim())),
    );
    if (!hasPhotoForAll) {
      toast.err(t("video.needPhotoForPreview"));
      return;
    }

    cancelExportRef.current = false;
    setExportingCover(true);
    const exportedFiles: string[] = [];
    let doneCount = 0;
    let errCount = 0;

    for (let i = 0; i < selectedBatch.length; i++) {
      if (cancelExportRef.current) break;
      const it = selectedBatch[i];
      setExportCoverProgress({
        current: i + 1,
        total: selectedBatch.length,
        name: it.name,
      });

      const { batchTitle, batchOutName } = resolveBatchEpisodeMeta(
        it,
        s.videoTitleMode,
        s.videoTitleDelimiter,
      );
      const jobs = ratios.map((r) =>
        buildAspectJobFromState(
          s,
          r,
          effectivePhotos,
          s.videoTitle,
          true,
          batchTitle,
        ),
      );

      try {
        const files = await invoke<string[]>("export_ambient_cover", {
          pythonPath: s.settings.alignment.pythonPath,
          photoPath: basePhoto,
          outDir,
          outName: batchOutName,
          jobs,
          fontFamily: s.videoFont,
          title: batchTitle,
          speaker: s.videoSpeaker,
          cycleSecs: s.videoCycleSecs,
          introCard: s.videoIntroCard,
        });
        exportedFiles.push(...files);
        doneCount++;
      } catch (e) {
        errCount++;
        const msg = e instanceof Error ? e.message : String(e);
        s.appendLog(t("video.batchCoverErr", { name: it.name, msg }), "err");
      }
    }

    setExportCoverProgress(null);
    setExportingCover(false);

    if (exportedFiles.length > 0) {
      toast.ok(
        t("batchVideo.exportCoversDone", {
          count: exportedFiles.length,
          episodes: doneCount,
        }),
        {
          label: t("video.openFolder"),
          onClick: () => {
            void revealItemInDir(exportedFiles[0]);
          },
        },
      );
      if (errCount > 0 && !cancelExportRef.current) {
        toast.err(t("batchVideo.exportCoversPartialErr", { error: errCount }));
      }
    } else if (cancelExportRef.current) {
      toast.ok(t("batchVideo.exportCoversCancelled"));
    } else if (errCount > 0) {
      toast.err(t("batchVideo.exportCoversPartialErr", { error: errCount }));
    }
  };

  const exportAllSelectedCovers = async () => {
    const s = useAppStore.getState();
    const ratios: AspectRatioKey[] = [
      ...(s.videoUse16x9 ? (["16:9"] as const) : []),
      ...(s.videoUse1x1 ? (["1:1"] as const) : []),
      ...(s.videoUse9x16 ? (["9:16"] as const) : []),
    ];
    if (isBatchMode && selectedBatch.length > 0) {
      await exportBatchCovers(ratios);
      return;
    }
    await exportCoversForRatios(ratios);
  };

  const exportSingleCover = async (ratio: AspectRatioKey) => {
    await exportCoversForRatios([ratio]);
  };

  return {
    previewOpen,
    setPreviewOpen,
    previewLoading,
    previewDataUrl,
    previewRatio,
    previewError,
    exportingCover,
    exportCoverProgress,
    runPreviewFrame,
    exportAllSelectedCovers,
    exportSingleCover,
    cancelExportCovers,
  };
}
