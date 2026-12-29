import { useEffect, useState } from "react";
import { FolderOpen, Rocket } from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import {
  DEFAULT_LONG_STYLE,
  DEFAULT_SHORT_STYLE,
} from "../lib/ambient/types";
import { formatEpisodeTitle } from "../lib/ambient/title";
import type { AspectRatioKey } from "../lib/ambient/layouts";
import { countUnfinishedIncluded } from "../lib/autopilot/scan";
import { summarizeAutopilotItems } from "../lib/autopilot/state";
import {
  loadAutopilotState,
  loadLastAutopilotFolder,
} from "../lib/autopilot/storage";
import { useAutopilotStore } from "../state/autopilotStore";
import { AspectConfigCard } from "./video/AspectConfigCard";
import { VideoAspectPillTabs } from "./video/VideoAspectPillTabs";
import { VideoStylePresetsBar } from "./video/VideoStylePresetsBar";
import { VideoOutputColumn } from "./video/VideoOutputColumn";
import { VideoPreviewModal } from "./video/VideoPreviewModal";
import { RenderCompleteModal } from "./video/RenderCompleteModal";
import {
  YouTubeMinimizedBanner,
  YouTubeUploadModal,
} from "./video/YouTubeUploadModal";
import { useVideoRender } from "./video/useVideoRender";
import { useYouTubeUpload } from "./video/useYouTubeUpload";
import { useVideoTabEffects } from "./video/useVideoTabEffects";

export {
  VideoTabActions,
  VideoTabPhotoActions,
} from "./video/VideoTabToolbarActions";

