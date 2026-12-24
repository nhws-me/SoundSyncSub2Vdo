import {
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { useT } from "../../state/useT";
import { PlayerPane } from "../PlayerPane";

interface SoundSubMediaPanelProps {
  mediaPath: string | null;
  mediaFileName: string;
  hasBlocks: boolean;
  hasActiveBlock: boolean;
  followPlayhead: boolean;
  onToggleFollowPlayhead: () => void;
  previewing: boolean;
  paused: boolean;
  previewIdx: number;
  previewTotal: number;
  onStartPreviewChecked: () => void;
  onStartPreviewSelectedRow: () => void;
  onJumpPreviewStep: (delta: number) => void;
  onTogglePauseResume: () => void;
  onStopPreview: () => void;
}

export function SoundSubMediaPanel({
  mediaPath,
  mediaFileName,
  hasBlocks,
  hasActiveBlock,
  followPlayhead,
  onToggleFollowPlayhead,
  previewing,
  paused,
  previewIdx,
  previewTotal,
  onStartPreviewChecked,
  onStartPreviewSelectedRow,
  onJumpPreviewStep,
  onTogglePauseResume,
  onStopPreview,
}: SoundSubMediaPanelProps) {
  const t = useT();

  return (
    <section className="dock-panel">
      <div className="dock-panel-head">
        <div className="dock-panel-title-wrap">
          <Headphones size={14} className="dock-panel-icon" />
          <span className="dock-panel-title">{t("soundSub.mediaPanelTitle")}</span>
        </div>
        <div className="dock-panel-actions">
          {previewing && previewIdx >= 0 ? (
            <span className="dock-badge is-active">
              {t("soundSub.previewProgress", {
                current: previewIdx + 1,
                total: previewTotal,
              })}
            </span>
          ) : mediaFileName ? (
            <span
              className="dock-badge is-ready dock-badge-truncate"
              title={mediaFileName}
            >
              <span className="status-dot ready" />
              <span>{mediaFileName}</span>
            </span>
          ) : (
            <span className="dock-badge">{t("soundSub.noMediaBadge")}</span>
          )}
        </div>
      </div>

      <div className="dock-panel-body">
        <div className="sound-sub-sidebar-player">
          <PlayerPane
            followPlayhead={followPlayhead}
            onToggleFollowPlayhead={onToggleFollowPlayhead}
          />
        </div>
        <div className="dock-cta-grid-2">
          <button
            type="button"
            className="primary dock-cta-btn"
            onClick={onStartPreviewChecked}
            disabled={!mediaPath || !hasBlocks}
          >
            <Play size={13} /> <span>{t("soundSub.listenChecked")}</span>
          </button>
          <button
            type="button"
            className="dock-secondary-btn"
            onClick={onStartPreviewSelectedRow}
            disabled={!mediaPath || !hasActiveBlock}
          >
            <Play size={13} /> <span>{t("soundSub.listenHighlighted")}</span>
          </button>
        </div>
        {previewing && (
          <div className="sermon-transport-bar" aria-label={t("soundSub.transportLabel")}>
            <div className="sermon-transport-btns">
              <button
                type="button"
                onClick={() => onJumpPreviewStep(-1)}
                title={t("soundSub.prevCue")}
                aria-label={t("soundSub.prevCue")}
              >
                <SkipBack size={13} />
              </button>
              <button
                type="button"
                onClick={onTogglePauseResume}
                title={paused ? t("soundSub.resumeHint") : t("soundSub.pauseHint")}
              >
                {paused ? <Play size={13} /> : <Pause size={13} />}{" "}
                {paused ? t("soundSub.resume") : t("soundSub.pause")}
              </button>
              <button
                type="button"
                onClick={onStopPreview}
                title={t("soundSub.stopHint")}
              >
                <Square size={13} /> {t("soundSub.stop")}
              </button>
              <button
                type="button"
                onClick={() => onJumpPreviewStep(1)}
                title={t("soundSub.nextCue")}
                aria-label={t("soundSub.nextCue")}
              >
                <SkipForward size={13} />
              </button>
            </div>
            {previewIdx >= 0 && (
              <span className="sermon-transport-status">
                {t("soundSub.previewProgress", {
                  current: previewIdx + 1,
                  total: previewTotal,
                })}
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
