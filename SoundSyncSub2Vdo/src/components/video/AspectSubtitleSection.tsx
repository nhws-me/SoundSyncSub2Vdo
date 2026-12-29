import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { useT } from "../../state/useT";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import type { AmbientFontId, AmbientStyleConfig } from "../../lib/ambient/types";
import {
  FONT_SIZE_STEP,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  defaultFontSizeFor,
  resolveEffectiveFontSize,
  stepFontSize,
  type LyricsAlign,
  type LyricsStyle,
  type SubtitleDisplayConfig,
  type SubtitleStyle,
} from "../../lib/ambient/subtitleMode";

type AspectSubtitleSectionProps = {
  aspect: AspectRatioKey;
  style: AmbientStyleConfig;
  onChangeStyle: (next: AmbientStyleConfig) => void;
  subtitleConfig: SubtitleDisplayConfig;
  onChangeSubtitleConfig: (next: SubtitleDisplayConfig) => void;
  font: AmbientFontId;
  onChangeFont: (next: AmbientFontId) => void;
  textPanelOpen: boolean;
  onToggleTextPanel: () => void;
  disabled: boolean;
};

export function AspectSubtitleSection({
  aspect,
  style,
  onChangeStyle,
  subtitleConfig,
  onChangeSubtitleConfig,
  font,
  onChangeFont,
  textPanelOpen,
  onToggleTextPanel,
  disabled,
}: AspectSubtitleSectionProps) {
  const t = useT();
  const effectiveFontSize = resolveEffectiveFontSize(subtitleConfig, aspect);
  const recommendedFontSize = defaultFontSizeFor(aspect, subtitleConfig.mode);
  const isCustomFontSize = subtitleConfig.fontSize !== null;

  return (
    <div className="ambient-section">
      <span className="ambient-section-title">
        {t("video.sectionSubtitleTypography")}
      </span>

      {/* Row 1: Mode + Style + Alignment (unified across both Lyrics and Subtitle modes) */}
      <div className="ambient-subtitle-row">
        <div
          className="ambient-segmented"
          role="radiogroup"
          aria-label={t("video.subtitleDisplayLabel")}
        >
          <button
            type="button"
            role="radio"
            aria-checked={subtitleConfig.mode === "lyrics"}
            className={subtitleConfig.mode === "lyrics" ? "is-active" : ""}
            disabled={disabled}
            onClick={() =>
              onChangeSubtitleConfig({ ...subtitleConfig, mode: "lyrics" })
            }
          >
            {t("video.subtitleDisplayLyrics")}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={subtitleConfig.mode === "subtitle"}
            className={subtitleConfig.mode === "subtitle" ? "is-active" : ""}
            disabled={disabled}
            onClick={() =>
              onChangeSubtitleConfig({ ...subtitleConfig, mode: "subtitle" })
            }
          >
            {t("video.subtitleDisplayCinema")}
          </button>
        </div>

        {subtitleConfig.mode === "lyrics" ? (
          <div
            className="ambient-segmented is-compact"
            role="radiogroup"
            aria-label={t("video.lyricsStyleLabel")}
          >
            {(
              [
                ["wave", "video.lyricsStyleWave"],
                ["line", "video.lyricsStyleLine"],
                ["block", "video.lyricsStyleBlock"],
              ] as const
            ).map(([styleId, labelKey]) => (
              <button
                key={styleId}
                type="button"
                role="radio"
                aria-checked={subtitleConfig.lyricsStyle === styleId}
                className={subtitleConfig.lyricsStyle === styleId ? "is-active" : ""}
                disabled={disabled}
                onClick={() =>
                  onChangeSubtitleConfig({
                    ...subtitleConfig,
                    lyricsStyle: styleId as LyricsStyle,
                  })
                }
              >
                {t(labelKey)}
              </button>
            ))}
          </div>
        ) : (
          <div
            className="ambient-segmented is-compact"
            role="radiogroup"
            aria-label={t("video.subtitleStyleLabel")}
          >
            {(
              [
                ["static", "video.subtitleStyleStatic"],
                ["wave", "video.subtitleStyleWave"],
              ] as const
            ).map(([styleId, labelKey]) => (
              <button
                key={styleId}
                type="button"
                role="radio"
                aria-checked={subtitleConfig.subtitleStyle === styleId}
                className={subtitleConfig.subtitleStyle === styleId ? "is-active" : ""}
                disabled={disabled}
                onClick={() =>
                  onChangeSubtitleConfig({
                    ...subtitleConfig,
                    subtitleStyle: styleId as SubtitleStyle,
                  })
                }
              >
                {t(labelKey)}
              </button>
            ))}
          </div>
        )}

        <div
          className="ambient-segmented is-compact is-icon-only"
          role="radiogroup"
          aria-label={t("video.lyricsAlignLabel")}
        >
          {(
            [
              ["left", "video.alignLeft", AlignLeft],
              ["center", "video.alignCenter", AlignCenter],
              ["right", "video.alignRight", AlignRight],
            ] as const
          ).map(([alignId, labelKey, Icon]) => (
            <button
              key={alignId}
              type="button"
              role="radio"
              aria-checked={subtitleConfig.lyricsAlign === alignId}
              aria-label={t(labelKey)}
              title={t(labelKey)}
              className={subtitleConfig.lyricsAlign === alignId ? "is-active" : ""}
              disabled={disabled}
              onClick={() =>
                onChangeSubtitleConfig({
                  ...subtitleConfig,
                  lyricsAlign: alignId as LyricsAlign,
                })
              }
            >
              <Icon size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      {subtitleConfig.mode === "lyrics" && subtitleConfig.lyricsStyle === "block" && (
        <label className="ambient-check-item">
          <input
            type="checkbox"
            checked={subtitleConfig.lyricsBlockBackdrop}
            disabled={disabled}
            onChange={(e) =>
              onChangeSubtitleConfig({
                ...subtitleConfig,
                lyricsBlockBackdrop: e.target.checked,
              })
            }
          />
          <span>{t("video.lyricsBlockBackdrop")}</span>
        </label>
      )}

      {/* Row 2: Font Select + Font Size Stepper + Dual-Swatch Active/Inactive Color Trigger */}
      <div className="ambient-typography-row">
        <select
          className="ambient-font-select"
          aria-label={t("ambient.fontLabel")}
          title={t("ambient.fontLabel")}
          value={font}
          onChange={(e) => onChangeFont(e.target.value as AmbientFontId)}
          disabled={disabled}
        >
          <option value="sarabun">{t("video.fontSarabun")}</option>
          <option value="ibm-plex">{t("video.fontIbm")}</option>
          <option value="duangkaew">{t("video.fontDuangkaew")}</option>
        </select>

        <div
          className={`ambient-size-stepper ${isCustomFontSize ? "is-custom" : ""}`}
          role="group"
          aria-label={t("video.fontSizeLabel")}
        >
          <button
            type="button"
            className="ambient-size-btn"
            disabled={disabled || effectiveFontSize <= MIN_FONT_SIZE}
            title={t("video.fontSizeDecrease")}
            aria-label={t("video.fontSizeDecrease")}
            onClick={() =>
              onChangeSubtitleConfig({
                ...subtitleConfig,
                fontSize: stepFontSize(subtitleConfig, aspect, -FONT_SIZE_STEP),
              })
            }
          >
            −
          </button>
          <button
            type="button"
            className="ambient-size-value"
            disabled={disabled || !isCustomFontSize}
            title={
              isCustomFontSize
                ? t("video.fontSizeResetHint", { px: recommendedFontSize })
                : t("video.fontSizeAutoHint", { px: recommendedFontSize })
            }
            onClick={() => {
              if (isCustomFontSize) {
                onChangeSubtitleConfig({ ...subtitleConfig, fontSize: null });
              }
            }}
          >
            {effectiveFontSize} px
          </button>
          <button
            type="button"
            className="ambient-size-btn"
            disabled={disabled || effectiveFontSize >= MAX_FONT_SIZE}
            title={t("video.fontSizeIncrease")}
            aria-label={t("video.fontSizeIncrease")}
            onClick={() =>
              onChangeSubtitleConfig({
                ...subtitleConfig,
                fontSize: stepFontSize(subtitleConfig, aspect, FONT_SIZE_STEP),
              })
            }
          >
            +
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          className={`ambient-color-trigger ${textPanelOpen ? "primary" : ""}`}
          onClick={onToggleTextPanel}
        >
          <span className="ambient-color-dots" aria-hidden="true">
            <span
              className="ambient-color-dot"
              style={{
                backgroundColor: style.activeColor,
                opacity: Math.max(0.35, style.activeOpacity),
              }}
            />
            <span
              className="ambient-color-dot"
              style={{
                backgroundColor: style.inactiveColor,
                opacity: Math.max(0.35, style.inactiveOpacity),
              }}
            />
          </span>
          <span>{t("video.textColor")}</span>
        </button>
      </div>

      {textPanelOpen && (
        <div className="ambient-popover-panel">
          <div className="ambient-style-grid" style={{ borderTop: "none", paddingTop: 0 }}>
            <label className="style-ctrl">
              <span>{t("ambient.activeColor")}</span>
              <div className="style-row">
                <input
                  type="color"
                  value={style.activeColor}
                  disabled={disabled}
                  onChange={(e) =>
                    onChangeStyle({ ...style, activeColor: e.target.value })
                  }
                />
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.02}
                  value={style.activeOpacity}
                  disabled={disabled}
                  onChange={(e) =>
                    onChangeStyle({
                      ...style,
                      activeOpacity: Number(e.target.value),
                    })
                  }
                />
                <span className="muted">
                  {Math.round(style.activeOpacity * 100)}%
                </span>
              </div>
            </label>

            <label className="style-ctrl">
              <span>{t("ambient.inactiveColor")}</span>
              <div className="style-row">
                <input
                  type="color"
                  value={style.inactiveColor}
                  disabled={disabled}
                  onChange={(e) =>
                    onChangeStyle({ ...style, inactiveColor: e.target.value })
                  }
                />
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.02}
                  value={style.inactiveOpacity}
                  disabled={disabled}
                  onChange={(e) =>
                    onChangeStyle({
                      ...style,
                      inactiveOpacity: Number(e.target.value),
                    })
                  }
                />
                <span className="muted">
                  {Math.round(style.inactiveOpacity * 100)}%
                </span>
              </div>
            </label>

            <label className="style-ctrl">
              <span>{t("ambient.portraitOpacity")}</span>
              <div className="style-row">
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.02}
                  value={style.portraitOpacity}
                  disabled={disabled}
                  onChange={(e) =>
                    onChangeStyle({
                      ...style,
                      portraitOpacity: Number(e.target.value),
                    })
                  }
                />
                <span className="muted">
                  {Math.round(style.portraitOpacity * 100)}%
                </span>
              </div>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
