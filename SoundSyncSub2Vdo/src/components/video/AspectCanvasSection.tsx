import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { ALL_THEME_IDS, THEME_SWATCHES } from "../../lib/ambient/types";
import {
  CARD_LAYOUTS_BY_ASPECT,
  FULL_BG_LAYOUTS,
  inspectLayoutSelection,
  selectAllCardSubtypes,
  selectAllLayoutsForAspect,
  toggleCardSubtype,
  toggleFullBgSubtype,
  toggleMainCategory,
  type AspectRatioKey,
  type CardLayoutId,
  type FullBgLayoutId,
} from "../../lib/ambient/layouts";
import {
  CARD_SUBTYPE_LABEL_KEYS,
  FULL_BG_LABEL_KEYS,
  THEME_LABELS_EN,
  THEME_LABELS_TH,
} from "./constants";
import { LayoutWireframe } from "./LayoutWireframe";

type AspectCanvasSectionProps = {
  aspect: AspectRatioKey;
  selectedLayouts: string[];
  onChangeLayouts: (next: string[]) => void;
  selectedThemes: string[];
  onChangeThemes: (next: string[]) => void;
  needsCycle: boolean;
  cycleSecs: number;
  onChangeCycleSecs: (next: number) => void;
  disabled: boolean;
};

