import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Download,
  Film,
  Info,
  Loader2,
  Palette,
  PanelRight,
  Rocket,
  Settings as SettingsIcon,
  Subtitles,
} from "lucide-react";
import { useAutopilotStore } from "../state/autopilotStore";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import {
  THEME_PRESETS,
  themesByGroup,
  UI_FONT_PRESETS,
  UI_SCALES,
  type ThemeMode,
  type ThemePreset,
  type UiFontId,
  type UiScale,
} from "../lib/theme";
import { AboutDialog } from "./AboutDialog";
import { OpProgress } from "./OpProgress";
import { UpdateModal } from "./UpdateModal";
import { startFfmpegSidecarDownload } from "../lib/audio/ffmpegSetup";

// The settings dialog carries the brand-icon set (~1.7 MB minified), which
// nothing else uses — split it out so the editor itself loads without it.
const SettingsDialog = lazy(() =>
  import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })),
);

const LIGHT_THEMES = themesByGroup("light");
const DARK_THEMES = themesByGroup("dark");

const SCALE_LABEL_KEYS = {
  compact: "appearance.scaleCompact",
  normal: "appearance.scaleNormal",
  large: "appearance.scaleLarge",
} as const;

export function Toolbar() {
  const store = useAppStore();
  const autopilotRunning = useAutopilotStore((s) => s.running);
  const openAutopilotTab = useAutopilotStore((s) => s.openTab);
  const t = useT();
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "general" | "advanced" | "accounts" | "transcription" | "translation" | "profiles" | "export"
  >("general");
  const [showAbout, setShowAbout] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [hoveredTheme, setHoveredTheme] = useState<ThemePreset | null>(null);
  const pickerGroupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOpenSettings = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: typeof settingsTab }>).detail?.tab;
      setSettingsTab(tab ?? "general");
      setShowSettings(true);
    };
    window.addEventListener("open-settings", onOpenSettings);
    return () => window.removeEventListener("open-settings", onOpenSettings);
  }, []);

  useEffect(() => {
    if (!appearanceOpen) {
      setHoveredTheme(null);
      return;
    }
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!pickerGroupRef.current?.contains(event.target as Node)) {
        setAppearanceOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAppearanceOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [appearanceOpen]);

  const themeLabel = (preset: ThemePreset) =>
    store.settings.uiLanguage === "th" ? preset.label : preset.labelEn;

  const activePreset =
    THEME_PRESETS.find((p) => p.id === store.settings.theme) ?? THEME_PRESETS[0];
  const displayedThemeName = hoveredTheme
    ? themeLabel(hoveredTheme)
    : themeLabel(activePreset);

  const renderSwatchRow = (label: string, presets: ThemePreset[]) => (
    <div className="appearance-swatch-row">
      <span className="appearance-row-label">{label}</span>
      <div className="appearance-swatch-grid">
        {presets.map((preset) => {
          const isSelected = store.settings.theme === preset.id;
          const name = themeLabel(preset);
          return (
            <button
              key={preset.id}
              type="button"
              className={
                isSelected
                  ? "appearance-swatch-btn is-selected"
                  : "appearance-swatch-btn"
              }
              title={name}
              aria-label={name}
              aria-pressed={isSelected}
              style={{ ["--swatch-bg" as string]: preset.swatches[0] }}
              onMouseEnter={() => setHoveredTheme(preset)}
              onMouseLeave={() => setHoveredTheme(null)}
              onFocus={() => setHoveredTheme(preset)}
              onBlur={() => setHoveredTheme(null)}
              onClick={() => store.setTheme(preset.id as ThemeMode)}
            >
              <span
                className="appearance-swatch-accent"
                style={{ backgroundColor: preset.swatches[1] }}
              />
              <span
                className="appearance-swatch-dot"
                style={{ backgroundColor: preset.swatches[2] }}
              />
              {isSelected && (
                <span className="appearance-swatch-check" aria-hidden="true">
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const updateState = store.updateState;
  const showUpdateBadge = Boolean(
    updateState.info &&
      (updateState.phase === "available" ||
        updateState.phase === "downloading" ||
        updateState.phase === "installing" ||
        updateState.phase === "error"),
  );
  const showFfmpegMissingBadge = Boolean(
    store.ffmpegStatus &&
      !store.ffmpegStatus.available &&
      store.ffmpegStatus.canAutoDownload &&
      !store.ffmpegSetupOpen,
  );

  return (
    <header className="toolbar toolbar-with-tabs">
      <nav className="folder-tabs" role="tablist" aria-label="Workspace">
        <button
          role="tab"
          aria-selected={store.workspaceTab === "blocks"}
          className={
            store.workspaceTab === "blocks" ? "folder-tab current" : "folder-tab"
          }
          onClick={() => store.setWorkspaceTab("blocks")}
        >
          <Subtitles size={14} /> {t("workspace.soundSub")}
        </button>
        <button
          role="tab"
          aria-selected={store.workspaceTab === "video"}
          className={
            store.workspaceTab === "video" ? "folder-tab current" : "folder-tab"
          }
          onClick={() => store.setWorkspaceTab("video")}
        >
          <Film size={14} /> {t("workspace.video")}
        </button>
        <button
          role="tab"
          aria-selected={store.workspaceTab === "autopilot"}
          className={
            store.workspaceTab === "autopilot"
              ? "folder-tab current"
              : "folder-tab"
          }
          onClick={() => openAutopilotTab()}
        >
          {autopilotRunning ? (
            <Loader2 size={14} className="spin" />
          ) : (
            <Rocket size={14} />
          )}{" "}
          {t("workspace.autopilot")}
        </button>
      </nav>
      <span className="spacer" />
      {showFfmpegMissingBadge && (
        <button
          type="button"
          className="toolbar-ffmpeg-badge"
          title={t("ffmpeg.missingBadgeHint")}
          onClick={() => void startFfmpegSidecarDownload()}
        >
          <Download size={13} />
          <span>{t("ffmpeg.missingBadge")}</span>
        </button>
      )}
      {showUpdateBadge && updateState.info && (
        <button
          type="button"
          className="toolbar-update-badge"
          title={t("update.badgeHint", { version: updateState.info.version })}
          onClick={() => store.setUpdateModalOpen(true)}
        >
          {updateState.phase === "downloading" ||
          updateState.phase === "installing" ? (
            <>
              <Loader2 size={13} className="spin" />
              <span>
                {t("update.badgeDownloading", {
                  pct:
                    updateState.percent != null
                      ? Math.round(updateState.percent)
                      : 0,
                })}
              </span>
            </>
          ) : (
            <>
              <ArrowDownToLine size={13} />
              <span>
                {t("update.badge", { version: updateState.info.version })}
              </span>
            </>
          )}
        </button>
      )}
      <button
        className={store.settings.showProcessPanel ? "icon-only active-toggle" : "icon-only"}
        title={t("toolbar.toggleProcessHint")}
        aria-label={t("toolbar.toggleProcessHint")}
        onClick={() => store.setShowProcessPanel(!store.settings.showProcessPanel)}
      >
        <PanelRight size={14} />
      </button>
      <div className="toolbar-picker-group" ref={pickerGroupRef}>
        <div className="toolbar-picker">
          <button
            type="button"
            className={appearanceOpen ? "icon-only active-toggle" : "icon-only"}
            title={t("toolbar.appearance")}
            aria-label={t("toolbar.appearance")}
            aria-haspopup="dialog"
            aria-expanded={appearanceOpen}
            onClick={() => setAppearanceOpen((v) => !v)}
          >
            <Palette size={14} />
          </button>
          {appearanceOpen && (
            <div
              className="appearance-popover"
              role="dialog"
              aria-label={t("toolbar.appearance")}
            >
              <div className="appearance-section">
                <div className="appearance-section-head">
                  <span className="appearance-section-label">
                    {t("appearance.theme")}
                  </span>
                  <span
                    className="appearance-theme-preview"
                    title={displayedThemeName}
                  >
                    {displayedThemeName}
                  </span>
                </div>
                {renderSwatchRow(t("appearance.lightThemes"), LIGHT_THEMES)}
                {renderSwatchRow(t("appearance.darkThemes"), DARK_THEMES)}
              </div>

              <div className="appearance-section">
                <label
                  className="appearance-section-label"
                  htmlFor="appearance-ui-font"
                >
                  {t("appearance.uiFont")}
                </label>
                <select
                  id="appearance-ui-font"
                  className="appearance-font-select"
                  value={store.settings.uiFont}
                  onChange={(e) => store.setUiFont(e.target.value as UiFontId)}
                >
                  {UI_FONT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {store.settings.uiLanguage === "th"
                        ? preset.label
                        : preset.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="appearance-section">
                <span className="appearance-section-label">
                  {t("appearance.uiScale")}
                </span>
                <div
                  className="appearance-scale-seg"
                  role="radiogroup"
                  aria-label={t("appearance.uiScale")}
                >
                  {UI_SCALES.map((scale: UiScale) => {
                    const active = store.settings.uiScale === scale;
                    return (
                      <button
                        key={scale}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={active ? "is-active" : ""}
                        onClick={() => store.setUiScale(scale)}
                      >
                        {t(SCALE_LABEL_KEYS[scale])}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <button
        className="icon-only"
        onClick={() => {
          setSettingsTab("general");
          setShowSettings(true);
        }}
        title={t("toolbar.settings")}
        aria-label={t("toolbar.settings")}
      >
        <SettingsIcon size={14} />
      </button>
      <button
        className="icon-only"
        onClick={() => setShowAbout(true)}
        title={t("toolbar.about")}
        aria-label={t("toolbar.about")}
      >
        <Info size={14} />
      </button>
      <OpProgress />
      {showSettings && (
        <Suspense fallback={null}>
          <SettingsDialog
            initialTab={settingsTab}
            onClose={() => setShowSettings(false)}
          />
        </Suspense>
      )}
      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
      {store.updateModalOpen && (
        <UpdateModal onClose={() => store.setUpdateModalOpen(false)} />
      )}
    </header>
  );
}
