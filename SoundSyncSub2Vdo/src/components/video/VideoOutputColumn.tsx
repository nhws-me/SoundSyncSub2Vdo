import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Film,
  FolderOpen,
  ImageDown,
  Loader2,
  Square,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { playAlignNotificationSound } from "../../lib/align/notify";
import { saveBatchSaveCoversPref } from "../../lib/ambient/batch";
import { fileStem } from "../../lib/ambient/types";
import { flattenSingleLineTitle } from "../../lib/ambient/title";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import { VideoTitleCard } from "./VideoTitleCard";
import type { ExportCoverProgress } from "./useVideoPreviewCover";

type VideoOutputColumnProps = {
  activeAspect: AspectRatioKey;
  effectiveAudio: string;
  effectivePhotosCount: number;
  hasSubtitles: boolean;
  isBatchMode: boolean;
  selectedBatchCount: number;
  missingItems: string[];
  renderedTitle: string;
  selectedOnly: boolean;
  onChangeSelectedOnly: (v: boolean) => void;
  previewLoading: boolean;
  exportingCover: boolean;
  exportCoverProgress: ExportCoverProgress | null;
  checking: boolean;
  checkMsg: { ok: boolean; text: string } | null;
  onCheckEnv: () => void;
  onPreviewFrame: (ratio: AspectRatioKey) => void;
  onExportCovers: () => void;
  onCancelExportCovers: () => void;
  onRenderVideo: () => void;
  onStopRender: () => void;
};