export function VideoTab() {
  const [activeAspectTab, setActiveAspectTab] = useState<AspectRatioKey>("16:9");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [resumeBanner, setResumeBanner] = useState<{
    folder: string;
    pending: number;
    done: number;
    total: number;
  } | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const openAutopilotModal = useAutopilotStore((s) => s.openModal);
  const apInitialized = useAutopilotStore((s) => s.initialized);
  const apFolder = useAutopilotStore((s) => s.folder);
  const apItems = useAutopilotStore((s) => s.state.items);

  useEffect(() => {
    if (apInitialized && apFolder) {
      const pending = countUnfinishedIncluded(apItems);
      if (pending <= 0) {
        setResumeBanner(null);
      } else {
        const summary = summarizeAutopilotItems(apItems);
        setResumeBanner({
          folder: apFolder,
          pending,
          done: summary.done,
          total: summary.total,
        });
      }
      return;
    }
    let active = true;
    const lastFolder = loadLastAutopilotFolder();
    if (!lastFolder) return;
    void (async () => {
      try {
        const saved = await loadAutopilotState(lastFolder);
        if (!active || !saved) return;
        const pending = countUnfinishedIncluded(saved.items);
        if (pending <= 0) return;
        const summary = summarizeAutopilotItems(saved.items);
        setResumeBanner({
          folder: lastFolder,
          pending,
          done: summary.done,
          total: summary.total,
        });
      } catch {
        // ignore missing/unreadable state silently
      }
    })();
    return () => {
      active = false;
    };
  }, [apFolder, apInitialized, apItems]);

  const mediaPath = useAppStore((s) => s.mediaPath);
  const blocks = useAppStore((s) => s.blocks);
  const lastVideoAudioPath = useAppStore((s) => s.videoAudioPath);

  const photoPath = useAppStore((s) => s.videoPhotoPath);
  const photoPaths = useAppStore((s) => s.videoPhotoPaths);
  const effectivePhotos =
    photoPaths.length > 0 ? photoPaths : photoPath ? [photoPath] : [];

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
  const introCover16x9 = useAppStore((s) => s.videoIntroCover16x9);
  const introCover1x1 = useAppStore((s) => s.videoIntroCover1x1);
  const introCover9x16 = useAppStore((s) => s.videoIntroCover9x16);
  const coverPhoto16x9 = useAppStore((s) => s.videoCoverPhoto16x9);
  const coverPhoto1x1 = useAppStore((s) => s.videoCoverPhoto1x1);
  const coverPhoto9x16 = useAppStore((s) => s.videoCoverPhoto9x16);
  const titleOverride16x9 = useAppStore((s) => s.videoTitleOverride16x9);
  const titleOverride1x1 = useAppStore((s) => s.videoTitleOverride1x1);
  const titleOverride9x16 = useAppStore((s) => s.videoTitleOverride9x16);
  const font = useAppStore((s) => s.videoFont);
  const cycleSecs = useAppStore((s) => s.videoCycleSecs);
  const title = useAppStore((s) => s.videoTitle);
  const outDir = useAppStore((s) => s.videoOutDir);
  const outName = useAppStore((s) => s.videoOutName);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const running = useAppStore((s) => s.videoRunning);
  const batchItems = useAppStore((s) => s.videoBatchItems);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const selectedBatch = batchItems.filter((it) => it.selected && it.hasSrt);
  const isBatchMode = selectedBatch.length > 0;
  const effectiveAudio = mediaPath ?? "";
  const hasSubtitles = blocks.length > 0;
  const hasPhotos = effectivePhotos.length > 0;
  const renderedTitle = formatEpisodeTitle(title, titleMode, titleDelimiter);
  const t = useT();

  const missingItems: string[] = [];
  if (!isBatchMode) {
    if (!effectiveAudio) missingItems.push(t("video.missingAudio"));
    if (!hasSubtitles) missingItems.push(t("video.missingSrt"));
  }
  if (!hasPhotos) missingItems.push(t("video.missingPhotos"));
  if (!use16x9 && !use1x1 && !use9x16) missingItems.push(t("video.missingRatio"));
  if (!outDir.trim()) missingItems.push(t("video.missingOutDir"));

  const render = useVideoRender({
    effectiveAudio,
    effectivePhotos,
    hasSubtitles,
    isBatchMode,
    selectedBatch,
    renderedTitle,
    selectedOnly,
  });

  const yt = useYouTubeUpload({
    effectiveAudio,
    renderedTitle,
    title,
    completedFiles: render.completedFiles,
    completedTranscripts: render.completedTranscripts,
    completedTitles: render.completedTitles,
  });

  useVideoTabEffects({
    effectiveAudio,
    lastVideoAudioPath,
    title,
    outName,
    outDir,
    completedFilesCount: render.completedFiles.length,
    setRenderCompleteOpen: render.setRenderCompleteOpen,
    ytUploadFile: yt.ytUploadFile,
    ytMinimized: yt.ytMinimized,
    setYtMinimized: yt.setYtMinimized,
  });

  const needsCycle =
    effectivePhotos.length > 1 ||
    (use16x9 && (layouts16x9.length > 1 || themes16x9.length > 1)) ||
    (use1x1 && (layouts1x1.length > 1 || themes1x1.length > 1)) ||
    (use9x16 && (layouts9x16.length > 1 || themes9x16.length > 1));

  const enabledAspects: AspectRatioKey[] = [
    ...(use16x9 ? (["16:9"] as const) : []),
    ...(use1x1 ? (["1:1"] as const) : []),
    ...(use9x16 ? (["9:16"] as const) : []),
  ];

  const handleToggleAspect = (ratio: AspectRatioKey, checked: boolean) => {
    if (ratio === "16:9") setVideoField({ videoUse16x9: checked });
    else if (ratio === "1:1") setVideoField({ videoUse1x1: checked });
    else setVideoField({ videoUse9x16: checked });
    if (checked) {
      setActiveAspectTab(ratio);
    } else if (activeAspectTab === ratio) {
      const remaining = (["16:9", "1:1", "9:16"] as const).filter((r) => {
        if (r === ratio) return false;
        return r === "16:9" ? use16x9 : r === "1:1" ? use1x1 : use9x16;
      });
      if (remaining[0]) setActiveAspectTab(remaining[0]);
    }
  };

  const aspectConfigMap = {
    "16:9": {
      enabled: use16x9,
      label: t("video.ratio16x9Label"),
      selectedLayouts: layouts16x9,
      onChangeLayouts: (next: string[]) => setVideoField({ videoLayouts16x9: next }),
      selectedThemes: themes16x9,
      onChangeThemes: (next: string[]) => setVideoField({ videoThemes16x9: next }),
      style: style16x9,
      defaultStyle: DEFAULT_LONG_STYLE,
      onChangeStyle: (next: typeof style16x9) => setVideoField({ videoStyle16x9: next }),
      subtitleConfig: subtitle16x9,
      onChangeSubtitleConfig: (next: typeof subtitle16x9) =>
        setVideoField({ videoSubtitle16x9: next }),
      coverPhoto: coverPhoto16x9,
      onChangeCoverPhoto: (next: string) => setVideoField({ videoCoverPhoto16x9: next }),
      introCover: introCover16x9,
      onChangeIntroCover: (next: typeof introCover16x9) =>
        setVideoField({ videoIntroCover16x9: next }),
      titleOverride: titleOverride16x9,
      onChangeTitleOverride: (next: string) =>
        setVideoField({ videoTitleOverride16x9: next }),
    },
    "1:1": {
      enabled: use1x1,
      label: t("video.ratio1x1Label"),
      selectedLayouts: layouts1x1,
      onChangeLayouts: (next: string[]) => setVideoField({ videoLayouts1x1: next }),
      selectedThemes: themes1x1,
      onChangeThemes: (next: string[]) => setVideoField({ videoThemes1x1: next }),
      style: style1x1,
      defaultStyle: DEFAULT_SHORT_STYLE,
      onChangeStyle: (next: typeof style1x1) => setVideoField({ videoStyle1x1: next }),
      subtitleConfig: subtitle1x1,
      onChangeSubtitleConfig: (next: typeof subtitle1x1) =>
        setVideoField({ videoSubtitle1x1: next }),
      coverPhoto: coverPhoto1x1,
      onChangeCoverPhoto: (next: string) => setVideoField({ videoCoverPhoto1x1: next }),
      introCover: introCover1x1,
      onChangeIntroCover: (next: typeof introCover1x1) =>
        setVideoField({ videoIntroCover1x1: next }),
      titleOverride: titleOverride1x1,
      onChangeTitleOverride: (next: string) =>
        setVideoField({ videoTitleOverride1x1: next }),
    },
    "9:16": {
      enabled: use9x16,
      label: t("video.ratio9x16Label"),
      selectedLayouts: layouts9x16,
      onChangeLayouts: (next: string[]) => setVideoField({ videoLayouts9x16: next }),
      selectedThemes: themes9x16,
      onChangeThemes: (next: string[]) => setVideoField({ videoThemes9x16: next }),
      style: style9x16,
      defaultStyle: DEFAULT_SHORT_STYLE,
      onChangeStyle: (next: typeof style9x16) => setVideoField({ videoStyle9x16: next }),
      subtitleConfig: subtitle9x16,
      onChangeSubtitleConfig: (next: typeof subtitle9x16) =>
        setVideoField({ videoSubtitle9x16: next }),
      coverPhoto: coverPhoto9x16,
      onChangeCoverPhoto: (next: string) => setVideoField({ videoCoverPhoto9x16: next }),
      introCover: introCover9x16,
      onChangeIntroCover: (next: typeof introCover9x16) =>
        setVideoField({ videoIntroCover9x16: next }),
      titleOverride: titleOverride9x16,
      onChangeTitleOverride: (next: string) =>
        setVideoField({ videoTitleOverride9x16: next }),
    },
  } as const;
  const activeAspectCfg = aspectConfigMap[activeAspectTab];

  const copyStyleFrom = (source: AspectRatioKey) => {
    const srcStyle =
      source === "16:9" ? style16x9 : source === "1:1" ? style1x1 : style9x16;
    const srcSub =
      source === "16:9"
        ? subtitle16x9
        : source === "1:1"
          ? subtitle1x1
          : subtitle9x16;
    const patch: Partial<
      Pick<
        ReturnType<typeof useAppStore.getState>,
        | "videoStyle16x9"
        | "videoStyle1x1"
        | "videoStyle9x16"
        | "videoSubtitle16x9"
        | "videoSubtitle1x1"
        | "videoSubtitle9x16"
      >
    > = {};
    if (source !== "16:9" && use16x9) {
      patch.videoStyle16x9 = { ...srcStyle };
      patch.videoSubtitle16x9 = { ...srcSub };
    }
    if (source !== "1:1" && use1x1) {
      patch.videoStyle1x1 = { ...srcStyle };
      patch.videoSubtitle1x1 = { ...srcSub };
    }
    if (source !== "9:16" && use9x16) {
      patch.videoStyle9x16 = { ...srcStyle };
      patch.videoSubtitle9x16 = { ...srcSub };
    }
    setVideoField(patch);
  };

  return (
    <div className="video-tab">
      {resumeBanner && !bannerDismissed && (
        <div className="ap-resume-banner" role="status">
          <span className="ap-resume-banner-info">
            <Rocket size={14} />
            <span>
              {t("autopilot.resumeBanner", {
                pending: resumeBanner.pending,
                folder: resumeBanner.folder.split(/[\\/]/).pop() || resumeBanner.folder,
                done: resumeBanner.done,
                total: resumeBanner.total,
              })}
            </span>
          </span>
          <span className="ap-resume-banner-actions">
            <button
              type="button"
              className="primary"
              onClick={() => openAutopilotModal(resumeBanner.folder)}
            >
              {t("autopilot.resumeOpen")}
            </button>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
            >
              {t("autopilot.dismiss")}
            </button>
          </span>
        </div>
      )}

      {missingItems.length > 0 && (
        <div className="video-missing-banner" role="status">
          <span>⚠️ {t("video.missingBanner", { items: missingItems.join(" • ") })}</span>
        </div>
      )}

      {yt.ytUploadFile && yt.ytMinimized && (
        <YouTubeMinimizedBanner
          ytTitle={yt.ytTitle}
          ytUploading={yt.ytUploading}
          ytProgress={yt.ytProgress}
          ytUploadedUrl={yt.ytUploadedUrl}
          onRestore={() => yt.setYtMinimized(false)}
          onClose={() => yt.setYtUploadFile(null)}
        />
      )}

      {isBatchMode && (
        <div className="batch-align-unmatched" style={{ margin: "10px 14px 0" }}>
          <FolderOpen size={14} />
          <div style={{ flex: 1 }}>
            <strong>
              {t("batchVideo.queueBanner", { count: selectedBatch.length })}
            </strong>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => setVideoField({ videoBatchDialogOpen: true })}
          >
            {t("batchVideo.editQueue")}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => setVideoField({ videoBatchItems: [] })}
          >
            {t("batchVideo.clearQueue")}
          </button>
        </div>
      )}

      <div className="video-columns">
        <div className="video-col">
          <div className="ambient-step">
            <div className="video-top-design-head">
              <label className="step-title">{t("video.step2")}</label>
              <VideoStylePresetsBar disabled={running} />
            </div>

            <VideoAspectPillTabs
              use16x9={use16x9}
              use1x1={use1x1}
              use9x16={use9x16}
              activeAspect={activeAspectTab}
              onSelectAspect={setActiveAspectTab}
              onToggleAspect={handleToggleAspect}
              disabled={running}
            />

            <AspectConfigCard
              aspect={activeAspectTab}
              aspectEnabled={activeAspectCfg.enabled}
              {...activeAspectCfg}
              introCard={introCard}
              onChangeIntroCard={(next) => setVideoField({ videoIntroCard: next })}
              introCue={introCue}
              onChangeIntroCue={(next) => setVideoField({ videoIntroCue: next })}
              mainRenderedTitle={renderedTitle}
              font={font}
              onChangeFont={(next) => setVideoField({ videoFont: next })}
              needsCycle={needsCycle}
              cycleSecs={cycleSecs}
              onChangeCycleSecs={(next) => setVideoField({ videoCycleSecs: next })}
              onCopyStyleToOthers={
                enabledAspects.length > 1
                  ? () => copyStyleFrom(activeAspectTab)
                  : undefined
              }
              disabled={running}
            />
          </div>
        </div>

        <VideoOutputColumn
          activeAspect={activeAspectTab}
          effectiveAudio={effectiveAudio}
          effectivePhotosCount={effectivePhotos.length}
          hasSubtitles={hasSubtitles}
          isBatchMode={isBatchMode}
          selectedBatchCount={selectedBatch.length}
          renderedTitle={renderedTitle}
          selectedOnly={selectedOnly}
          onChangeSelectedOnly={setSelectedOnly}
          previewLoading={render.previewLoading}
          exportingCover={render.exportingCover}
          exportCoverProgress={render.exportCoverProgress}
          checking={render.checking}
          checkMsg={render.checkMsg}
          onCheckEnv={() => void render.checkEnv()}
          onPreviewFrame={(ratio) => void render.runPreviewFrame(ratio)}
          onExportCovers={() => void render.exportAllSelectedCovers()}
          onCancelExportCovers={render.cancelExportCovers}
          onRenderVideo={() => void render.renderVideo()}
          onStopRender={() => void render.stopRender()}
        />
      </div>

      {render.previewOpen && (
        <VideoPreviewModal
          previewRatio={render.previewRatio}
          previewLoading={render.previewLoading}
          previewError={render.previewError}
          previewDataUrl={render.previewDataUrl}
          introCard={introCard}
          exportingCover={render.exportingCover}
          hasOutDir={Boolean(outDir.trim())}
          onSelectRatio={(ratio) => void render.runPreviewFrame(ratio)}
          onExportCurrentCover={(ratio) => void render.exportSingleCover(ratio)}
          onClose={() => render.setPreviewOpen(false)}
        />
      )}

      {render.renderCompleteOpen &&
        render.completedFiles.length > 0 &&
        (!yt.ytUploadFile || yt.ytMinimized) && (
          <RenderCompleteModal
            completedFiles={render.completedFiles}
            ytHistory={yt.ytHistory}
            ytQueueItems={yt.ytQueueItems}
            batchScheduleStart={yt.batchScheduleStart}
            onChangeBatchScheduleStart={yt.setBatchScheduleStart}
            batchScheduleDays={yt.batchScheduleDays}
            onChangeBatchScheduleDays={yt.setBatchScheduleDays}
            onOpenYouTube={yt.openYouTubeModal}
            onOpenTikTok={(file) => void yt.openTikTokHelper(file)}
            onQueueAllYouTube={yt.enqueueAllCompletedYouTube}
            onClose={() => render.setRenderCompleteOpen(false)}
          />
        )}

      {yt.ytUploadFile && !yt.ytMinimized && (
        <YouTubeUploadModal
          ytUploadFile={yt.ytUploadFile}
          ytConnectedChannel={yt.ytConnectedChannel}
          ytHistory={yt.ytHistory}
          completedTranscripts={render.completedTranscripts}
          ytTitle={yt.ytTitle}
          onChangeYtTitle={yt.setYtTitle}
          ytDesc={yt.ytDesc}
          onChangeYtDesc={yt.setYtDesc}
          ytTags={yt.ytTags}
          onChangeYtTags={yt.setYtTags}
          ytPrivacy={yt.ytPrivacy}
          onChangeYtPrivacy={yt.setYtPrivacy}
          ytCategory={yt.ytCategory}
          onChangeYtCategory={yt.setYtCategory}
          ytPlaylists={yt.ytPlaylists}
          ytPlaylistId={yt.ytPlaylistId}
          onChangeYtPlaylistId={yt.setYtPlaylistId}
          ytPublishAt={yt.ytPublishAt}
          onChangeYtPublishAt={yt.setYtPublishAt}
          ytAutoThumbnail={yt.ytAutoThumbnail}
          onChangeYtAutoThumbnail={yt.setYtAutoThumbnail}
          ytUploading={yt.ytUploading}
          ytProgress={yt.ytProgress}
          ytUploadedUrl={yt.ytUploadedUrl}
          onMinimize={() => yt.setYtMinimized(true)}
          onClose={() => yt.setYtUploadFile(null)}
          onEnqueueSingle={yt.enqueueSingleYouTubeUpload}
          onStartUpload={() => void yt.runYouTubeUpload()}
        />
      )}
    </div>
  );
}
