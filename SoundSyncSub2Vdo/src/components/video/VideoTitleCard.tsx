import { FileText, RotateCcw } from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { fileStem } from "../../lib/ambient/types";
import type { TitleRuleMode } from "../../lib/ambient/title";

type VideoTitleCardProps = {
  effectiveAudio: string;
  renderedTitle: string;
  running: boolean;
};

export function VideoTitleCard({
  effectiveAudio,
  renderedTitle,
  running,
}: VideoTitleCardProps) {
  const t = useT();

  const title = useAppStore((s) => s.videoTitle);
  const speaker = useAppStore((s) => s.videoSpeaker);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const hasCustomRule = titleMode !== "full";

  return (
    <div className="ambient-step">
      <div className="ambient-subcard-head">
        <label className="step-title">{t("video.step3")}</label>
        <div className="video-title-actions">
          <button
            type="button"
            disabled={running || !effectiveAudio}
            title={t("video.resetTitleFromFileHint")}
            onClick={() =>
              setVideoField({
                videoTitle: effectiveAudio ? fileStem(effectiveAudio) : "",
              })
            }
          >
            <FileText size={12} /> {t("video.resetTitleFromFile")}
          </button>
          <button
            type="button"
            disabled={running || (!hasCustomRule && !titleDelimiter)}
            title={t("video.resetTitleRuleHint")}
            onClick={() =>
              setVideoField({
                videoTitleMode: "full",
                videoTitleDelimiter: "",
              })
            }
          >
            <RotateCcw size={12} /> {t("video.resetTitleRule")}
          </button>
        </div>
      </div>

      <label
        className="step-inline"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
      >
        <span>{t("video.titleLabel")}</span>
        <textarea
          className="video-title-textarea"
          rows={2}
          value={title}
          onChange={(e) => {
            setVideoField({ videoTitle: e.target.value });
          }}
          placeholder={t("ambient.titleField")}
          disabled={running}
        />
        <span className="muted video-hint-xs">
          {t("video.titleMultilineHint")}
        </span>
      </label>

      <div className="video-title-preview-box" aria-live="polite">
        <div className="video-title-preview-label">
          <span>{t("video.titlePreviewOutput")}</span>
          {hasCustomRule && (
            <span className="video-active-pill">
              {t("video.titleFormatActiveBadge")}
            </span>
          )}
        </div>
        <strong className="video-title-preview-text">
          {renderedTitle || "—"}
        </strong>
      </div>

      <div className="video-title-format-inline">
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
            <option value="strip-prefix">
              {t("video.titleModeStripPrefix")}
            </option>
            <option value="parentheses">
              {t("video.titleModeParens")}
            </option>
            <option value="strip-parentheses">
              {t("video.titleModeStripParens")}
            </option>
            <option value="after-delimiter">
              {t("video.titleModeAfterDelim")}
            </option>
          </select>
        </label>
        {titleMode === "after-delimiter" && (
          <label
            className="step-inline"
            style={{
              flexDirection: "column",
              alignItems: "stretch",
              gap: 4,
            }}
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
      </div>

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
    </div>
  );
}