export function VideoOutputColumn({
  activeAspect,
  effectiveAudio,
  effectivePhotosCount,
  hasSubtitles,
  isBatchMode,
  selectedBatchCount,
  missingItems,
  renderedTitle,
  selectedOnly,
  onChangeSelectedOnly,
  previewLoading,
  exportingCover,
  exportCoverProgress,
  checking,
  checkMsg,
  onCheckEnv,
  onPreviewFrame,
  onExportCovers,
  onCancelExportCovers,
  onRenderVideo,
  onStopRender,
}: VideoOutputColumnProps) {
  const t = useT();
  const [showTech, setShowTech] = useState(false);
  const [editingOutName, setEditingOutName] = useState(false);

  const selectedBlockIds = useAppStore((s) => s.selectedBlockIds);
  const use16x9 = useAppStore((s) => s.videoUse16x9);
  const use1x1 = useAppStore((s) => s.videoUse1x1);
  const use9x16 = useAppStore((s) => s.videoUse9x16);
  const encoder = useAppStore((s) => s.videoEncoder);
  const title = useAppStore((s) => s.videoTitle);
  const outDir = useAppStore((s) => s.videoOutDir);
  const outName = useAppStore((s) => s.videoOutName);
  const notifySound = useAppStore((s) => s.videoNotifySound);
  const saveCoversWithVideo = useAppStore((s) => s.videoBatchSaveCovers);
  const running = useAppStore((s) => s.videoRunning);
  const stopping = useAppStore((s) => s.videoStopping);
  const progress = useAppStore((s) => s.videoProgress);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const hasAnyRatio = use16x9 || use1x1 || use9x16;

  const pickOutDir = async () => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: outDir || undefined,
    });
    if (typeof picked === "string") setVideoField({ videoOutDir: picked });
  };

  return (
    <div className="video-col">
      <VideoTitleCard
        effectiveAudio={effectiveAudio}
        renderedTitle={renderedTitle}
        running={running}
      />

      <div
        className={`ambient-step video-output-step ${outDir.trim() ? "is-ready" : "is-missing"}`}
        aria-labelledby="video-output-folder-label"
      >
        <label id="video-output-folder-label" className="step-title">
          {t("video.step4")}
        </label>
        {missingItems.length > 0 && (
          <div className="video-missing-banner video-missing-inline" role="status">
            <span>⚠️ {t("video.missingBanner", { items: missingItems.join(" • ") })}</span>
          </div>
        )}

        <div className="step-row">
          <button
            type="button"
            className={`output-folder-button ${!outDir.trim() ? "needs-input" : "primary"}`}
            onClick={() => void pickOutDir()}
            disabled={running}
          >
            <FolderOpen size={14} /> {t("ambient.pickOutDir")}
          </button>
          <span className={`muted step-file ${!outDir.trim() ? "missing-text" : ""}`}>
            {outDir || t("ambient.noOutDir")}
          </span>
        </div>
        {!outDir.trim() && (
          <span className="missing-text" role="status">
            {t("video.needOutDirWarn")}
          </span>
        )}
        {editingOutName ? (
          <div className="video-outname-edit-row">
            <span style={{ flexShrink: 0 }}>{t("ambient.outNameLabel")}</span>
            <input
              type="text"
              value={outName}
              onChange={(e) => setVideoField({ videoOutName: e.target.value })}
              placeholder="filename"
              disabled={running}
              style={{ flex: 1, minWidth: 120 }}
            />
            <button
              type="button"
              disabled={running || !title.trim()}
              onClick={() => {
                setVideoField({ videoOutName: flattenSingleLineTitle(title) });
                setEditingOutName(false);
              }}
              title={t("video.useTitleNameHint")}
            >
              {t("video.useTitleName")}
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => setEditingOutName(false)}
            >
              {t("video.doneEditFileName")}
            </button>
          </div>
        ) : (
          <div className="muted video-outname-row">
            <span className="video-outname-text">
              {t("video.outFileLabel")}{" "}
              <strong>
                {flattenSingleLineTitle(
                  outName ||
                    (effectiveAudio ? fileStem(effectiveAudio) : "") ||
                    title ||
                    "output",
                ) || "output"}
                .mp4
              </strong>
            </span>
            <span className="video-outname-actions">
              <button
                type="button"
                disabled={running}
                onClick={() => setEditingOutName(true)}
              >
                {t("video.editFileName")}
              </button>
              <button
                type="button"
                disabled={running || !title.trim()}
                title={t("video.useTitleNameHint")}
                onClick={() =>
                  setVideoField({ videoOutName: flattenSingleLineTitle(title) })
                }
              >
                {t("video.useTitleName")}
              </button>
            </span>
          </div>
        )}
        <label className="ambient-check-item">
          <input
            type="checkbox"
            checked={notifySound}
            disabled={running}
            onChange={(e) => {
              const checked = e.target.checked;
              setVideoField({ videoNotifySound: checked });
              if (checked) {
                playAlignNotificationSound(1);
              }
            }}
          />
          <span>{t("align.notifySound")}</span>
        </label>
        <label className="ambient-check-item">
          <input
            type="checkbox"
            checked={saveCoversWithVideo}
            disabled={running || exportingCover}
            onChange={(e) => {
              const next = e.target.checked;
              saveBatchSaveCoversPref(next);
              setVideoField({ videoBatchSaveCovers: next });
            }}
          />
          <span>{t("batchVideo.saveCoversWithVideo")}</span>
        </label>
        {!isBatchMode && selectedBlockIds.length > 0 && (
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={selectedOnly}
              disabled={running}
              onChange={(e) => onChangeSelectedOnly(e.target.checked)}
            />
            <span>
              {t("video.selectedOnlyLabel", { count: selectedBlockIds.length })}
            </span>
          </label>
        )}

        {missingItems.length > 0 && (
          <div className="video-missing-banner video-missing-inline" role="status">
            <span>⚠️ {t("video.missingBanner", { items: missingItems.join(" • ") })}</span>
          </div>
        )}

        <div className="step-row">
          {running ? (
            <button
              className="danger"
              disabled={stopping}
              onClick={onStopRender}
            >
              <Square size={13} />{" "}
              {stopping ? t("toolbar.stopping") : t("toolbar.stop")}
            </button>
          ) : exportCoverProgress ? (
            <button
              type="button"
              className="danger"
              onClick={onCancelExportCovers}
            >
              <Square size={13} /> {t("batchVideo.cancelExport")}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onPreviewFrame(activeAspect)}
                disabled={effectivePhotosCount === 0 || previewLoading || exportingCover}
                title={t("video.previewHint")}
              >
                {previewLoading ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Eye size={14} />
                )}{" "}
                {t("video.previewBtn")}
              </button>
              <button
                type="button"
                onClick={onExportCovers}
                disabled={
                  !outDir.trim() ||
                  !hasAnyRatio ||
                  effectivePhotosCount === 0 ||
                  exportingCover
                }
                title={
                  isBatchMode
                    ? t("batchVideo.exportCoversHint")
                    : t("video.exportCoverHint")
                }
              >
                {exportingCover ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <ImageDown size={14} />
                )}{" "}
                {exportingCover
                  ? t("video.exportCoverRunning")
                  : isBatchMode
                    ? t("batchVideo.exportCoversBtnCount", {
                        count: selectedBatchCount,
                      })
                    : t("video.exportCoverBtn")}
              </button>
              <button
                className="primary"
                onClick={onRenderVideo}
                disabled={
                  !outDir ||
                  !hasAnyRatio ||
                  exportingCover ||
                  (!isBatchMode && (!effectiveAudio || !hasSubtitles || effectivePhotosCount === 0))
                }
              >
                <Film size={14} />{" "}
                {isBatchMode
                  ? t("batchVideo.run", { count: selectedBatchCount })
                  : t("ambient.renderBtn")}
              </button>
            </>
          )}
        </div>

        {exportCoverProgress && (
          <div className="pct-progress-wrap">
            <div className="pct-progress-bar">
              <div
                className="pct-progress-fill"
                style={{
                  width: `${Math.round((exportCoverProgress.current / exportCoverProgress.total) * 100)}%`,
                }}
              />
            </div>
            <span className="pct-progress-text">
              {t("batchVideo.exportCoversProgress", {
                current: exportCoverProgress.current,
                total: exportCoverProgress.total,
                name: exportCoverProgress.name,
              })}
            </span>
          </div>
        )}

        {running && progress && (
          <div className="pct-progress-wrap">
            <div className="pct-progress-bar">
              <div
                className="pct-progress-fill"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
            <span className="pct-progress-text">
              {progress.pct}% · {progress.label}
            </span>
          </div>
        )}
        <div className="video-output-footer">
          <button
            type="button"
            className="video-collapse-trigger"
            aria-expanded={showTech}
            onClick={() => setShowTech((v) => !v)}
            disabled={running}
          >
            {showTech ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>{t("video.renderSettings")}</span>
          </button>
          {showTech && (
            <div className="video-collapse-body">
              <label className="step-inline">
                <span>{t("video.encoderLabel")}</span>
                <select
                  value={encoder}
                  onChange={(e) =>
                    setVideoField({
                      videoEncoder: e.target.value as "auto" | "nvenc" | "cpu",
                    })
                  }
                  disabled={running}
                >
                  <option value="auto">{t("ambient.encAuto")}</option>
                  <option value="nvenc">{t("ambient.encNvenc")}</option>
                  <option value="cpu">{t("ambient.encCpu")}</option>
                </select>
              </label>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  onClick={onCheckEnv}
                  disabled={running || checking}
                >
                  {checking ? <Loader2 size={14} className="spin" /> : null}
                  {checking ? t("align.checking") : t("ambient.check")}
                </button>
                {checkMsg && (
                  <span className={checkMsg.ok ? "form-ok" : "form-error"}>
                    {checkMsg.ok ? (
                      <CheckCircle2 size={13} />
                    ) : (
                      <XCircle size={13} />
                    )}{" "}
                    {checkMsg.text}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
