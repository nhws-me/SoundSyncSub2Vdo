import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useT } from "../../state/useT";
import type { AmbientFontId, AmbientStyleConfig } from "../../lib/ambient/types";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import {
  defaultSubtitleConfigForAspect,
  type SubtitleDisplayConfig,
} from "../../lib/ambient/subtitleMode";
import {
  DEFAULT_INTRO_COVER_CONFIG,
  type IntroCoverConfig,
} from "../../lib/ambient/coverIntro";
import { AspectCanvasSection } from "./AspectCanvasSection";
import { AspectSubtitleSection } from "./AspectSubtitleSection";
import { AspectCoverSection } from "./AspectCoverSection";

export type DesignSubTab = "canvas" | "subtitles" | "cover";

export function AspectConfigCard({
  aspect,
  aspectEnabled,
  label,
  selectedLayouts,
  onChangeLayouts,
  selectedThemes,
  onChangeThemes,
  style,
  defaultStyle,
  onChangeStyle,
  subtitleConfig,
  onChangeSubtitleConfig,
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
  font,
  onChangeFont,
  needsCycle,
  cycleSecs,
  onChangeCycleSecs,
  onCopyStyleToOthers,
  disabled,
}: {
  aspect: AspectRatioKey;
  aspectEnabled: boolean;
  label: string;
  selectedLayouts: string[];
  onChangeLayouts: (next: string[]) => void;
  selectedThemes: string[];
  onChangeThemes: (next: string[]) => void;
  style: AmbientStyleConfig;
  defaultStyle: AmbientStyleConfig;
  onChangeStyle: (next: AmbientStyleConfig) => void;
  subtitleConfig: SubtitleDisplayConfig;
  onChangeSubtitleConfig: (next: SubtitleDisplayConfig) => void;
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
  font: AmbientFontId;
  onChangeFont: (next: AmbientFontId) => void;
  needsCycle: boolean;
  cycleSecs: number;
  onChangeCycleSecs: (next: number) => void;
  onCopyStyleToOthers?: () => void;
  disabled: boolean;
}) {
  const t = useT();
  const [subTab, setSubTab] = useState<DesignSubTab>("canvas");
  const [textPanelOpen, setTextPanelOpen] = useState(false);

  const subTabs: Array<{ id: DesignSubTab; label: string }> = [
    { id: "canvas", label: t("video.designTabCanvas") },
    { id: "subtitles", label: t("video.designTabSubtitles") },
    { id: "cover", label: t("video.designTabCover") },
  ];

  return (
    <div className="ambient-subcard">
      <div className="ambient-subcard-head">
        <strong>{label}</strong>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {onCopyStyleToOthers && (
            <button
              type="button"
              onClick={onCopyStyleToOthers}
              disabled={disabled}
              title={t("video.copyStyleHint")}
            >
              {t("video.copyStyleBtn")}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onChangeStyle(defaultStyle);
              onChangeSubtitleConfig(defaultSubtitleConfigForAspect(aspect));
              onChangeIntroCover({ ...DEFAULT_INTRO_COVER_CONFIG });
              onChangeCoverPhoto("");
              onChangeTitleOverride("");
            }}
            disabled={disabled}
            title={t("ambient.resetStyle")}
          >
            <RotateCcw size={12} /> {t("ambient.resetStyle")}
          </button>
        </div>
      </div>

      {!aspectEnabled && (
        <div className="video-aspect-off-note" role="status">
          {t("video.aspectUncheckedNote", { ratio: aspect })}
        </div>
      )}

      <div
        className="video-design-subtabs"
        role="tablist"
        aria-label={label}
      >
        {subTabs.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`design-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`design-panel-${tab.id}`}
              className={`video-design-subtab ${active ? "is-active" : ""}`}
              onClick={() => setSubTab(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id={`design-panel-${subTab}`}
        role="tabpanel"
        aria-labelledby={`design-tab-${subTab}`}
        className="video-design-tabpanel"
      >
        {subTab === "canvas" && (
          <AspectCanvasSection
            aspect={aspect}
            selectedLayouts={selectedLayouts}
            onChangeLayouts={onChangeLayouts}
            selectedThemes={selectedThemes}
            onChangeThemes={onChangeThemes}
            needsCycle={needsCycle}
            cycleSecs={cycleSecs}
            onChangeCycleSecs={onChangeCycleSecs}
            disabled={disabled}
          />
        )}

        {subTab === "subtitles" && (
          <AspectSubtitleSection
            aspect={aspect}
            style={style}
            onChangeStyle={onChangeStyle}
            subtitleConfig={subtitleConfig}
            onChangeSubtitleConfig={onChangeSubtitleConfig}
            font={font}
            onChangeFont={onChangeFont}
            textPanelOpen={textPanelOpen}
            onToggleTextPanel={() => setTextPanelOpen((v) => !v)}
            disabled={disabled}
          />
        )}

        {subTab === "cover" && (
          <AspectCoverSection
            aspect={aspect}
            introCard={introCard}
            onChangeIntroCard={onChangeIntroCard}
            introCue={introCue}
            onChangeIntroCue={onChangeIntroCue}
            coverPhoto={coverPhoto}
            onChangeCoverPhoto={onChangeCoverPhoto}
            introCover={introCover}
            onChangeIntroCover={onChangeIntroCover}
            titleOverride={titleOverride}
            onChangeTitleOverride={onChangeTitleOverride}
            mainRenderedTitle={mainRenderedTitle}
            disabled={disabled}
          />
        )}
      </div>
    </div>
  );
}
