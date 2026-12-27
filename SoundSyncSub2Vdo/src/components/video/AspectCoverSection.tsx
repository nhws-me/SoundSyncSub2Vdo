import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ImagePlus, X } from "lucide-react";
import { useT } from "../../state/useT";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import {
  INTRO_SPEAKER_SIZE_MAX,
  INTRO_SPEAKER_SIZE_MIN,
  INTRO_SPEAKER_SIZE_STEP,
  INTRO_TITLE_SIZE_MAX,
  INTRO_TITLE_SIZE_MIN,
  INTRO_TITLE_SIZE_STEP,
  defaultIntroSpeakerFontSizeFor,
  defaultIntroTitleFontSizeFor,
  stepIntroSpeakerFontSize,
  stepIntroTitleFontSize,
  type IntroCoverConfig,
  type IntroCoverMode,
  type IntroTitlePosition,
} from "../../lib/ambient/coverIntro";
import { PHOTO_EXT } from "./constants";

type AspectCoverSectionProps = {
  aspect: AspectRatioKey;
  introCard: boolean;
  onChangeIntroCard: (next: boolean) => void;
  introCue: 1 | 2 | 3;
  onChangeIntroCue: (next: 1 | 2 | 3) => void;
  coverPhoto: string;
  onChangeCoverPhoto: (next: string) => void;
  introCover: IntroCoverConfig;
  onChangeIntroCover: (next: IntroCoverConfig) => void;
  titleOverride: string;
  onChangeTitleOverride: (next: string) => void;
  mainRenderedTitle: string;
  disabled: boolean;
};

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function AspectCoverSection({
  aspect,
  introCard,
  onChangeIntroCard,
  introCue,
  onChangeIntroCue,
  coverPhoto,
  onChangeCoverPhoto,
  introCover,
  onChangeIntroCover,
  titleOverride,
  onChangeTitleOverride,
  mainRenderedTitle,
  disabled,
}: AspectCoverSectionProps) {
  const t = useT();
  const controlsDisabled = disabled || !introCard;
  const textSizeDisabled =
    controlsDisabled || (introCover.coverMode !== "card" && introCover.hideTitle);
  const autoTitlePx = defaultIntroTitleFontSizeFor(aspect, introCover.coverMode);
  const effectiveTitlePx = introCover.titleFontSize ?? autoTitlePx;
  const isCustomTitlePx = introCover.titleFontSize !== null;
  const autoSpeakerPx = defaultIntroSpeakerFontSizeFor(
    aspect,
    introCover.coverMode,
    introCover.titleFontSize,
  );
  const effectiveSpeakerPx = introCover.speakerFontSize ?? autoSpeakerPx;
  const isCustomSpeakerPx = introCover.speakerFontSize !== null;

  const pickCoverPhoto = async () => {
    const picked = await openDialog({
      multiple: false,
      filters: [{ name: "Images", extensions: PHOTO_EXT }],
    });
    if (typeof picked === "string" && picked.trim()) {
      onChangeCoverPhoto(picked.trim());
    }
  };

  return (
    <div className="ambient-section">
      <div className="video-cover-global-box">
        <div className="ambient-checks-row" style={{ justifyContent: "space-between" }}>
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={introCard}
              disabled={disabled}
              onChange={(e) => onChangeIntroCard(e.target.checked)}
            />
            <strong>{t("video.introCardLabel")}</strong>
          </label>
          {introCard && (
            <label className="ambient-check-item">
              <span className="muted">{t("video.transitionAt")}</span>
              <select
                value={introCue}
                disabled={disabled}
                onChange={(e) =>
                  onChangeIntroCue(Number(e.target.value) as 1 | 2 | 3)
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

      <div className="ambient-group-head">
        <span className="ambient-section-title">
          {t("video.sectionCover", { ratio: aspect })}
        </span>
      </div>

      {!introCard && (
        <div className="muted video-hint-xs">{t("video.coverDisabledHint")}</div>
      )}

      <div className="ambient-cover-photo-row">
        <span className="muted video-hint-sm">
          {t("video.coverPhotoLabel", { ratio: aspect })}
        </span>
        <button
          type="button"
          className="video-btn-compact video-cover-pick-btn"
          disabled={controlsDisabled}
          onClick={() => void pickCoverPhoto()}
        >
          <ImagePlus size={13} />{" "}
          {coverPhoto ? t("video.coverPhotoChange") : t("video.coverPhotoPick")}
        </button>
        {coverPhoto ? (
          <>
            <span className="ambient-cover-badge" title={coverPhoto}>
              <span className="ambient-cover-badge-name">
                {baseName(coverPhoto)}
              </span>
              <span className="ambient-cover-tag">
                {t("video.coverPhotoIntroOnly")}
              </span>
            </span>
            <button
              type="button"
              className="video-btn-compact"
              disabled={controlsDisabled}
              onClick={() => onChangeCoverPhoto("")}
              title={t("video.coverPhotoClear")}
            >
              <X size={12} /> {t("video.coverPhotoClear")}
            </button>
          </>
        ) : (
          <span className="muted video-hint-xs">
            {t("video.coverPhotoUsingFirst")}
          </span>
        )}
      </div>

      {introCard && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="step-inline">
            <span>{t("video.introCoverModeLabel")}</span>
            <select
              value={introCover.coverMode}
              disabled={controlsDisabled}
              onChange={(e) =>
                onChangeIntroCover({
                  ...introCover,
                  coverMode: e.target.value as IntroCoverMode,
                })
              }
            >
              <option value="auto">{t("video.introCoverAuto")}</option>
              <option value="card">{t("video.introCoverCard")}</option>
              <option value="full">{t("video.introCoverFull")}</option>
            </select>
          </label>

          {introCover.coverMode !== "card" && (
            <>
              <label className="step-inline">
                <span>{t("video.introTitlePosLabel")}</span>
                <select
                  value={introCover.titlePos}
                  disabled={controlsDisabled || introCover.hideTitle}
                  onChange={(e) =>
                    onChangeIntroCover({
                      ...introCover,
                      titlePos: e.target.value as IntroTitlePosition,
                    })
                  }
                >
                  <option value="top">{t("video.introTitlePosTop")}</option>
                  <option value="center">
                    {t("video.introTitlePosCenter")}
                  </option>
                  <option value="bottom">
                    {t("video.introTitlePosBottom")}
                  </option>
                </select>
              </label>

              <div className="ambient-checks-row">
                <label className="ambient-check-item">
                  <input
                    type="checkbox"
                    checked={introCover.scrim}
                    disabled={controlsDisabled || introCover.hideTitle}
                    onChange={(e) =>
                      onChangeIntroCover({
                        ...introCover,
                        scrim: e.target.checked,
                      })
                    }
                  />
                  <span>{t("video.introScrimLabel")}</span>
                </label>
                <label className="ambient-check-item">
                  <input
                    type="checkbox"
                    checked={introCover.hideTitle}
                    disabled={controlsDisabled}
                    onChange={(e) =>
                      onChangeIntroCover({
                        ...introCover,
                        hideTitle: e.target.checked,
                      })
                    }
                  />
                  <span>{t("video.introHideTitleLabel")}</span>
                </label>
              </div>
            </>
          )}

          <div className="ambient-typography-row">
            <div className="ambient-cover-size-item">
              <span className="muted video-hint-xs">
                {t("video.coverTitleSizeLabel")}
              </span>
              <div
                className={`ambient-size-stepper ${isCustomTitlePx ? "is-custom" : ""}`}
                role="group"
                aria-label={t("video.coverTitleSizeLabel")}
              >
                <button
                  type="button"
                  className="ambient-size-btn"
                  disabled={textSizeDisabled || effectiveTitlePx <= INTRO_TITLE_SIZE_MIN}
                  title={t("video.fontSizeDecrease")}
                  aria-label={t("video.fontSizeDecrease")}
                  onClick={() =>
                    onChangeIntroCover({
                      ...introCover,
                      titleFontSize: stepIntroTitleFontSize(
                        introCover,
                        aspect,
                        -INTRO_TITLE_SIZE_STEP,
                      ),
                    })
                  }
                >
                  −
                </button>
                <button
                  type="button"
                  className="ambient-size-value"
                  disabled={textSizeDisabled || !isCustomTitlePx}
                  title={
                    isCustomTitlePx
                      ? t("video.coverSizeResetHint", { px: autoTitlePx })
                      : t("video.coverSizeAutoHint", { px: autoTitlePx })
                  }
                  onClick={() => {
                    if (isCustomTitlePx) {
                      onChangeIntroCover({ ...introCover, titleFontSize: null });
                    }
                  }}
                >
                  {effectiveTitlePx} px
                </button>
                <button
                  type="button"
                  className="ambient-size-btn"
                  disabled={textSizeDisabled || effectiveTitlePx >= INTRO_TITLE_SIZE_MAX}
                  title={t("video.fontSizeIncrease")}
                  aria-label={t("video.fontSizeIncrease")}
                  onClick={() =>
                    onChangeIntroCover({
                      ...introCover,
                      titleFontSize: stepIntroTitleFontSize(
                        introCover,
                        aspect,
                        INTRO_TITLE_SIZE_STEP,
                      ),
                    })
                  }
                >
                  +
                </button>
              </div>
            </div>

            <div className="ambient-cover-size-item">
              <span className="muted video-hint-xs">
                {t("video.coverSpeakerSizeLabel")}
              </span>
              <div
                className={`ambient-size-stepper ${isCustomSpeakerPx ? "is-custom" : ""}`}
                role="group"
                aria-label={t("video.coverSpeakerSizeLabel")}
              >
                <button
                  type="button"
                  className="ambient-size-btn"
                  disabled={textSizeDisabled || effectiveSpeakerPx <= INTRO_SPEAKER_SIZE_MIN}
                  title={t("video.fontSizeDecrease")}
                  aria-label={t("video.fontSizeDecrease")}
                  onClick={() =>
                    onChangeIntroCover({
                      ...introCover,
                      speakerFontSize: stepIntroSpeakerFontSize(
                        introCover,
                        aspect,
                        -INTRO_SPEAKER_SIZE_STEP,
                      ),
                    })
                  }
                >
                  −
                </button>
                <button
                  type="button"
                  className="ambient-size-value"
                  disabled={textSizeDisabled || !isCustomSpeakerPx}
                  title={
                    isCustomSpeakerPx
                      ? t("video.coverSizeResetHint", { px: autoSpeakerPx })
                      : t("video.coverSizeAutoHint", { px: autoSpeakerPx })
                  }
                  onClick={() => {
                    if (isCustomSpeakerPx) {
                      onChangeIntroCover({ ...introCover, speakerFontSize: null });
                    }
                  }}
                >
                  {effectiveSpeakerPx} px
                </button>
                <button
                  type="button"
                  className="ambient-size-btn"
                  disabled={textSizeDisabled || effectiveSpeakerPx >= INTRO_SPEAKER_SIZE_MAX}
                  title={t("video.fontSizeIncrease")}
                  aria-label={t("video.fontSizeIncrease")}
                  onClick={() =>
                    onChangeIntroCover({
                      ...introCover,
                      speakerFontSize: stepIntroSpeakerFontSize(
                        introCover,
                        aspect,
                        INTRO_SPEAKER_SIZE_STEP,
                      ),
                    })
                  }
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div className="ambient-group-head">
          <span className="muted video-hint-xs">
            {t("video.aspectTitleOverrideLabel", { ratio: aspect })}
          </span>
          {titleOverride.trim() && (
            <button
              type="button"
              className="video-btn-compact"
              disabled={disabled}
              onClick={() => onChangeTitleOverride("")}
            >
              {t("video.aspectTitleOverrideClear")}
            </button>
          )}
        </div>
        <textarea
          className="video-title-textarea"
          rows={2}
          value={titleOverride}
          onChange={(e) => onChangeTitleOverride(e.target.value)}
          placeholder={
            mainRenderedTitle || t("video.aspectTitleOverridePh")
          }
          disabled={disabled}
        />
      </div>
    </div>
  );
}
