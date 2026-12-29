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
import { resolveBatchEpisodeMeta } from "../../lib/ambient/batch";
import { fileStem } from "../../lib/ambient/types";
import { buildVideoOutputName } from "../../lib/ambient/title";
import { buildAspectJobFromState } from "./videoJobBuilder";
import { useVideoPreviewCover } from "./useVideoPreviewCover";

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
  const introCard = useAppStore((s) => s.videoIntroCard);
  const introCue = useAppStore((s) => s.videoIntroCue);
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
  const [completedTitles, setCompletedTitles] = useState<
    Record<string, string>
  >({});
  const [renderCompleteOpen, setRenderCompleteOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const previewCover = useVideoPreviewCover({
    effectiveAudio,
    effectivePhotos,
    renderedTitle,
    isBatchMode,
    selectedBatch,
  });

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
      const buildJobs = (overrideBaseTitle?: string) => {
        const s = useAppStore.getState();
        const jobs = [];
        if (use16x9) {
          jobs.push(
            buildAspectJobFromState(s, "16:9", effectivePhotos, renderedTitle, false, overrideBaseTitle),
          );
        }
        if (use1x1) {
          jobs.push(
            buildAspectJobFromState(s, "1:1", effectivePhotos, renderedTitle, false, overrideBaseTitle),
          );
        }
        if (use9x16) {
          jobs.push(
            buildAspectJobFromState(s, "9:16", effectivePhotos, renderedTitle, false, overrideBaseTitle),
          );
        }
        return jobs;
      };

      if (isBatchMode) {
        let doneCount = 0;
        let errCount = 0;

        const batchCreated: string[] = [];
        const batchTranscripts: Record<string, string[]> = {};
        const batchTitles: Record<string, string> = {};
        for (let i = 0; i < selectedBatch.length; i++) {
          if (useAppStore.getState().videoStopRequested) break;
          const cur = selectedBatch[i];
          const chosenPhoto = effectivePhotos.join("|");
          const { batchTitle, batchOutName } = resolveBatchEpisodeMeta(
            cur,
            titleMode,
            titleDelimiter,
          );
          const jobs = buildJobs(batchTitle);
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
              batchTitles[f] = batchTitle;
            }
            appendLog(t("video.batchItemOk", { name: cur.name }), "ok");
            if (
              useAppStore.getState().videoBatchSaveCovers &&
              !useAppStore.getState().videoStopRequested
            ) {
              try {
                const coverFiles = await invoke<string[]>(
                  "export_ambient_cover",
                  {
                    pythonPath,
                    photoPath: effectivePhotos[0] ?? "",
                    outDir,
                    outName: batchOutName,
                    jobs,
                    fontFamily: font,
                    title: batchTitle,
                    speaker,
                    cycleSecs,
                    introCard,
                  },
                );
                if (coverFiles.length > 0) {
                  appendLog(
                    t("video.batchCoverOk", {
                      name: cur.name,
                      count: coverFiles.length,
                    }),
                    "ok",
                  );
                }
              } catch (coverErr) {
                const coverMsg =
                  coverErr instanceof Error
                    ? coverErr.message
                    : String(coverErr);
                appendLog(
                  t("video.batchCoverErr", { name: cur.name, msg: coverMsg }),
                  "err",
                );
              }
            }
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
            setCompletedTitles(batchTitles);
            setRenderCompleteOpen(true);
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
          if (
            useAppStore.getState().videoBatchSaveCovers &&
            !useAppStore.getState().videoStopRequested
          ) {
            try {
              const coverFiles = await invoke<string[]>(
                "export_ambient_cover",
                {
                  pythonPath,
                  photoPath: effectivePhotos[0] ?? "",
                  outDir,
                  outName: finalOutName,
                  jobs,
                  fontFamily: font,
                  title: renderedTitle,
                  speaker,
                  cycleSecs,
                  introCard,
                },
              );
              if (coverFiles.length > 0) {
                appendLog(
                  t("video.batchCoverOk", {
                    name: finalOutName,
                    count: coverFiles.length,
                  }),
                  "ok",
                );
              }
            } catch (coverErr) {
              const coverMsg =
                coverErr instanceof Error ? coverErr.message : String(coverErr);
              appendLog(
                t("video.batchCoverErr", { name: finalOutName, msg: coverMsg }),
                "err",
              );
            }
          }
          if (res.files.length > 0) {
            setCompletedFiles(res.files);
            setCompletedTitles({});
            if (selectedLines && selectedLines.length > 0) {
              const scopedTranscripts: Record<string, string[]> = {};
              for (const f of res.files) {
                scopedTranscripts[f] = selectedLines;
              }
              setCompletedTranscripts(scopedTranscripts);
            } else {
              setCompletedTranscripts({});
            }
            setRenderCompleteOpen(true);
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

  return {
    completedFiles,
    setCompletedFiles,
    completedTranscripts,
    completedTitles,
    renderCompleteOpen,
    setRenderCompleteOpen,
    checking,
    checkMsg,
    checkEnv,
    ...previewCover,
    renderVideo,
    stopRender,
  };
}
