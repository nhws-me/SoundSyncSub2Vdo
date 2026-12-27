import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import { fileStem } from "../../lib/ambient/types";
import { buildVideoOutputName } from "../../lib/ambient/title";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import {
  buildAspectJobFromState,
  getAspectCoverPhoto,
} from "./videoJobBuilder";

type UseVideoPreviewCoverArgs = {
  effectiveAudio: string;
  effectivePhotos: string[];
  renderedTitle: string;
};

export function useVideoPreviewCover({
  effectiveAudio,
  effectivePhotos,
  renderedTitle,
}: UseVideoPreviewCoverArgs) {
  const t = useT();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState<AspectRatioKey>("16:9");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [exportingCover, setExportingCover] = useState(false);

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

  const exportAllSelectedCovers = async () => {
    const s = useAppStore.getState();
    const ratios: AspectRatioKey[] = [
      ...(s.videoUse16x9 ? (["16:9"] as const) : []),
      ...(s.videoUse1x1 ? (["1:1"] as const) : []),
      ...(s.videoUse9x16 ? (["9:16"] as const) : []),
    ];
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
    runPreviewFrame,
    exportAllSelectedCovers,
    exportSingleCover,
  };
}
