import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ImagePlus, X } from "lucide-react";
import { useT } from "../../state/useT";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import type {
  IntroCoverConfig,
  IntroCoverMode,
  IntroTitlePosition,
} from "../../lib/ambient/coverIntro";
import { PHOTO_EXT } from "./constants";

type AspectCoverSectionProps = {
  aspect: AspectRatioKey;
  introCard: boolean;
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
          className="video-btn-compact"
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
