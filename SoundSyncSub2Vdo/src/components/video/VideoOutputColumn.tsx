import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Film,
  FolderOpen,
  Loader2,
  RotateCcw,
  Square,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { playAlignNotificationSound } from "../../lib/align/notify";
import { fileStem } from "../../lib/ambient/types";
import {
  DEFAULT_INTRO_COVER_CONFIG,
  type IntroCoverMode,
  type IntroTitlePosition,
} from "../../lib/ambient/coverIntro";
import type { TitleRuleMode } from "../../lib/ambient/title";
import type { AspectRatioKey } from "../../lib/ambient/layouts";

type VideoOutputColumnProps = {
  effectiveAudio: string;
  effectivePhotosCount: number;
  hasSubtitles: boolean;
  isBatchMode: boolean;
  selectedBatchCount: number;
  renderedTitle: string;
  selectedOnly: boolean;
  onChangeSelectedOnly: (v: boolean) => void;
  previewLoading: boolean;
  checking: boolean;
  checkMsg: { ok: boolean; text: string } | null;
  onCheckEnv: () => void;
  onPreviewFrame: (ratio: AspectRatioKey) => void;
  onRenderVideo: () => void;
  onStopRender: () => void;
};

export function VideoOutputColumn({
  effectiveAudio,
  effectivePhotosCount,
  hasSubtitles,
  isBatchMode,
  selectedBatchCount,
  renderedTitle,
  selectedOnly,
  onChangeSelectedOnly,
  previewLoading,
  checking,
  checkMsg,
  onCheckEnv,
  onPreviewFrame,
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
  const introCard = useAppStore((s) => s.videoIntroCard);
  const introCue = useAppStore((s) => s.videoIntroCue);
  const introCoverMode = useAppStore((s) => s.videoIntroCoverMode);
  const introTitlePos = useAppStore((s) => s.videoIntroTitlePos);
  const introScrim = useAppStore((s) => s.videoIntroScrim);
  const introHideTitle = useAppStore((s) => s.videoIntroHideTitle);
  const encoder = useAppStore((s) => s.videoEncoder);
  const title = useAppStore((s) => s.videoTitle);
  const speaker = useAppStore((s) => s.videoSpeaker);
  const outDir = useAppStore((s) => s.videoOutDir);
  const outName = useAppStore((s) => s.videoOutName);
  const notifySound = useAppStore((s) => s.videoNotifySound);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const running = useAppStore((s) => s.videoRunning);
  const stopping = useAppStore((s) => s.videoStopping);
  const progress = useAppStore((s) => s.videoProgress);
  const setVideoField = useAppStore((s) => s.setVideoField);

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
      <div className="ambient-step">
        <div className="ambient-subcard-head">
          <label className="step-title">{t("video.step3")}</label>
          <button
            type="button"
            disabled={running}
            onClick={() =>
              setVideoField({
                videoTitle: effectiveAudio ? fileStem(effectiveAudio) : "",
                videoOutName: effectiveAudio ? fileStem(effectiveAudio) : "",
                videoTitleMode: "full",
                videoTitleDelimiter: "",
                videoSpeaker: "",
                videoIntroCard: true,
                videoIntroCue: 1,
                videoIntroCoverMode: DEFAULT_INTRO_COVER_CONFIG.coverMode,
                videoIntroTitlePos: DEFAULT_INTRO_COVER_CONFIG.titlePos,
                videoIntroScrim: DEFAULT_INTRO_COVER_CONFIG.scrim,
                videoIntroHideTitle: DEFAULT_INTRO_COVER_CONFIG.hideTitle,
              })
            }
          >
            <RotateCcw size={12} /> {t("ambient.resetStyle")}
          </button>
        </div>

        <label
          className="step-inline"
          style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
        >
          <span>{t("video.titleLabel")}</span>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              const nextTitle = e.target.value;
              setVideoField(
                editingOutName
                  ? { videoTitle: nextTitle }
                  : { videoTitle: nextTitle, videoOutName: nextTitle },
              );
            }}
            placeholder={t("ambient.titleField")}
            disabled={running}
          />
        </label>
        <label className="step-inline">
          <span>{t("video.titleModeLabel")}</span>
          <select
            value={titleMode}
            disabled={running}
            onChange={(e) =>
              setVideoField({
                videoTitleMode: e.target.value as TitleRuleMode,
              })
            }
          >
            <option value="full">{t("video.titleModeFull")}</option>
            <option value="strip-prefix">{t("video.titleModeStripPrefix")}</option>
            <option value="parentheses">{t("video.titleModeParens")}</option>
            <option value="strip-parentheses">{t("video.titleModeStripParens")}</option>
            <option value="after-delimiter">{t("video.titleModeAfterDelim")}</option>
          </select>
        </label>
        {titleMode === "after-delimiter" && (
          <label
            className="step-inline"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
          >
            <span>{t("video.delimLabel")}</span>
            <input
              type="text"
              value={titleDelimiter}
              onChange={(e) =>
                setVideoField({ videoTitleDelimiter: e.target.value })
              }
              placeholder={t("video.delimPh")}
              disabled={running}
            />
          </label>
        )}
        {renderedTitle && (titleMode !== "full" || renderedTitle !== title.trim()) && (
          <div className="muted video-hint-xs">
            {t("video.titlePreview")} <strong>{renderedTitle}</strong>
          </div>
        )}
        <label
          className="step-inline"
          style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
        >
          <span>{t("video.speakerLabel")}</span>
          <input
            type="text"
            value={speaker}
            onChange={(e) => setVideoField({ videoSpeaker: e.target.value })}
            placeholder={t("ambient.speakerField")}
            disabled={running}
          />
        </label>
        <div className="ambient-checks-row">
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={introCard}
              disabled={running}
              onChange={(e) =>
                setVideoField({ videoIntroCard: e.target.checked })
              }
            />
            <span>{t("video.introCardLabel")}</span>
          </label>
          {introCard && (
            <label className="ambient-check-item">
              <span className="muted">{t("video.transitionAt")}</span>
              <select
                value={introCue}
                disabled={running}
                onChange={(e) =>
                  setVideoField({
                    videoIntroCue: Number(e.target.value) as 1 | 2 | 3,
                  })
                }
              >
                <option value={1}>{t("video.cue1")}</option>
                <option value={2}>{t("video.cue2")}</option>
                <option value={3}>{t("video.cue3")}</option>
              </select>
            </label>
          )}
        </div>
        {introCard && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
            <label className="step-inline">
              <span>{t("video.introCoverModeLabel")}</span>
              <select
                value={introCoverMode}
                disabled={running}
                onChange={(e) =>
                  setVideoField({
                    videoIntroCoverMode: e.target.value as IntroCoverMode,
                  })
                }
              >
                <option value="auto">{t("video.introCoverAuto")}</option>
                <option value="card">{t("video.introCoverCard")}</option>
                <option value="full">{t("video.introCoverFull")}</option>
              </select>
            </label>
            {introCoverMode !== "card" && (
              <>
                <label className="step-inline">
                  <span>{t("video.introTitlePosLabel")}</span>
                  <select
                    value={introTitlePos}
                    disabled={running || introHideTitle}
                    onChange={(e) =>
                      setVideoField({
                        videoIntroTitlePos: e.target.value as IntroTitlePosition,
                      })
                    }
                  >
                    <option value="top">{t("video.introTitlePosTop")}</option>
                    <option value="center">{t("video.introTitlePosCenter")}</option>
                    <option value="bottom">{t("video.introTitlePosBottom")}</option>
                  </select>
                </label>
                <div className="ambient-checks-row">
                  <label className="ambient-check-item">
                    <input
                      type="checkbox"
                      checked={introScrim}
                      disabled={running || introHideTitle}
                      onChange={(e) =>
                        setVideoField({ videoIntroScrim: e.target.checked })
                      }
                    />
                    <span>{t("video.introScrimLabel")}</span>
                  </label>
                  <label className="ambient-check-item">
                    <input
                      type="checkbox"
                      checked={introHideTitle}
                      disabled={running}
                      onChange={(e) =>
                        setVideoField({ videoIntroHideTitle: e.target.checked })
                      }
                    />
                    <span>{t("video.introHideTitleLabel")}</span>
                  </label>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div
        className={`ambient-step video-output-step ${outDir.trim() ? "is-ready" : "is-missing"}`}
        aria-labelledby="video-output-folder-label"
      >
        <label id="video-output-folder-label" className="step-title">
          {t("video.step4")}
        </label>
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
          <div className="style-ctrl" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ flexShrink: 0 }}>{t("ambient.outNameLabel")}</span>
            <input
              type="text"
              value={outName}
              onChange={(e) => setVideoField({ videoOutName: e.target.value })}
              placeholder="filename"
              disabled={running}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              disabled={running}
              onClick={() => {
                setEditingOutName(false);
                setVideoField({ videoOutName: title });
              }}
              title={t("video.useTitleNameHint")}
            >
              {t("video.useTitleName")}
            </button>
          </div>
        ) : (
          <div className="muted video-outname-row">
            <span className="video-outname-text">
              {t("video.outFileLabel")} <strong>{(outName || title || "output").trim()}.mp4</strong>
            </span>
            <button
              type="button"
              disabled={running}
              onClick={() => setEditingOutName(true)}
              style={{ flexShrink: 0 }}
            >
              {t("video.editFileName")}
            </button>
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
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  onPreviewFrame(
                    use16x9 ? "16:9" : use9x16 ? "9:16" : "1:1",
                  )
                }
                disabled={effectivePhotosCount === 0 || previewLoading}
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
                className="primary"
                onClick={onRenderVideo}
                disabled={
                  !outDir ||
                  (!use16x9 && !use1x1 && !use9x16) ||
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
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowTech((v) => !v)}
          disabled={running}
        >
          {showTech ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {t("video.renderSettings")}
        </button>
        {showTech && (
          <div
            className="align-check-row"
            style={{
              marginTop: 8,
              display: "flex",
              flexDirection: "column",
              alignItems: "stretch",
              gap: 8,
            }}
          >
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
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
  );
}
