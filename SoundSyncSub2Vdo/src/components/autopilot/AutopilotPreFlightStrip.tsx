import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  ImageDown,
  Layers,
  Subtitles,
  Type,
} from "lucide-react";
import { formatEpisodeTitle, type TitleRuleMode } from "../../lib/ambient/title";
import type { SubtitleDisplayConfig } from "../../lib/ambient/subtitleMode";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import { fileStem } from "../../lib/ambient/types";
import type { AutopilotItem } from "../../lib/autopilot/types";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";

export interface AutopilotPreFlightStripProps {
  /** Queue items used to pick a live before→after title rule example. */
  items: readonly AutopilotItem[];
  /** Disable back navigation only when explicitly desired. */
  running: boolean;
  /** Whether the user has ticked the mandatory pre-flight confirmation box. */
  confirmed: boolean;
  onConfirmedChange: (checked: boolean) => void;
  /** Callback to close the modal and return to VideoTab. */
  onBackToVideoTab?: () => void;
}

const TITLE_MODE_KEY: Record<TitleRuleMode, string> = {
  full: "autopilot.preflightRuleFull",
  "strip-prefix": "autopilot.preflightRuleStripPrefix",
  parentheses: "autopilot.preflightRuleParens",
  "strip-parentheses": "autopilot.preflightRuleStripParens",
  "after-delimiter": "autopilot.preflightRuleAfterDelim",
};

const FONT_LABEL: Record<string, string> = {
  sarabun: "Sarabun",
  "ibm-plex": "IBM Plex Sans Thai",
};

function formatSubtitleSummary(
  cfg: SubtitleDisplayConfig,
  fontLabel: string,
  t: ReturnType<typeof useT>,
): string {
  if (cfg.mode === "subtitle") {
    const style =
      cfg.subtitleStyle === "wave"
        ? t("autopilot.preflightSubWave")
        : t("autopilot.preflightSubStatic");
    return `${t("autopilot.preflightSubModeSubtitle")} (${style}) · ${fontLabel}`;
  }
  const style =
    cfg.lyricsStyle === "line"
      ? t("autopilot.preflightSubLine")
      : cfg.lyricsStyle === "block"
        ? t("autopilot.preflightSubBlock")
        : t("autopilot.preflightSubWave");
  return `${t("autopilot.preflightSubModeLyrics")} (${style}) · ${fontLabel}`;
}

