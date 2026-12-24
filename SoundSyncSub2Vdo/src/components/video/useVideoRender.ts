import { useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import { blocksToSrt } from "../../lib/srt/generate";
import { parseSrt } from "../../lib/srt/parse";
import { readTextFile } from "../../lib/audio/tauri";
import {
  buildClipRanges,
  buildMergedSubtitles,
  exportAudioClips,
} from "../../lib/audio/clips";
import { parseAmbientProgressLine } from "../../lib/align/progress";
import { humanizeAmbientLog } from "../../lib/ambient/log";
import { playAlignNotificationSound } from "../../lib/align/notify";
import { fileStem } from "../../lib/ambient/types";
import {
  buildVideoOutputName,
  formatEpisodeTitle,
} from "../../lib/ambient/title";
import { resolveEngineSubtitleArgs } from "../../lib/ambient/subtitleMode";
import type { AspectRatioKey } from "../../lib/ambient/layouts";

let lastRenderedPhotoOrder: string[] = [];

type UseVideoRenderArgs = {
  effectiveAudio: string;
  effectivePhotos: string[];
  hasSubtitles: boolean;
  isBatchMode: boolean;
  selectedBatch: ReturnType<typeof useAppStore.getState>["videoBatchItems"];
  renderedTitle: string;
  selectedOnly: boolean;
};

export function useVideoRender({
  effectiveAudio,
  effectivePhotos,
  hasSubtitles,
  isBatchMode,
  selectedBatch,
  renderedTitle,
  selectedOnly,
}: UseVideoRenderArgs) {
  const t = useT();
  const blocks = useAppStore((s) => s.blocks);
  const selectedBlockIds = useAppStore((s) => s.selectedBlockIds);
  const pythonPath = useAppStore((s) => s.settings.alignment.pythonPath);
  const appendLog = useAppStore((s) => s.appendLog);

  const use16x9 = useAppStore((s) => s.videoUse16x9);
  const use1x1 = useAppStore((s) => s.videoUse1x1);
  const use9x16 = useAppStore((s) => s.videoUse9x16);
  const layouts16x9 = useAppStore((s) => s.videoLayouts16x9);
  const layouts1x1 = useAppStore((s) => s.videoLayouts1x1);
  const layouts9x16 = useAppStore((s) => s.videoLayouts9x16);
  const themes16x9 = useAppStore((s) => s.videoThemes16x9);
  const themes1x1 = useAppStore((s) => s.videoThemes1x1);
  const themes9x16 = useAppStore((s) => s.videoThemes9x16);
  const style16x9 = useAppStore((s) => s.videoStyle16x9);
  const style1x1 = useAppStore((s) => s.videoStyle1x1);
  const style9x16 = useAppStore((s) => s.videoStyle9x16);
  const subtitle16x9 = useAppStore((s) => s.videoSubtitle16x9);
  const subtitle1x1 = useAppStore((s) => s.videoSubtitle1x1);
  const subtitle9x16 = useAppStore((s) => s.videoSubtitle9x16);
  const introCard = useAppStore((s) => s.videoIntroCard);
  const introCue = useAppStore((s) => s.videoIntroCue);
  const introCoverMode = useAppStore((s) => s.videoIntroCoverMode);
  const introTitlePos = useAppStore((s) => s.videoIntroTitlePos);
  const introScrim = useAppStore((s) => s.videoIntroScrim);
  const introHideTitle = useAppStore((s) => s.videoIntroHideTitle);
  const font = useAppStore((s) => s.videoFont);
  const cycleSecs = useAppStore((s) => s.videoCycleSecs);
  const encoder = useAppStore((s) => s.videoEncoder);
  const title = useAppStore((s) => s.videoTitle);
  const speaker = useAppStore((s) => s.videoSpeaker);
  const outDir = useAppStore((s) => s.videoOutDir);
  const outName = useAppStore((s) => s.videoOutName);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const fps = useAppStore((s) => s.videoFps);
  const running = useAppStore((s) => s.videoRunning);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const [completedFiles, setCompletedFiles] = useState<string[]>([]);
  const [completedTranscripts, setCompletedTranscripts] = useState<
    Record<string, string[]>
  >({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState<AspectRatioKey>("16:9");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const checkEnv = async () => {
    setChecking(true);
    setCheckMsg(null);
    try {
      const res = await invoke<{ ok: boolean; detail: string }>(
        "check_ambient_python",
        { pythonPath },
      );
      setCheckMsg({ ok: res.ok, text: res.detail });
    } catch (e) {
      setCheckMsg({
        ok: false,
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setChecking(false);
    }
  };

  const stopRender = async () => {
    setVideoField({ videoStopping: true, videoStopRequested: true });
    await invoke("cancel_ambient_video").catch(() => {});
  };

  const buildAspectJob = (ratio: AspectRatioKey, fallbackDefaults = false) => {
    const subArgs = resolveEngineSubtitleArgs(
      ratio === "16:9" ? subtitle16x9 : ratio === "1:1" ? subtitle1x1 : subtitle9x16,
    );
    const mode = ratio === "16:9" ? "long" : ratio === "1:1" ? "short" : "vertical";
    const layouts =
      ratio === "16:9" ? layouts16x9 : ratio === "1:1" ? layouts1x1 : layouts9x16;
    const themes =
      ratio === "16:9" ? themes16x9 : ratio === "1:1" ? themes1x1 : themes9x16;
    const style =
      ratio === "16:9" ? style16x9 : ratio === "1:1" ? style1x1 : style9x16;
    return {
      mode,
      layout: layouts.join(",") || (fallbackDefaults ? "blend" : ""),
      theme: themes.join(",") || (fallbackDefaults ? "auto" : ""),
      subtitleMode: subArgs.subtitleMode,
      textAlign: subArgs.textAlign,
      ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
      ...style,
    };
  };

  const renderVideo = async () => {
    if (!outDir || (!use16x9 && !use1x1 && !use9x16) || running) return;
    if (!isBatchMode && (!effectiveAudio || !hasSubtitles || effectivePhotos.length === 0)) return;

    setVideoField({
      videoRunning: true,
      videoStopping: false,
      videoStopRequested: false,
      videoProgress: { pct: 0, label: t("video.startingRender") },
    });

    let activeBatchLabel = "";
    const unlisten = await listen<string>("ambient-progress", (e) => {
      appendLog(`[Ambient] ${humanizeAmbientLog(e.payload)}`, "info");
      const parsed = parseAmbientProgressLine(e.payload);
      if (parsed) {
        setVideoField({
          videoProgress: {
            pct: parsed.pct,
            label: activeBatchLabel
              ? `${activeBatchLabel} · ${parsed.label}`
              : parsed.label,
          },
        });
      }
    });

    try {
      const buildJobs = () => {
        const jobs = [];
        if (use16x9) jobs.push(buildAspectJob("16:9"));
        if (use1x1) jobs.push(buildAspectJob("1:1"));
        if (use9x16) jobs.push(buildAspectJob("9:16"));
        return jobs;
      };

      if (isBatchMode) {
        let doneCount = 0;
        let errCount = 0;

        const batchCreated: string[] = [];
        const batchTranscripts: Record<string, string[]> = {};
        for (let i = 0; i < selectedBatch.length; i++) {
          if (useAppStore.getState().videoStopRequested) break;
          const jobs = buildJobs();
          const cur = selectedBatch[i];
          const stem = fileStem(cur.path);
          const chosenPhoto = effectivePhotos.join("|");
          const batchTitle = cur.customTitle?.trim()
            ? cur.customTitle.trim()
            : formatEpisodeTitle(stem, titleMode, titleDelimiter);
          const batchOutName = buildVideoOutputName(stem, batchTitle, stem);
          activeBatchLabel = `[${i + 1}/${selectedBatch.length}] ${cur.name}`;
          setVideoField({
            videoProgress: { pct: 0, label: activeBatchLabel },
          });

          try {
            const srtContent = await readTextFile(cur.srtPath);
            const res = await invoke<{ files: string[]; lastPhotoOrder?: string[] }>(
              "render_ambient_video",
              {
                pythonPath,
                mediaPath: cur.path,
                photoPath: chosenPhoto,
                srtContent,
                outDir,
                outName: batchOutName,
                jobs,
                fontFamily: font,
                title: batchTitle,
                speaker,
                fps,
                cycleSecs,
                encoder,
                introCard,
                introCue,
                introCoverMode,
                introTitlePos,
                introScrim,
                introHideTitle,
                prevPhotoOrder: lastRenderedPhotoOrder,
              },
            );
            if (res.lastPhotoOrder && res.lastPhotoOrder.length > 0) {
              lastRenderedPhotoOrder = res.lastPhotoOrder;
            }
            doneCount++;
            batchCreated.push(...res.files);
            const cueLines = parseSrt(srtContent).map((b) => b.text);
            for (const f of res.files) {
              batchTranscripts[f] = cueLines;
            }
            appendLog(t("video.batchItemOk", { name: cur.name }), "ok");
            if (useAppStore.getState().videoNotifySound && i < selectedBatch.length - 1) {
              playAlignNotificationSound(1);
            }
          } catch (e) {
            if (useAppStore.getState().videoStopRequested) break;
            errCount++;
            const msg = e instanceof Error ? e.message : String(e);
            appendLog(t("video.batchItemErr", { name: cur.name, msg }), "err");
          }
        }

        if (!useAppStore.getState().videoStopRequested) {
          setVideoField({
            videoProgress: { pct: 100, label: t("video.allDone") },
          });
          if (useAppStore.getState().videoNotifySound && doneCount > 0) {
            playAlignNotificationSound(2);
          }
          if (batchCreated.length > 0) {
            setCompletedFiles(batchCreated);
            setCompletedTranscripts(batchTranscripts);
          }
          toast.ok(t("batchVideo.finished", { done: doneCount, error: errCount }));
        } else {
          toast.ok(t("toolbar.stopping"));
        }
      } else {
        let targetAudio = effectiveAudio;
        let srtContent = blocksToSrt(blocks);
        let selectedLines: string[] | null = null;
        const origBase = outName.trim() || fileStem(effectiveAudio);
        const finalOutName = buildVideoOutputName(origBase, renderedTitle, title);

        const tempCleanupPaths: string[] = [];
        try {
          if (selectedOnly && selectedBlockIds.length > 0) {
            setVideoField({
              videoProgress: {
                pct: 5,
                label: t("video.cuttingClips", { count: selectedBlockIds.length }),
              },
            });
            const ranges = buildClipRanges(blocks, selectedBlockIds, 0.1, 0.2);
            const mergedRes = await exportAudioClips({
              mediaPath: effectiveAudio,
              outDir,
              baseName: `${finalOutName}_clips`,
              format: "wav",
              mode: "merge",
              ranges,
            });
            if (!mergedRes.files[0]) {
              throw new Error(t("video.noMergedClip"));
            }
            tempCleanupPaths.push(...mergedRes.files);
            targetAudio = mergedRes.files[0];
            const shiftedBlocks = buildMergedSubtitles(
              blocks,
              selectedBlockIds,
              0.1,
              0.2,
            );
            srtContent = blocksToSrt(shiftedBlocks);
            selectedLines = shiftedBlocks
              .map((b) => b.text.trim())
              .filter(Boolean);
          }

          const jobs = buildJobs();
          appendLog(
            t("video.renderingLog", { modes: jobs.map((j) => j.mode).join(" + "), font, encoder }),
            "run",
          );
          const res = await invoke<{ files: string[]; lastPhotoOrder?: string[] }>(
            "render_ambient_video",
            {
              pythonPath,
              mediaPath: targetAudio,
              photoPath: effectivePhotos.join("|"),
              srtContent,
              outDir,
              outName: finalOutName,
              jobs,
              fontFamily: font,
              title: renderedTitle,
              speaker,
              fps,
              cycleSecs,
              encoder,
              introCard,
              introCue,
              introCoverMode,
              introTitlePos,
              introScrim,
              introHideTitle,
              prevPhotoOrder: lastRenderedPhotoOrder,
            },
          );
          if (res.lastPhotoOrder && res.lastPhotoOrder.length > 0) {
            lastRenderedPhotoOrder = res.lastPhotoOrder;
          }
          setVideoField({
            videoProgress: { pct: 100, label: t("video.renderDone") },
          });
          if (useAppStore.getState().videoNotifySound) {
            playAlignNotificationSound(1);
          }
          appendLog(
            t("video.renderDoneLog", { count: res.files.length, dir: outDir }),
            "ok",
          );
          if (res.files.length > 0) {
            setCompletedFiles(res.files);
            if (selectedLines && selectedLines.length > 0) {
              const scopedTranscripts: Record<string, string[]> = {};
              for (const f of res.files) {
                scopedTranscripts[f] = selectedLines;
              }
              setCompletedTranscripts(scopedTranscripts);
            } else {
              setCompletedTranscripts({});
            }
          }
          toast.ok(t("toast.ambientDone", { count: res.files.length }));
        } finally {
          if (tempCleanupPaths.length > 0) {
            void invoke<number>("cleanup_temp_files", {
              paths: tempCleanupPaths,
            }).catch(() => {});
          }
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!useAppStore.getState().videoStopRequested) {
        appendLog(t("video.renderFailLog", { msg }), "err");
        toast.err(t("toast.ambientFailed", { error: msg }));
      }
    } finally {
      unlisten();
      setVideoField({
        videoRunning: false,
        videoStopping: false,
        videoStopRequested: false,
        videoProgress: null,
      });
    }
  };

  const runPreviewFrame = async (ratio: AspectRatioKey) => {
    if (effectivePhotos.length === 0) {
      toast.err(t("video.needPhotoForPreview"));
      return;
    }
    setPreviewOpen(true);
    setPreviewRatio(ratio);
    setPreviewLoading(true);
    setPreviewError(null);
    const job = buildAspectJob(ratio, true);
    try {
      const dataUrl = await invoke<string>("preview_ambient_frame", {
        pythonPath,
        photoPath: effectivePhotos[0],
        job,
        fontFamily: font,
        title: renderedTitle || title || t("video.sampleTitle"),
        speaker,
        cycleSecs,
        introCard,
        introCoverMode,
        introTitlePos,
        introScrim,
        introHideTitle,
      });
      setPreviewDataUrl(dataUrl);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewLoading(false);
    }
  };

  return {
    completedFiles,
    setCompletedFiles,
    completedTranscripts,
    checking,
    checkMsg,
    checkEnv,
    previewOpen,
    setPreviewOpen,
    previewLoading,
    previewDataUrl,
    previewRatio,
    previewError,
    renderVideo,
    stopRender,
    runPreviewFrame,
  };
}
