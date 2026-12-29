import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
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
  /** Disable back navigation while running. */
  running: boolean;
  /** Callback to switch back to VideoTab. */
  onBackToVideoTab?: () => void;
  /** Whether the collapsible card body is expanded. */
  open?: boolean;
  /** Toggle card collapse state. */
  onToggle?: () => void;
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
  duangkaew: "Duangkaew 2569 (Bold)",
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
  onBackToVideoTab,
  open = true,
  onToggle,
}: AutopilotPreFlightStripProps) {
  const t = useT();
  const [thumbFailed, setThumbFailed] = useState(false);

  const videoPhotoPath = useAppStore((s) => s.videoPhotoPath);
  const videoPhotoPaths = useAppStore((s) => s.videoPhotoPaths);
  const videoCoverPhoto16x9 = useAppStore((s) => s.videoCoverPhoto16x9);
  const videoCoverPhoto1x1 = useAppStore((s) => s.videoCoverPhoto1x1);
  const videoCoverPhoto9x16 = useAppStore((s) => s.videoCoverPhoto9x16);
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

  const primaryCover =
    primaryRatio === "1:1"
      ? videoCoverPhoto1x1
      : primaryRatio === "9:16"
        ? videoCoverPhoto9x16
        : videoCoverPhoto16x9;
  const coverPath =
    primaryCover.trim() || videoPhotoPaths[0] || videoPhotoPath || "";

  useEffect(() => {
    setThumbFailed(false);
  }, [coverPath]);

  let thumbSrc = "";
  if (coverPath && !thumbFailed) {
    try {
      thumbSrc = convertFileSrc(coverPath);
    } catch {
      thumbSrc = "";
    }
  }

  const fontLabel = FONT_LABEL[videoFont] ?? videoFont;
  const subtitleLabel = formatSubtitleSummary(primarySubtitle, fontLabel, t);

  const encoderLabel =
    videoEncoder === "nvenc"
      ? "NVENC"
      : videoEncoder === "cpu"
        ? "CPU"
        : "Auto";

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

  const photoValueText = missingPhotos
    ? t("autopilot.preflightPhotosMissing")
    : `${t("autopilot.preflightPhotosCount", { count: photosCount })} · ${encoderLabel} · ${
        videoBatchSaveCovers
          ? t("autopilot.preflightCoverShortOn")
          : t("autopilot.preflightCoverShortOff")
      }`;

  return (
    <section
      className={`ap-preflight${hasCriticalWarning ? " is-warn" : ""}`}
      aria-label={t("autopilot.preflightTitle")}
    >
      <div className="ap-preflight-head">
        <button
          type="button"
          className="ap-card-collapse-btn ap-preflight-title"
          aria-expanded={open}
          title={t("autopilot.collapseCardHint")}
          onClick={onToggle}
        >
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          {hasCriticalWarning ? (
            <AlertTriangle size={15} className="ap-preflight-warn-icon" />
          ) : (
            <CheckCircle2 size={15} className="ap-preflight-ok-icon" />
          )}
          <span>{t("autopilot.preflightTitle")}</span>
        </button>
        {onBackToVideoTab && (
          <button
            type="button"
            className="ap-preflight-back"
            disabled={running}
            onClick={onBackToVideoTab}
          >
            <ArrowLeft size={13} /> {t("autopilot.preflightEditVideoBtn")}
          </button>
        )}
      </div>

      {open && (
        <>
          <div className="ap-preflight-body">
            <div
              className="ap-preflight-thumb"
              title={coverPath || t("autopilot.preflightPhotosMissing")}
            >
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt={t("autopilot.preflightThumbAlt")}
                  onError={() => setThumbFailed(true)}
                />
              ) : (
                <ImageIcon size={18} className="ap-preflight-thumb-fallback" />
              )}
            </div>

            <dl className="ap-preflight-rows">
              <div className="ap-preflight-row">
                <dt>{t("autopilot.preflightLabelPhotos")}</dt>
                <dd
                  className={missingPhotos ? "is-err" : undefined}
                  title={photoValueText}
                >
                  {photoValueText}
                </dd>
              </div>
              <div className="ap-preflight-row">
                <dt>{t("autopilot.preflightLabelRatios")}</dt>
                <dd className={missingRatios ? "is-err" : undefined}>
                  {missingRatios
                    ? t("autopilot.preflightRatiosMissing")
                    : enabledRatios.join(", ")}
                </dd>
              </div>
              <div className="ap-preflight-row">
                <dt>{t("autopilot.preflightLabelSubtitle")}</dt>
                <dd title={subtitleLabel}>{subtitleLabel}</dd>
              </div>
              <div
                className="ap-preflight-row"
                title={`${titleRuleLabel}: ${rawExample} → ${transformedExample}`}
              >
                <dt>{t("autopilot.preflightLabelExample")}</dt>
                <dd className="ap-preflight-example">
                  <span className="ap-preflight-raw">{rawExample}</span>
                  <span className="ap-preflight-arrow">→</span>
                  <strong className="ap-preflight-after">
                    {transformedExample}
                  </strong>
                </dd>
              </div>
            </dl>
          </div>

          {(missingPhotos || missingRatios || multiRatioWarning) && (
            <div className="ap-preflight-warnings">
              {missingPhotos && (
                <div className="ap-preflight-warning is-err">
                  <AlertTriangle size={13} /> {t("autopilot.needPhotosToast")}
                </div>
              )}
              {missingRatios && (
                <div className="ap-preflight-warning is-err">
                  <AlertTriangle size={13} /> {t("autopilot.needRatioToast")}
                </div>
              )}
              {multiRatioWarning && (
                <div className="ap-preflight-warning is-warn">
                  <AlertTriangle size={13} />
                  {t("autopilot.preflightMultiRatioWarn", {
                    count: enabledRatios.length,
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