export function AutopilotPreFlightStrip({
  items,
  running,
  confirmed,
  onConfirmedChange,
  onBackToVideoTab,
}: AutopilotPreFlightStripProps) {
  const t = useT();

  const videoPhotoPath = useAppStore((s) => s.videoPhotoPath);
  const videoPhotoPaths = useAppStore((s) => s.videoPhotoPaths);
  const videoUse16x9 = useAppStore((s) => s.videoUse16x9);
  const videoUse1x1 = useAppStore((s) => s.videoUse1x1);
  const videoUse9x16 = useAppStore((s) => s.videoUse9x16);
  const videoTitleMode = useAppStore((s) => s.videoTitleMode);
  const videoTitleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const videoTitle = useAppStore((s) => s.videoTitle);
  const videoSubtitle16x9 = useAppStore((s) => s.videoSubtitle16x9);
  const videoSubtitle1x1 = useAppStore((s) => s.videoSubtitle1x1);
  const videoSubtitle9x16 = useAppStore((s) => s.videoSubtitle9x16);
  const videoFont = useAppStore((s) => s.videoFont);
  const videoEncoder = useAppStore((s) => s.videoEncoder);
  const videoBatchSaveCovers = useAppStore((s) => s.videoBatchSaveCovers);

  const photosCount =
    videoPhotoPaths.length > 0 ? videoPhotoPaths.length : videoPhotoPath ? 1 : 0;

  const enabledRatios: AspectRatioKey[] = [];
  if (videoUse16x9) enabledRatios.push("16:9");
  if (videoUse1x1) enabledRatios.push("1:1");
  if (videoUse9x16) enabledRatios.push("9:16");

  const primaryRatio: AspectRatioKey = enabledRatios[0] ?? "16:9";
  const primarySubtitle =
    primaryRatio === "1:1"
      ? videoSubtitle1x1
      : primaryRatio === "9:16"
        ? videoSubtitle9x16
        : videoSubtitle16x9;

  const fontLabel = FONT_LABEL[videoFont] ?? videoFont;
  const subtitleLabel = formatSubtitleSummary(primarySubtitle, fontLabel, t);

  const encoderLabel =
    videoEncoder === "nvenc"
      ? t("autopilot.preflightEncoderNvenc")
      : videoEncoder === "cpu"
        ? t("autopilot.preflightEncoderCpu")
        : t("autopilot.preflightEncoderAuto");

  const sampleSource =
    items.find((it) => it.included && it.status !== "done")?.relPath ??
    items[0]?.relPath ??
    "";
  const rawExample = sampleSource
    ? fileStem(sampleSource)
    : videoTitle.trim() || "EP.082 ชื่อตอนตัวอย่าง";
  const transformedExample =
    formatEpisodeTitle(rawExample, videoTitleMode, videoTitleDelimiter) ||
    rawExample;
  const titleRuleLabel = t(TITLE_MODE_KEY[videoTitleMode] as Parameters<typeof t>[0]);

  const missingPhotos = photosCount === 0;
  const missingRatios = enabledRatios.length === 0;
  const multiRatioWarning = enabledRatios.length > 1;
  const hasCriticalWarning = missingPhotos || missingRatios;

  return (
    <section
      className={`ap-preflight${hasCriticalWarning ? " is-warn" : ""}`}
      aria-label={t("autopilot.preflightTitle")}
    >
      <div className="ap-preflight-head">
        <span className="ap-preflight-title">
          {hasCriticalWarning ? (
            <AlertTriangle size={14} className="ap-preflight-warn-icon" />
          ) : (
            <CheckCircle2 size={14} className="ap-preflight-ok-icon" />
          )}
          {t("autopilot.preflightTitle")}
        </span>
        {onBackToVideoTab && (
          <button
            type="button"
            className="ap-preflight-back"
            disabled={running}
            onClick={onBackToVideoTab}
          >
            <ArrowLeft size={13} /> {t("autopilot.preflightBackBtn")}
          </button>
        )}
      </div>

      <div className="ap-preflight-chips">
        <span
          className={`ap-badge${missingPhotos ? " ap-badge-err" : " ap-badge-ok"}`}
        >
          <ImageIcon size={11} />
          {missingPhotos
            ? t("autopilot.preflightPhotosMissing")
            : t("autopilot.preflightPhotos", { count: photosCount })}
        </span>

        <span
          className={`ap-badge${
            missingRatios
              ? " ap-badge-err"
              : multiRatioWarning
                ? " ap-badge-warn"
                : " ap-badge-ok"
          }`}
        >
          <Layers size={11} />
          {missingRatios
            ? t("autopilot.preflightRatiosMissing")
            : t("autopilot.preflightRatios", {
                ratios: enabledRatios.join(" · "),
              })}
        </span>

        <span className="ap-badge">
          <Type size={11} />
          {t("autopilot.preflightTitleRule", { rule: titleRuleLabel })}
        </span>

        <span className="ap-badge">
          <Subtitles size={11} />
          {subtitleLabel}
        </span>

        <span className="ap-badge">
          <Cpu size={11} />
          {t("autopilot.preflightEncoder", { encoder: encoderLabel })}
        </span>

        <span
          className={`ap-badge${videoBatchSaveCovers ? " ap-badge-ok" : ""}`}
        >
          <ImageDown size={11} />
          {videoBatchSaveCovers
            ? t("autopilot.preflightCoverOn")
            : t("autopilot.preflightCoverOff")}
        </span>
      </div>

      <div className="ap-preflight-example" title={`${rawExample} → ${transformedExample}`}>
        <span className="muted">{t("autopilot.preflightExampleLabel")}</span>{" "}
        <span className="ap-preflight-raw">{rawExample}</span>
        <span className="ap-preflight-arrow">→</span>
        <strong className="ap-preflight-after">{transformedExample}</strong>
      </div>

      {(missingPhotos || missingRatios || multiRatioWarning) && (
        <div className="ap-preflight-warnings">
          {missingPhotos && (
            <div className="ap-preflight-warning is-err">
              <AlertTriangle size={12} /> {t("autopilot.needPhotosToast")}
            </div>
          )}
          {missingRatios && (
            <div className="ap-preflight-warning is-err">
              <AlertTriangle size={12} /> {t("autopilot.needRatioToast")}
            </div>
          )}
          {multiRatioWarning && (
            <div className="ap-preflight-warning is-warn">
              <AlertTriangle size={12} />
              {t("autopilot.preflightMultiRatioWarn", {
                count: enabledRatios.length,
              })}
            </div>
          )}
        </div>
      )}

      {!running && (
        <label className="ap-preflight-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={hasCriticalWarning}
            onChange={(e) => onConfirmedChange(e.target.checked)}
          />
          <span>{t("autopilot.preflightConfirmLabel")}</span>
        </label>
      )}
    </section>
  );
}