export function AspectCanvasSection({
  aspect,
  selectedLayouts,
  onChangeLayouts,
  selectedThemes,
  onChangeThemes,
  needsCycle,
  cycleSecs,
  onChangeCycleSecs,
  disabled,
}: AspectCanvasSectionProps) {
  const uiLanguage = useAppStore((s) => s.settings.uiLanguage);
  const t = useT();
  const themeLabels = uiLanguage === "th" ? THEME_LABELS_TH : THEME_LABELS_EN;
  const [openPanel, setOpenPanel] = useState<"none" | "card" | "full-bg" | "colors">("none");
  const [lastCardSubtypes, setLastCardSubtypes] = useState<CardLayoutId[]>(() =>
    inspectLayoutSelection(selectedLayouts, aspect).cardSubtypes,
  );
  const [lastFullBgSubtypes, setLastFullBgSubtypes] = useState<FullBgLayoutId[]>(() =>
    inspectLayoutSelection(selectedLayouts, aspect).fullBgSubtypes,
  );

  const availableCardSubtypes = CARD_LAYOUTS_BY_ASPECT[aspect];
  const layoutInfo = inspectLayoutSelection(selectedLayouts, aspect);

  useEffect(() => {
    if (layoutInfo.cardSubtypes.length > 0) {
      setLastCardSubtypes(layoutInfo.cardSubtypes);
    }
  }, [layoutInfo.cardSubtypes.join(",")]);

  useEffect(() => {
    if (layoutInfo.fullBgSubtypes.length > 0) {
      setLastFullBgSubtypes(layoutInfo.fullBgSubtypes);
    }
  }, [layoutInfo.fullBgSubtypes.join(",")]);

  const fullBgSummary =
    layoutInfo.fullBgSubtypes.length === 2
      ? t("video.layoutFullBgBothShort")
      : layoutInfo.fullBgSubtypes[0] === "full-bg-blur"
        ? t("video.layoutFullBgBlur")
        : t("video.layoutFullBgClear");

  const isProceduralTheme =
    selectedThemes.includes("procedural") ||
    (selectedThemes.length === 1 && selectedThemes[0] === "auto");
  const allThemesSelected =
    !isProceduralTheme && ALL_THEME_IDS.every((id) => selectedThemes.includes(id));

  const togglePanel = (panel: "card" | "full-bg" | "colors") => {
    setOpenPanel((cur) => (cur === panel ? "none" : panel));
  };

  return (
    <div className="ambient-section">
      <div className="ambient-group-head">
        <span className="ambient-section-title">{t("video.sectionCanvas")}</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChangeLayouts(selectAllLayoutsForAspect(aspect))}
        >
          {t("clips.selectAll")}
        </button>
      </div>
      <div className="ambient-checks-row">
        <div className={`ambient-layout-chip ${layoutInfo.hasCard ? "is-active" : ""}`}>
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={layoutInfo.hasCard}
              disabled={disabled}
              onChange={() =>
                onChangeLayouts(
                  toggleMainCategory(selectedLayouts, "card", aspect, {
                    cardSubtypes: lastCardSubtypes,
                  }),
                )
              }
            />
            <LayoutWireframe id="card" />
            <span>{t("video.layoutGroupCard")}</span>
          </label>
          <button
            type="button"
            className={`ambient-layout-subbtn ${openPanel === "card" ? "primary" : ""}`}
            disabled={disabled}
            title={t("video.layoutCardSubtypes")}
            aria-expanded={openPanel === "card"}
            onClick={() => togglePanel("card")}
          >
            {layoutInfo.hasCard
              ? `${layoutInfo.cardSubtypes.length}/${availableCardSubtypes.length}`
              : ""}
            <ChevronDown size={12} />
          </button>
        </div>

        <div className={`ambient-layout-chip ${layoutInfo.hasFullBg ? "is-active" : ""}`}>
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={layoutInfo.hasFullBg}
              disabled={disabled}
              onChange={() =>
                onChangeLayouts(
                  toggleMainCategory(selectedLayouts, "full-bg", aspect, {
                    fullBgSubtypes: lastFullBgSubtypes,
                  }),
                )
              }
            />
            <LayoutWireframe
              id={
                layoutInfo.fullBgSubtypes.length === 1 &&
                layoutInfo.fullBgSubtypes[0] === "full-bg-blur"
                  ? "full-bg-blur"
                  : "full-bg"
              }
            />
            <span>{t("video.layoutGroupFullBg")}</span>
          </label>
          <button
            type="button"
            className={`ambient-layout-subbtn ${openPanel === "full-bg" ? "primary" : ""}`}
            disabled={disabled}
            title={t("video.layoutFullBgStyle")}
            aria-expanded={openPanel === "full-bg"}
            onClick={() => togglePanel("full-bg")}
          >
            {layoutInfo.hasFullBg ? fullBgSummary : ""}
            <ChevronDown size={12} />
          </button>
        </div>

        <div className={`ambient-layout-chip ${layoutInfo.hasBlend ? "is-active" : ""}`}>
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={layoutInfo.hasBlend}
              disabled={disabled}
              onChange={() =>
                onChangeLayouts(
                  toggleMainCategory(selectedLayouts, "blend", aspect),
                )
              }
            />
            <LayoutWireframe id="blend" />
            <span>{t("video.layoutGroupBlend")}</span>
          </label>
        </div>
      </div>

      {openPanel === "card" && (
        <div className="ambient-popover-panel">
          <div className="ambient-group-head">
            <span className="muted">{t("video.layoutCardSubtypes")}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChangeLayouts(selectAllCardSubtypes(selectedLayouts, aspect))
              }
            >
              {t("clips.selectAll")}
            </button>
          </div>
          <div className="ambient-checks-row">
            {availableCardSubtypes.map((id) => (
              <label key={id} className="ambient-check-item">
                <input
                  type="checkbox"
                  checked={layoutInfo.cardSubtypes.includes(id)}
                  disabled={disabled}
                  onChange={() =>
                    onChangeLayouts(toggleCardSubtype(selectedLayouts, id, aspect))
                  }
                />
                <LayoutWireframe id={id} />
                <span>{t(CARD_SUBTYPE_LABEL_KEYS[id])}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {openPanel === "full-bg" && (
        <div className="ambient-popover-panel">
          <div className="ambient-group-head">
            <span className="muted">{t("video.layoutFullBgStyle")}</span>
          </div>
          <div className="ambient-checks-row">
            {FULL_BG_LAYOUTS.map((id) => (
              <label key={id} className="ambient-check-item">
                <input
                  type="checkbox"
                  checked={layoutInfo.fullBgSubtypes.includes(id)}
                  disabled={disabled}
                  onChange={() =>
                    onChangeLayouts(toggleFullBgSubtype(selectedLayouts, id, aspect))
                  }
                />
                <LayoutWireframe id={id} />
                <span>{t(FULL_BG_LABEL_KEYS[id])}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="ambient-checks-row" style={{ alignItems: "center" }}>
        <button
          type="button"
          disabled={disabled}
          className={openPanel === "colors" ? "primary" : ""}
          aria-expanded={openPanel === "colors"}
          onClick={() => togglePanel("colors")}
        >
          {t("video.pickColors", {
            label: isProceduralTheme
              ? t("video.randomDistinct")
              : t("video.colorCount", { count: selectedThemes.length }),
          })}
        </button>
        {needsCycle && (
          <label className="ambient-check-item" style={{ marginLeft: "auto" }}>
            <span className="muted">{t("ambient.cycleSecs")}</span>
            <select
              value={cycleSecs}
              onChange={(e) => onChangeCycleSecs(Number(e.target.value))}
              disabled={disabled}
            >
              <option value={20}>{t("video.sec20")}</option>
              <option value={30}>{t("video.sec30")}</option>
              <option value={45}>{t("video.sec45")}</option>
              <option value={60}>{t("video.sec60")}</option>
              <option value={90}>{t("video.sec90")}</option>
            </select>
          </label>
        )}
      </div>

      {openPanel === "colors" && (
        <div className="ambient-popover-panel">
          <div className="ambient-group-head">
            <span className="muted">{t("ambient.pickThemes")}</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={disabled}
                className={isProceduralTheme ? "primary" : ""}
                onClick={() => onChangeThemes(["procedural"])}
              >
                {t("video.randomDistinctAll")}
              </button>
              <button
                type="button"
                disabled={disabled}
                className={allThemesSelected ? "primary" : ""}
                onClick={() => onChangeThemes([...ALL_THEME_IDS])}
              >
                {t("video.selectAll14")}
              </button>
            </div>
          </div>
          <div className="ambient-theme-grid">
            {ALL_THEME_IDS.map((id) => {
              const checked = !isProceduralTheme && selectedThemes.includes(id);
              return (
                <label key={id} className="ambient-check-item">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => {
                      const base = isProceduralTheme ? [] : selectedThemes;
                      const next = base.includes(id)
                        ? base.filter((x) => x !== id)
                        : [...base, id];
                      onChangeThemes(next.length > 0 ? next : ["procedural"]);
                    }}
                  />
                  <span
                    className="theme-swatch"
                    style={{ background: THEME_SWATCHES[id] }}
                  />
                  <span>{themeLabels[id]}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
