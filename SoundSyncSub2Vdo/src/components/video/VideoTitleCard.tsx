import { RotateCcw } from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { fileStem } from "../../lib/ambient/types";
import {
  flattenSingleLineTitle,
  type TitleRuleMode,
} from "../../lib/ambient/title";

type VideoTitleCardProps = {
  effectiveAudio: string;
  renderedTitle: string;
  editingOutName: boolean;
  running: boolean;
};

export function VideoTitleCard({
  effectiveAudio,
  renderedTitle,
  editingOutName,
  running,
}: VideoTitleCardProps) {
  const t = useT();
  const introCard = useAppStore((s) => s.videoIntroCard);
  const introCue = useAppStore((s) => s.videoIntroCue);
  const title = useAppStore((s) => s.videoTitle);
  const speaker = useAppStore((s) => s.videoSpeaker);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const setVideoField = useAppStore((s) => s.setVideoField);

  return (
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
        <textarea
          className="video-title-textarea"
          rows={2}
          value={title}
          onChange={(e) => {
            const nextTitle = e.target.value;
            setVideoField(
              editingOutName
                ? { videoTitle: nextTitle }
                : {
                    videoTitle: nextTitle,
                    videoOutName: flattenSingleLineTitle(nextTitle),
                  },
            );
          }}
          placeholder={t("ambient.titleField")}
          disabled={running}
        />
        <span className="muted video-hint-xs">
          {t("video.titleMultilineHint")}
        </span>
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
          {t("video.titlePreview")}{" "}
          <strong className="video-title-preview-text">{renderedTitle}</strong>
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
    </div>
  );
}
