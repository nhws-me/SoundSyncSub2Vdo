import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Share2,
  Square,
  Upload,
  XCircle,
} from "lucide-react";
import {
  youtubeAuthStatus,
  youtubeCancelUpload,
  youtubeListPlaylists,
  youtubeUploadVideo,
  type YouTubePlaylist,
  type YouTubeUploadProgress,
} from "../lib/youtube/client";
import {
  buildTranscriptDescription,
  buildYouTubeTemplate,
  truncateYouTubeDescription,
  YOUTUBE_MAX_DESCRIPTION_CHARS,
} from "../lib/youtube/templates";
import {
  extractFileName,
  findUploadedEntry,
  loadUploadHistory,
  saveUploadHistory,
  upsertUploadHistory,
  type YouTubeUploadHistoryEntry,
} from "../lib/youtube/history";
import { buildScheduleIso } from "../lib/youtube/schedule";
import {
  loadYouTubeUploadPrefs,
  resolveYouTubeUploadPrefs,
  saveYouTubeUploadPrefs,
  type YouTubePrivacyStatus,
} from "../lib/youtube/prefs";
import { useYouTubeQueueStore } from "../state/youtubeQueue";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { blocksToSrt } from "../lib/srt/generate";
import { parseSrt } from "../lib/srt/parse";
import { readTextFile } from "../lib/audio/tauri";
import {
  buildClipRanges,
  buildMergedSubtitles,
  exportAudioClips,
} from "../lib/audio/clips";
import { parseAmbientProgressLine } from "../lib/align/progress";
import { humanizeAmbientLog } from "../lib/ambient/log";
import { playAlignNotificationSound } from "../lib/align/notify";
import {
  ALL_THEME_IDS,
  DEFAULT_LONG_STYLE,
  DEFAULT_SHORT_STYLE,
  THEME_SWATCHES,
  fileStem,
  type AmbientFontId,
  type AmbientStyleConfig,
} from "../lib/ambient/types";
import {
  buildVideoOutputName,
  formatEpisodeTitle,
  type TitleRuleMode,
} from "../lib/ambient/title";
import {
  CARD_LAYOUTS_BY_ASPECT,
  FULL_BG_LAYOUTS,
  inspectLayoutSelection,
  normalizeLayoutsForAspect,
  selectAllCardSubtypes,
  selectAllLayoutsForAspect,
  toggleCardSubtype,
  toggleFullBgSubtype,
  toggleMainCategory,
  type AspectRatioKey,
  type CardLayoutId,
  type FullBgLayoutId,
} from "../lib/ambient/layouts";
import {
  FONT_SIZE_STEP,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  defaultFontSizeFor,
  defaultSubtitleConfigForAspect,
  normalizeSubtitleConfig,
  resolveEffectiveFontSize,
  resolveEngineSubtitleArgs,
  stepFontSize,
  type LyricsAlign,
  type SubtitleDisplayConfig,
  type SubtitleDisplayMode,
  type SubtitleStyle,
} from "../lib/ambient/subtitleMode";
import { BatchVideoDialog } from "./BatchVideoDialog";
import { STORAGE_KEYS } from "../lib/storage/migrate";

const PHOTO_EXT = ["jpg", "jpeg", "png", "webp"];
const VIDEO_PRESETS_KEY = STORAGE_KEYS.VIDEO_STYLE_PRESETS;
let lastRenderedPhotoOrder: string[] = [];

type VideoStylePreset = {
  name: string;
  font: AmbientFontId;
  layouts16x9: string[];
  layouts1x1: string[];
  layouts9x16: string[];
  themes16x9: string[];
  themes1x1: string[];
  themes9x16: string[];
  style16x9: AmbientStyleConfig;
  style1x1: AmbientStyleConfig;
  style9x16: AmbientStyleConfig;
  subtitle16x9?: SubtitleDisplayConfig;
  subtitle1x1?: SubtitleDisplayConfig;
  subtitle9x16?: SubtitleDisplayConfig;
  subtitleModes?: SubtitleDisplayMode[];
};

function loadVideoPresets(): VideoStylePreset[] {
  try {
    const raw = localStorage.getItem(VIDEO_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p: VideoStylePreset) => ({
      ...p,
      layouts16x9: normalizeLayoutsForAspect(p?.layouts16x9, "16:9"),
      layouts1x1: normalizeLayoutsForAspect(p?.layouts1x1, "1:1"),
      layouts9x16: normalizeLayoutsForAspect(p?.layouts9x16, "9:16"),
      subtitle16x9: normalizeSubtitleConfig(p?.subtitle16x9, "16:9", p?.subtitleModes),
      subtitle1x1: normalizeSubtitleConfig(p?.subtitle1x1, "1:1", p?.subtitleModes),
      subtitle9x16: normalizeSubtitleConfig(p?.subtitle9x16, "9:16", p?.subtitleModes),
    }));
  } catch {
    return [];
  }
}

function saveVideoPresets(presets: VideoStylePreset[]) {
  try {
    localStorage.setItem(VIDEO_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors
  }
}

export function VideoTabPhotoActions() {
  const paths = useAppStore((s) => s.videoPhotoPaths);
  const singlePath = useAppStore((s) => s.videoPhotoPath);
  const running = useAppStore((s) => s.videoRunning);
  const setVideoField = useAppStore((s) => s.setVideoField);
  const t = useT();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const photos = paths.length > 0 ? paths : singlePath ? [singlePath] : [];

  const setPhotos = (next: string[]) => {
    const clean = Array.from(new Set(next.filter(Boolean)));
    setVideoField({
      videoPhotoPaths: clean,
      videoPhotoPath: clean[0] ?? "",
    });
    if (clean.length === 0) {
      setOpen(false);
      setFilter("");
    }
  };

  const pickPhotos = async () => {
    const picked = await openDialog({
      multiple: true,
      filters: [{ name: "Images", extensions: PHOTO_EXT }],
    });
    const selected = Array.isArray(picked)
      ? picked
      : typeof picked === "string"
        ? [picked]
        : [];
    if (selected.length > 0) {
      setPhotos(selected);
    }
  };

  return (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        onClick={() => void pickPhotos()}
        disabled={running}
        title={t("ambient.pickPhoto")}
      >
        <ImageIcon size={14} /> {t("ambient.pickPhoto")}
      </button>
      <span
        className={`ui-file-chip ${photos.length > 0 ? "is-clickable" : ""}`}
        title={photos.length > 0 ? t("video.photoClickHint") : ""}
        onClick={() => {
          if (photos.length > 0) setOpen((v) => !v);
        }}
        style={{ cursor: photos.length > 0 ? "pointer" : "default" }}
      >
        <span className="ui-file-chip-name">
          {photos.length > 1
            ? t("video.photoCount", { count: photos.length, name: photos[0].split(/[\\/]/).pop() ?? "" })
            : photos[0]?.split(/[\\/]/).pop() ?? t("ambient.noPhoto")}
        </span>
        {photos.length > 0 && !running && (
          <button
            type="button"
            className="ui-file-chip-clear"
            title={t("video.clearPhotosHint")}
            onClick={(e) => {
              e.stopPropagation();
              setPhotos([]);
            }}
          >
            ×
          </button>
        )}
      </span>
      {open && photos.length > 0 && (
        <div className="video-photo-popover">
          <div className="video-photo-popover-head">
            <span>{t("video.selectedPhotos", { count: photos.length })}</span>
            <button
              type="button"
              disabled={running}
              onClick={() => setPhotos([])}
            >
              {t("video.clearAll")}
            </button>
          </div>
          {photos.length > 6 && (
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("video.searchPhotoPh")}
              style={{ width: "100%", marginBottom: 6 }}
            />
          )}
          <div className="video-photo-chips">
            {photos
              .filter((p) => {
                const q = filter.trim().toLowerCase();
                return !q || p.toLowerCase().includes(q);
              })
              .map((p) => {
                const idx = photos.indexOf(p);
                return (
                  <span
                    key={p}
                    className={`video-photo-chip ${idx === 0 ? "is-first" : ""}`}
                    title={p}
                  >
                    <span>
                      {idx === 0 ? "📌 " : ""}
                      {p.split(/[\\/]/).pop()}
                    </span>
                    {idx !== 0 && (
                      <button
                        type="button"
                        disabled={running}
                        onClick={() =>
                          setPhotos([p, ...photos.filter((x) => x !== p)])
                        }
                      >
                        {t("video.setCover")}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setPhotos(photos.filter((x) => x !== p))}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

export function VideoTabActions() {
  const running = useAppStore((s) => s.videoRunning);
  const showBatchVideo = useAppStore((s) => s.videoBatchDialogOpen);
  const setVideoField = useAppStore((s) => s.setVideoField);
  const t = useT();

  return (
    <>
      <button
        type="button"
        onClick={() => setVideoField({ videoBatchDialogOpen: true })}
        disabled={running}
      >
        <FolderOpen size={14} /> {t("batchVideo.openBtn")}
      </button>
      {showBatchVideo && (
        <BatchVideoDialog
          onClose={() => setVideoField({ videoBatchDialogOpen: false })}
        />
      )}
    </>
  );
}

const THEME_LABELS_TH: Record<string, string> = {
  amber: "อำพันอบอุ่น",
  midnight: "รัตติกาลสงบ",
  jade: "หยกพนา",
  lotus: "กลีบบัว",
  saffron: "ทองสุวรรณ",
  "royal-indigo": "ม่วงดอกบัว",
  "deep-teal": "ครามมหรรณพ",
  sandalwood: "ไม้จันทน์หอม",
  "dawn-rose": "อรุณรุ่ง",
  "deep-emerald": "มรกตเข้ม",
  "sapphire-dusk": "น้ำเงินไพลิน",
  "garnet-glow": "พลอยโกเมน",
  "misty-slate": "หมอกขุนเขา",
  "roasted-espresso": "กาแฟคั่วเข้ม",
};

const THEME_LABELS_EN: Record<string, string> = {
  amber: "Warm Amber",
  midnight: "Calm Midnight",
  jade: "Forest Jade",
  lotus: "Lotus Petal",
  saffron: "Golden Saffron",
  "royal-indigo": "Royal Indigo",
  "deep-teal": "Deep Teal",
  sandalwood: "Sandalwood",
  "dawn-rose": "Dawn Rose",
  "deep-emerald": "Deep Emerald",
  "sapphire-dusk": "Sapphire Dusk",
  "garnet-glow": "Garnet Glow",
  "misty-slate": "Misty Slate",
  "roasted-espresso": "Roasted Espresso",
};

const CARD_SUBTYPE_LABEL_KEYS: Record<
  CardLayoutId,
  "video.layoutCardLeft" | "video.layoutCardRight" | "video.layoutCardTop" | "video.layoutMiniTop"
> = {
  "card-left": "video.layoutCardLeft",
  "card-right": "video.layoutCardRight",
  "card-top": "video.layoutCardTop",
  "mini-top": "video.layoutMiniTop",
};

const FULL_BG_LABEL_KEYS: Record<
  FullBgLayoutId,
  "video.layoutFullBgClear" | "video.layoutFullBgBlur"
> = {
  "full-bg": "video.layoutFullBgClear",
  "full-bg-blur": "video.layoutFullBgBlur",
};

function LayoutWireframe({ id }: { id: string }) {
  return (
    <svg
      width="20"
      height="14"
      viewBox="0 0 20 14"
      aria-hidden="true"
      style={{ flexShrink: 0, opacity: 0.85 }}
    >
      <rect
        x="0.5"
        y="0.5"
        width="19"
        height="13"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
      {(id === "card" || id === "card-left") && (
        <>
          <rect x="2" y="2" width="6.5" height="10" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="10.5" y1="5" x2="17.5" y2="5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="10.5" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "card-right" && (
        <>
          <rect x="11.5" y="2" width="6.5" height="10" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="2.5" y1="5" x2="9.5" y2="5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="2.5" y1="8.5" x2="8" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "card-top" && (
        <>
          <rect x="2.5" y="2" width="15" height="5" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="4" y1="9.5" x2="16" y2="9.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="6" y1="11.5" x2="14" y2="11.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "mini-top" && (
        <>
          <rect x="7" y="1.8" width="6" height="4" rx="0.8" fill="currentColor" opacity="0.55" />
          <line x1="3.5" y1="8.5" x2="16.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="5.5" y1="11" x2="14.5" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "full-bg" && (
        <>
          <rect x="1.5" y="1.5" width="17" height="11" rx="1" fill="currentColor" opacity="0.3" />
          <line x1="4" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="6" y1="11" x2="14" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "full-bg-blur" && (
        <>
          <rect x="1.5" y="1.5" width="17" height="11" rx="1" fill="currentColor" opacity="0.16" />
          <circle cx="6.5" cy="5.5" r="2.2" fill="currentColor" opacity="0.22" />
          <circle cx="13.5" cy="5" r="2.6" fill="currentColor" opacity="0.18" />
          <line x1="4" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="6" y1="11" x2="14" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {(id === "blend" ||
        (id !== "card" &&
          id !== "card-left" &&
          id !== "card-right" &&
          id !== "card-top" &&
          id !== "mini-top" &&
          id !== "full-bg" &&
          id !== "full-bg-blur")) && (
        <>
          <circle cx="10" cy="6" r="4" fill="currentColor" opacity="0.28" />
          <line x1="4" y1="6" x2="16" y2="6" stroke="currentColor" strokeWidth="1.3" />
          <line x1="6" y1="9" x2="14" y2="9" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
    </svg>
  );
}

function AspectConfigCard({
  aspect,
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
  font,
  onChangeFont,
  needsCycle,
  cycleSecs,
  onChangeCycleSecs,
  onCopyStyleToOthers,
  disabled,
}: {
  aspect: AspectRatioKey;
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
  font: AmbientFontId;
  onChangeFont: (next: AmbientFontId) => void;
  needsCycle: boolean;
  cycleSecs: number;
  onChangeCycleSecs: (next: number) => void;
  onCopyStyleToOthers?: () => void;
  disabled: boolean;
}) {
  const uiLanguage = useAppStore((s) => s.settings.uiLanguage);
  const t = useT();
  const themeLabels = uiLanguage === "th" ? THEME_LABELS_TH : THEME_LABELS_EN;
  const [openPanel, setOpenPanel] = useState<
    "none" | "card" | "full-bg" | "colors" | "text"
  >("none");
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

  const togglePanel = (panel: "card" | "full-bg" | "colors" | "text") => {
    setOpenPanel((cur) => (cur === panel ? "none" : panel));
  };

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
            }}
            disabled={disabled}
            title={t("ambient.resetStyle")}
          >
            <RotateCcw size={12} /> {t("ambient.resetStyle")}
          </button>
        </div>
      </div>

      {/* Section A: Canvas & Background */}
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
            onClick={() => togglePanel("colors")}
          >
            {t("video.pickColors", { label: isProceduralTheme ? t("video.randomDistinct") : t("video.colorCount", { count: selectedThemes.length }) })}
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

      {/* Section B: Subtitle & Typography (Merged 2-row compact inspector) */}
      {(() => {
        const effectiveFontSize = resolveEffectiveFontSize(subtitleConfig, aspect);
        const recommendedFontSize = defaultFontSizeFor(aspect, subtitleConfig.mode);
        const isCustomFontSize = subtitleConfig.fontSize !== null;
        return (
          <div className="ambient-section">
            <span className="ambient-section-title">
              {t("video.sectionSubtitleTypography")}
            </span>

            {/* Row 1: Subtitle Mode + Lyrics Alignment icons / Cinema Animation toggle */}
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
            </div>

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
                className={`ambient-color-trigger ${openPanel === "text" ? "primary" : ""}`}
                onClick={() => togglePanel("text")}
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

            {openPanel === "text" && (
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
      })()}
    </div>
  );
}

export function VideoTab() {
  const [showTech, setShowTech] = useState(false);
  const [editingOutName, setEditingOutName] = useState(false);
  const [activeAspectTab, setActiveAspectTab] = useState<"16:9" | "1:1" | "9:16">("16:9");
  const [presets, setPresets] = useState<VideoStylePreset[]>(() => loadVideoPresets());
  const [selectedPreset, setSelectedPreset] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState("");
  const [completedFiles, setCompletedFiles] = useState<string[]>([]);
  const [completedTranscripts, setCompletedTranscripts] = useState<
    Record<string, string[]>
  >({});
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState<"16:9" | "1:1" | "9:16">("16:9");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const mediaPath = useAppStore((s) => s.mediaPath);
  const blocks = useAppStore((s) => s.blocks);
  const alignTranscript = useAppStore((s) => s.alignTranscript);
  const selectedBlockIds = useAppStore((s) => s.selectedBlockIds);
  const lastVideoAudioPath = useAppStore((s) => s.videoAudioPath);
  const settings = useAppStore((s) => s.settings);
  const pythonPath = settings.alignment.pythonPath;
  const appendLog = useAppStore((s) => s.appendLog);

  const photoPath = useAppStore((s) => s.videoPhotoPath);
  const photoPaths = useAppStore((s) => s.videoPhotoPaths);
  const effectivePhotos =
    photoPaths.length > 0 ? photoPaths : photoPath ? [photoPath] : [];
  const setPhotos = (paths: string[]) => {
    const clean = Array.from(new Set(paths.filter(Boolean)));
    setVideoField({
      videoPhotoPaths: clean,
      videoPhotoPath: clean[0] ?? "",
    });
  };
  const use16x9 = useAppStore((s) => s.videoUse16x9);
  const use1x1 = useAppStore((s) => s.videoUse1x1);
  const use9x16 = useAppStore((s) => s.videoUse9x16);
  const layouts16x9 = useAppStore((s) => s.videoLayouts16x9);
  const layouts1x1 = useAppStore((s) => s.videoLayouts1x1);
  const layouts9x16 = useAppStore((s) => s.videoLayouts9x16);
  const themes16x9 = useAppStore((s) => s.videoThemes16x9);
  const themes1x1 = useAppStore((s) => s.videoThemes1x1);
  const themes9x16 = useAppStore((s) => s.videoThemes9x16);
  const style16x9 = useAppStore((s) => s.videoStyle16x9);
  const style1x1 = useAppStore((s) => s.videoStyle1x1);
  const style9x16 = useAppStore((s) => s.videoStyle9x16);
  const subtitle16x9 = useAppStore((s) => s.videoSubtitle16x9);
  const subtitle1x1 = useAppStore((s) => s.videoSubtitle1x1);
  const subtitle9x16 = useAppStore((s) => s.videoSubtitle9x16);
  const introCard = useAppStore((s) => s.videoIntroCard);
  const introCue = useAppStore((s) => s.videoIntroCue);
  const font = useAppStore((s) => s.videoFont);
  const cycleSecs = useAppStore((s) => s.videoCycleSecs);
  const encoder = useAppStore((s) => s.videoEncoder);
  const title = useAppStore((s) => s.videoTitle);
  const speaker = useAppStore((s) => s.videoSpeaker);
  const outDir = useAppStore((s) => s.videoOutDir);
  const outName = useAppStore((s) => s.videoOutName);
  const notifySound = useAppStore((s) => s.videoNotifySound);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const fps = useAppStore((s) => s.videoFps);
  const running = useAppStore((s) => s.videoRunning);
  const stopping = useAppStore((s) => s.videoStopping);
  const progress = useAppStore((s) => s.videoProgress);
  const batchItems = useAppStore((s) => s.videoBatchItems);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const selectedBatch = batchItems.filter((it) => it.selected && it.hasSrt);
  const isBatchMode = selectedBatch.length > 0;

  const t = useT();
  const initialYtPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
    privacyStatus: settings.youtube?.defaultPrivacy,
    tags: settings.youtube?.defaultTags,
  });
  const [ytUploadFile, setYtUploadFile] = useState<string | null>(null);
  const [ytTitle, setYtTitle] = useState("");
  const [ytDesc, setYtDesc] = useState("");
  const [ytTags, setYtTags] = useState(initialYtPrefs.tags);
  const [ytPrivacy, setYtPrivacy] = useState<YouTubePrivacyStatus>(
    initialYtPrefs.privacyStatus,
  );
  const [ytCategory, setYtCategory] = useState(initialYtPrefs.categoryId);
  const [ytAutoThumbnail, setYtAutoThumbnail] = useState(
    initialYtPrefs.autoThumbnail,
  );
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistId, setYtPlaylistId] = useState<string>(
    initialYtPrefs.playlistId,
  );
  const [ytUploading, setYtUploading] = useState(false);
  const [ytProgress, setYtProgress] = useState<YouTubeUploadProgress | null>(null);
  const [ytUploadedUrl, setYtUploadedUrl] = useState<string | null>(null);
  const [ytConnectedChannel, setYtConnectedChannel] = useState<string | null>(null);
  const [ytMinimized, setYtMinimized] = useState(false);
  const [ytHistory, setYtHistory] = useState<YouTubeUploadHistoryEntry[]>(() =>
    loadUploadHistory(),
  );
  const [ytPublishAt, setYtPublishAt] = useState("");
  const [batchScheduleStart, setBatchScheduleStart] = useState("");
  const [batchScheduleDays, setBatchScheduleDays] = useState(1);
  const enqueueYouTube = useYouTubeQueueStore((s) => s.enqueue);
  const ytQueueItems = useYouTubeQueueStore((s) => s.items);
  const setMinimizedSingle = useYouTubeQueueStore((s) => s.setMinimizedSingle);

  useEffect(() => {
    if (!ytUploadFile || !ytMinimized) {
      setMinimizedSingle(null);
      return;
    }
    setMinimizedSingle({
      filePath: ytUploadFile,
      title: ytTitle.trim() || fileStem(ytUploadFile),
      uploading: ytUploading,
      pct: ytProgress?.pct ?? 0,
      label: ytProgress?.label,
      uploadedUrl: ytUploadedUrl,
      onRestore: () => {
        useAppStore.getState().setWorkspaceTab("video");
        setYtMinimized(false);
      },
      onCancel: ytUploading ? () => void youtubeCancelUpload() : undefined,
      onClose: !ytUploading
        ? () => {
            setYtUploadFile(null);
            setYtMinimized(false);
          }
        : undefined,
    });
    return () => {
      setMinimizedSingle(null);
    };
  }, [
    ytUploadFile,
    ytMinimized,
    ytTitle,
    ytUploading,
    ytProgress,
    ytUploadedUrl,
    setMinimizedSingle,
  ]);

  const openYouTubeModal = (filePath: string) => {
    const stem = fileStem(filePath).replace(/_(16x9|1x1|9x16)$/i, "");
    const origStem = effectiveAudio ? fileStem(effectiveAudio) : "";
    const escapedOrig = origStem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stemWithoutOrig = origStem
      ? stem.replace(new RegExp(`\\s*\\(${escapedOrig}\\)$`), "").trim()
      : stem;
    const preferredTitle =
      renderedTitle && renderedTitle !== origStem
        ? renderedTitle
        : title && title !== origStem
          ? title
          : stemWithoutOrig || stem;
    const ytCfg = settings.youtube;
    const batchLines = completedTranscripts[filePath];
    const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
    const baseDesc = hasScopedLines
      ? buildTranscriptDescription(
          "",
          batchLines!,
          ytCfg?.defaultDescription?.trim() ?? "",
        )
      : ytCfg?.defaultDescription?.trim() ||
        buildTranscriptDescription(
          alignTranscript,
          blocks.map((b) => b.text),
          "",
        );
    const resolvedPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
      privacyStatus: ytCfg?.defaultPrivacy,
      tags: ytCfg?.defaultTags,
    });
    const tpl = buildYouTubeTemplate(
      filePath,
      preferredTitle,
      baseDesc,
      resolvedPrefs.tags,
    );
    setYtUploadFile(filePath);
    setYtMinimized(false);
    setYtTitle(preferredTitle);
    setYtDesc(tpl.description);
    setYtTags(tpl.tags);
    setYtPrivacy(resolvedPrefs.privacyStatus);
    setYtCategory(resolvedPrefs.categoryId);
    setYtPlaylistId(resolvedPrefs.playlistId);
    setYtAutoThumbnail(resolvedPrefs.autoThumbnail);
    setYtPublishAt("");
    setYtProgress(null);
    setYtUploadedUrl(null);
    setYtConnectedChannel(null);
    void youtubeAuthStatus()
      .then((st) => {
        setYtConnectedChannel(
          st.connected ? st.channelTitle || t("video.ytConnected") : "",
        );
        if (st.connected) {
          void youtubeListPlaylists(settings.alignment.pythonPath)
            .then((pls) => setYtPlaylists(pls))
            .catch(() => {});
        }
      })
      .catch(() => setYtConnectedChannel(""));
  };

  const enqueueSingleYouTubeUpload = () => {
    if (!ytUploadFile) return;
    saveYouTubeUploadPrefs({
      categoryId: ytCategory,
      privacyStatus: ytPrivacy,
      playlistId: ytPlaylistId,
      autoThumbnail: ytAutoThumbnail,
      tags: ytTags,
    });
    const tags = ytTags
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const publishIso = buildScheduleIso(ytPublishAt, 0, 0);
    enqueueYouTube([
      {
        filePath: ytUploadFile,
        title: ytTitle.trim() || fileStem(ytUploadFile),
        description: truncateYouTubeDescription(ytDesc),
        tags,
        privacyStatus: ytPrivacy,
        categoryId: ytCategory,
        autoThumbnail: ytAutoThumbnail,
        playlistId: ytPlaylistId || undefined,
        publishAt: publishIso,
      },
    ]);
    toast.info(t("video.ytQueuedToast", { title: ytTitle.trim() || fileStem(ytUploadFile) }));
    setYtUploadFile(null);
  };

  const enqueueAllCompletedYouTube = () => {
    if (completedFiles.length === 0) return;
    const ytCfg = settings.youtube;
    const resolvedPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
      privacyStatus: ytCfg?.defaultPrivacy,
      tags: ytCfg?.defaultTags,
    });
    const items = completedFiles.map((filePath, idx) => {
      const stem = fileStem(filePath).replace(/_(16x9|1x1|9x16)$/i, "");
      const batchLines = completedTranscripts[filePath];
      const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
      const baseDesc = hasScopedLines
        ? buildTranscriptDescription(
            "",
            batchLines!,
            ytCfg?.defaultDescription?.trim() ?? "",
          )
        : ytCfg?.defaultDescription?.trim() ?? "";
      const tpl = buildYouTubeTemplate(
        filePath,
        stem,
        baseDesc,
        resolvedPrefs.tags,
      );
      const tags = tpl.tags
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const publishIso = buildScheduleIso(batchScheduleStart, idx, batchScheduleDays);
      return {
        filePath,
        title: stem,
        description: tpl.description,
        tags,
        privacyStatus: resolvedPrefs.privacyStatus,
        categoryId: resolvedPrefs.categoryId,
        autoThumbnail: resolvedPrefs.autoThumbnail,
        playlistId: resolvedPrefs.playlistId || undefined,
        publishAt: publishIso,
      };
    });
    enqueueYouTube(items);
    toast.ok(t("video.ytQueuedManyToast", { count: items.length }));
  };

  const runYouTubeUpload = async () => {
    if (!ytUploadFile || ytUploading) return;
    saveYouTubeUploadPrefs({
      categoryId: ytCategory,
      privacyStatus: ytPrivacy,
      playlistId: ytPlaylistId,
      autoThumbnail: ytAutoThumbnail,
      tags: ytTags,
    });
    setYtUploading(true);
    setYtProgress({ pct: 0, label: t("ytFloat.connecting") });
    setYtUploadedUrl(null);
    const unlisten = await listen<YouTubeUploadProgress>(
      "youtube-upload-progress",
      (e) => setYtProgress(e.payload),
    );
    try {
      const tags = ytTags
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await youtubeUploadVideo(
        settings.alignment.pythonPath,
        ytUploadFile,
        ytTitle.trim() || fileStem(ytUploadFile),
        truncateYouTubeDescription(ytDesc),
        tags,
        ytPrivacy,
        {
          categoryId: ytCategory,
          defaultLanguage: "th",
          madeForKids: false,
          autoThumbnail: ytAutoThumbnail,
          playlistId: ytPlaylistId || undefined,
          publishAt: buildScheduleIso(ytPublishAt, 0, 0),
        },
      );
      setYtUploadedUrl(res.url);
      const nextHistory = upsertUploadHistory(ytHistory, {
        filePath: ytUploadFile,
        fileName: extractFileName(ytUploadFile),
        title: ytTitle.trim() || fileStem(ytUploadFile),
        videoId: res.videoId,
        url: res.url,
        uploadedAt: new Date().toISOString(),
      });
      setYtHistory(nextHistory);
      saveUploadHistory(nextHistory);
      if (res.thumbnailApplied) {
        appendLog(t("video.ytThumbOk"), "ok");
      } else if (res.thumbnailWarning) {
        appendLog(`[YouTube Thumbnail] ${res.thumbnailWarning}`, "info");
      }
      if (res.playlistAdded) {
        appendLog(t("video.ytPlaylistOk"), "ok");
      } else if (res.playlistWarning) {
        appendLog(`[YouTube Playlist] ${res.playlistWarning}`, "info");
      }
      appendLog(t("video.ytUploadOkLog", { url: res.url }), "ok");
      toast.ok(t("video.ytUploadOkToast", { id: res.videoId }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      appendLog(t("video.ytUploadFailLog", { msg }), "err");
      toast.err(msg);
    } finally {
      unlisten();
      setYtUploading(false);
    }
  };

  const openTikTokHelper = async (filePath: string) => {
    const stem = renderedTitle || fileStem(filePath);
    const defaultCaption = (settings.tiktok?.defaultCaption ?? "").trim();
    const rawHashtags = settings.tiktok?.defaultHashtags ?? "#ธรรมะ #เคสสตั๊ดดี้";
    const tagText = rawHashtags
      .split(/[\n,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s.startsWith("#") ? s : `#${s}`))
      .join(" ");
    const captionText = [stem, defaultCaption, tagText].filter(Boolean).join(" ");
    try {
      await navigator.clipboard.writeText(captionText);
      toast.ok(t("video.tiktokCopiedToast"));
    } catch {
      toast.info(t("video.tiktokOpenedToast"));
    }
    try {
      await revealItemInDir(filePath);
    } catch {
      // ignore reveal error
    }
    try {
      await openUrl("https://www.tiktok.com/tiktokstudio/upload");
    } catch {
      window.open("https://www.tiktok.com/tiktokstudio/upload", "_blank", "noopener");
    }
  };

  const effectiveAudio = mediaPath ?? "";
  const hasSubtitles = blocks.length > 0;
  const hasPhotos = effectivePhotos.length > 0;
  const renderedTitle = formatEpisodeTitle(title, titleMode, titleDelimiter);
  const missingItems: string[] = [];
  if (!isBatchMode) {
    if (!effectiveAudio) missingItems.push(t("video.missingAudio"));
    if (!hasSubtitles) missingItems.push(t("video.missingSrt"));
  }
  if (!hasPhotos) missingItems.push(t("video.missingPhotos"));
  if (!use16x9 && !use1x1 && !use9x16) missingItems.push(t("video.missingRatio"));
  if (!outDir.trim()) missingItems.push(t("video.missingOutDir"));

  // Auto-populate Episode Title and Output Name from the active audio filename.
  useEffect(() => {
    if (!effectiveAudio) return;
    const stem = fileStem(effectiveAudio);
    const previousStem = lastVideoAudioPath
      ? fileStem(lastVideoAudioPath)
      : "";
    const patch: Record<string, string> = {};
    if (
      (!title || (previousStem && title === previousStem)) &&
      title !== stem
    ) {
      patch.videoTitle = stem;
    }
    if (
      (!outName || (previousStem && outName === previousStem)) &&
      outName !== stem
    ) {
      patch.videoOutName = stem;
    }
    if (!outDir) {
      const dir = effectiveAudio.replace(/[\\/][^\\/]+$/, "");
      if (dir && dir !== effectiveAudio) patch.videoOutDir = dir;
    }
    if (lastVideoAudioPath !== effectiveAudio) {
      patch.videoAudioPath = effectiveAudio;
    }
    if (Object.keys(patch).length > 0) setVideoField(patch);
  }, [effectiveAudio, lastVideoAudioPath, title, outName, outDir, setVideoField]);

  // The app handles media and subtitle drops globally; this tab only handles photos.
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let webview: ReturnType<typeof getCurrentWebview>;
    try {
      webview = getCurrentWebview();
    } catch {
      return;
    }
    webview
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const droppedPhotos = event.payload.paths.filter((path) =>
          PHOTO_EXT.some((ext) => path.toLowerCase().endsWith(`.${ext}`)),
        );
        if (droppedPhotos.length > 0) {
          setPhotos(droppedPhotos);
        }
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else dispose = unlisten;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [setVideoField]);

  const pickOutDir = async () => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: outDir || undefined,
    });
    if (typeof picked === "string") setVideoField({ videoOutDir: picked });
  };

  const checkEnv = async () => {
    setChecking(true);
    setCheckMsg(null);
    try {
      const res = await invoke<{ ok: boolean; detail: string }>(
        "check_ambient_python",
        { pythonPath },
      );
      setCheckMsg({ ok: res.ok, text: res.detail });
    } catch (e) {
      setCheckMsg({
        ok: false,
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setChecking(false);
    }
  };

  const needsCycle =
    effectivePhotos.length > 1 ||
    (use16x9 && (layouts16x9.length > 1 || themes16x9.length > 1)) ||
    (use1x1 && (layouts1x1.length > 1 || themes1x1.length > 1)) ||
    (use9x16 && (layouts9x16.length > 1 || themes9x16.length > 1));

  const stopRender = async () => {
    setVideoField({ videoStopping: true, videoStopRequested: true });
    await invoke("cancel_ambient_video").catch(() => {});
  };

  const renderVideo = async () => {
    if (!outDir || (!use16x9 && !use1x1 && !use9x16) || running) return;
    if (!isBatchMode && (!effectiveAudio || !hasSubtitles || effectivePhotos.length === 0)) return;

    setVideoField({
      videoRunning: true,
      videoStopping: false,
      videoStopRequested: false,
      videoProgress: { pct: 0, label: t("video.startingRender") },
    });

    let activeBatchLabel = "";
    const unlisten = await listen<string>("ambient-progress", (e) => {
      appendLog(`[Ambient] ${humanizeAmbientLog(e.payload)}`, "info");
      const parsed = parseAmbientProgressLine(e.payload);
      if (parsed) {
        setVideoField({
          videoProgress: {
            pct: parsed.pct,
            label: activeBatchLabel
              ? `${activeBatchLabel} · ${parsed.label}`
              : parsed.label,
          },
        });
      }
    });

    try {
      const buildJobs = () => {
        const jobs = [];
        if (use16x9) {
          const subArgs = resolveEngineSubtitleArgs(subtitle16x9);
          jobs.push({
            mode: "long",
            layout: layouts16x9.join(","),
            theme: themes16x9.join(","),
            subtitleMode: subArgs.subtitleMode,
            textAlign: subArgs.textAlign,
            ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
            ...style16x9,
          });
        }
        if (use1x1) {
          const subArgs = resolveEngineSubtitleArgs(subtitle1x1);
          jobs.push({
            mode: "short",
            layout: layouts1x1.join(","),
            theme: themes1x1.join(","),
            subtitleMode: subArgs.subtitleMode,
            textAlign: subArgs.textAlign,
            ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
            ...style1x1,
          });
        }
        if (use9x16) {
          const subArgs = resolveEngineSubtitleArgs(subtitle9x16);
          jobs.push({
            mode: "vertical",
            layout: layouts9x16.join(","),
            theme: themes9x16.join(","),
            subtitleMode: subArgs.subtitleMode,
            textAlign: subArgs.textAlign,
            ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
            ...style9x16,
          });
        }
        return jobs;
      };

      if (isBatchMode) {
        let doneCount = 0;
        let errCount = 0;

        const batchCreated: string[] = [];
        const batchTranscripts: Record<string, string[]> = {};
        for (let i = 0; i < selectedBatch.length; i++) {
          if (useAppStore.getState().videoStopRequested) break;
          const jobs = buildJobs();
          const cur = selectedBatch[i];
          const stem = fileStem(cur.path);
          const chosenPhoto = effectivePhotos.join("|");
          const batchTitle = cur.customTitle?.trim()
            ? cur.customTitle.trim()
            : formatEpisodeTitle(stem, titleMode, titleDelimiter);
          const batchOutName = buildVideoOutputName(stem, batchTitle, stem);
          activeBatchLabel = `[${i + 1}/${selectedBatch.length}] ${cur.name}`;
          setVideoField({
            videoProgress: { pct: 0, label: activeBatchLabel },
          });

          try {
            const srtContent = await readTextFile(cur.srtPath);
            const res = await invoke<{ files: string[]; lastPhotoOrder?: string[] }>(
              "render_ambient_video",
              {
                pythonPath,
                mediaPath: cur.path,
                photoPath: chosenPhoto,
                srtContent,
                outDir,
                outName: batchOutName,
                jobs,
                fontFamily: font,
                title: batchTitle,
                speaker,
                fps,
                cycleSecs,
                encoder,
                introCard,
                introCue,
                prevPhotoOrder: lastRenderedPhotoOrder,
              },
            );
            if (res.lastPhotoOrder && res.lastPhotoOrder.length > 0) {
              lastRenderedPhotoOrder = res.lastPhotoOrder;
            }
            doneCount++;
            batchCreated.push(...res.files);
            const cueLines = parseSrt(srtContent).map((b) => b.text);
            for (const f of res.files) {
              batchTranscripts[f] = cueLines;
            }
            appendLog(t("video.batchItemOk", { name: cur.name }), "ok");
            if (useAppStore.getState().videoNotifySound && i < selectedBatch.length - 1) {
              playAlignNotificationSound(1);
            }
          } catch (e) {
            if (useAppStore.getState().videoStopRequested) break;
            errCount++;
            const msg = e instanceof Error ? e.message : String(e);
            appendLog(t("video.batchItemErr", { name: cur.name, msg }), "err");
          }
        }

        if (!useAppStore.getState().videoStopRequested) {
          setVideoField({
            videoProgress: { pct: 100, label: t("video.allDone") },
          });
          if (useAppStore.getState().videoNotifySound && doneCount > 0) {
            playAlignNotificationSound(2);
          }
          if (batchCreated.length > 0) {
            setCompletedFiles(batchCreated);
            setCompletedTranscripts(batchTranscripts);
          }
          toast.ok(t("batchVideo.finished", { done: doneCount, error: errCount }));
        } else {
          toast.ok(t("toolbar.stopping"));
        }
      } else {
        let targetAudio = effectiveAudio;
        let srtContent = blocksToSrt(blocks);
        let selectedLines: string[] | null = null;
        const origBase = outName.trim() || fileStem(effectiveAudio);
        let finalOutName = buildVideoOutputName(origBase, renderedTitle, title);

        const tempCleanupPaths: string[] = [];
        try {
          if (selectedOnly && selectedBlockIds.length > 0) {
            setVideoField({
              videoProgress: {
                pct: 5,
                label: t("video.cuttingClips", { count: selectedBlockIds.length }),
              },
            });
            const ranges = buildClipRanges(blocks, selectedBlockIds, 0.1, 0.2);
            const mergedRes = await exportAudioClips({
              mediaPath: effectiveAudio,
              outDir,
              baseName: `${finalOutName}_clips`,
              format: "wav",
              mode: "merge",
              ranges,
            });
            if (!mergedRes.files[0]) {
              throw new Error(t("video.noMergedClip"));
            }
            tempCleanupPaths.push(...mergedRes.files);
            targetAudio = mergedRes.files[0];
            const shiftedBlocks = buildMergedSubtitles(
              blocks,
              selectedBlockIds,
              0.1,
              0.2,
            );
            srtContent = blocksToSrt(shiftedBlocks);
            selectedLines = shiftedBlocks
              .map((b) => b.text.trim())
              .filter(Boolean);
          }

          const jobs = buildJobs();
          appendLog(
            t("video.renderingLog", { modes: jobs.map((j) => j.mode).join(" + "), font, encoder }),
            "run",
          );
          const res = await invoke<{ files: string[]; lastPhotoOrder?: string[] }>(
            "render_ambient_video",
            {
              pythonPath,
              mediaPath: targetAudio,
              photoPath: effectivePhotos.join("|"),
              srtContent,
              outDir,
              outName: finalOutName,
              jobs,
              fontFamily: font,
              title: renderedTitle,
              speaker,
              fps,
              cycleSecs,
              encoder,
              introCard,
              introCue,
              prevPhotoOrder: lastRenderedPhotoOrder,
            },
          );
          if (res.lastPhotoOrder && res.lastPhotoOrder.length > 0) {
            lastRenderedPhotoOrder = res.lastPhotoOrder;
          }
          setVideoField({
            videoProgress: { pct: 100, label: t("video.renderDone") },
          });
          if (useAppStore.getState().videoNotifySound) {
            playAlignNotificationSound(1);
          }
          appendLog(
            t("video.renderDoneLog", { count: res.files.length, dir: outDir }),
            "ok",
          );
          if (res.files.length > 0) {
            setCompletedFiles(res.files);
            if (selectedLines && selectedLines.length > 0) {
              const scopedTranscripts: Record<string, string[]> = {};
              for (const f of res.files) {
                scopedTranscripts[f] = selectedLines;
              }
              setCompletedTranscripts(scopedTranscripts);
            } else {
              setCompletedTranscripts({});
            }
          }
          toast.ok(t("toast.ambientDone", { count: res.files.length }));
        } finally {
          if (tempCleanupPaths.length > 0) {
            void invoke<number>("cleanup_temp_files", {
              paths: tempCleanupPaths,
            }).catch(() => {});
          }
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!useAppStore.getState().videoStopRequested) {
        appendLog(t("video.renderFailLog", { msg }), "err");
        toast.err(t("toast.ambientFailed", { error: msg }));
      }
    } finally {
      unlisten();
      setVideoField({
        videoRunning: false,
        videoStopping: false,
        videoStopRequested: false,
        videoProgress: null,
      });
    }
  };

  const runPreviewFrame = async (ratio: "16:9" | "1:1" | "9:16") => {
    if (effectivePhotos.length === 0) {
      toast.err(t("video.needPhotoForPreview"));
      return;
    }
    setPreviewOpen(true);
    setPreviewRatio(ratio);
    setPreviewLoading(true);
    setPreviewError(null);
    const subArgs = resolveEngineSubtitleArgs(
      ratio === "16:9" ? subtitle16x9 : ratio === "1:1" ? subtitle1x1 : subtitle9x16,
    );
    const job =
      ratio === "16:9"
        ? {
            mode: "long",
            layout: layouts16x9.join(",") || "blend",
            theme: themes16x9.join(",") || "auto",
            subtitleMode: subArgs.subtitleMode,
            textAlign: subArgs.textAlign,
            ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
            ...style16x9,
          }
        : ratio === "1:1"
          ? {
              mode: "short",
              layout: layouts1x1.join(",") || "blend",
              theme: themes1x1.join(",") || "auto",
              subtitleMode: subArgs.subtitleMode,
              textAlign: subArgs.textAlign,
              ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
              ...style1x1,
            }
          : {
              mode: "vertical",
              layout: layouts9x16.join(",") || "blend",
              theme: themes9x16.join(",") || "auto",
              subtitleMode: subArgs.subtitleMode,
              textAlign: subArgs.textAlign,
              ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
              ...style9x16,
            };
    try {
      const dataUrl = await invoke<string>("preview_ambient_frame", {
        pythonPath,
        photoPath: effectivePhotos[0],
        job,
        fontFamily: font,
        title: renderedTitle || title || t("video.sampleTitle"),
        speaker,
        cycleSecs,
        introCard,
      });
      setPreviewDataUrl(dataUrl);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="video-tab">
      {missingItems.length > 0 && (
        <div className="video-missing-banner" role="status">
          <span>⚠️ {t("video.missingBanner", { items: missingItems.join(" • ") })}</span>
        </div>
      )}

      {ytUploadFile && ytMinimized && (
        <div
          className="video-missing-banner"
          role="status"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            background: "color-mix(in srgb, var(--accent) 14%, var(--bg-raised))",
            borderColor: "var(--accent)",
            color: "var(--text)",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {ytUploading ? (
              <Loader2 size={14} className="spin" />
            ) : ytUploadedUrl ? (
              <CheckCircle2 size={14} style={{ color: "var(--accent)" }} />
            ) : (
              <Upload size={14} />
            )}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {ytUploading
                ? t("video.ytMinUploading", { pct: ytProgress?.pct ?? 0, title: ytTitle })
                : ytUploadedUrl
                  ? t("video.ytMinDone", { title: ytTitle })
                  : `YouTube: ${ytTitle}`}
            </span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            {ytUploadedUrl && (
              <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
                <ExternalLink size={12} /> {t("ytFloat.openOnYt")}
              </button>
            )}
            <button type="button" onClick={() => setYtMinimized(false)}>
              {t("video.showWindow")}
            </button>
            {ytUploading ? (
              <button
                type="button"
                className="danger"
                onClick={() => void youtubeCancelUpload()}
              >
                {t("video.cancel")}
              </button>
            ) : (
              <button type="button" onClick={() => setYtUploadFile(null)}>
                {t("video.close")}
              </button>
            )}
          </span>
        </div>
      )}

      {isBatchMode && (
        <div className="batch-align-unmatched" style={{ margin: "10px 14px 0" }}>
          <FolderOpen size={14} />
          <div style={{ flex: 1 }}>
            <strong>
              {t("batchVideo.queueBanner", { count: selectedBatch.length })}
            </strong>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => setVideoField({ videoBatchDialogOpen: true })}
          >
            {t("batchVideo.editQueue")}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() =>
              setVideoField({
                videoBatchItems: [],
              })
            }
          >
            {t("batchVideo.clearQueue")}
          </button>
        </div>
      )}

      <div className="video-columns">
        <div className="video-col">
          <div className="ambient-step">
            <label className="step-title">{t("video.step1")}</label>
            <div
              className="ambient-checks"
              style={{
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 16,
                alignItems: "center",
              }}
            >
              <label className="ambient-check-item" title={t("video.hint16x9")}>
                <input
                  type="checkbox"
                  checked={use16x9}
                  disabled={running}
                  onChange={(e) =>
                    setVideoField({ videoUse16x9: e.target.checked })
                  }
                />
                <span>16:9</span>
                <svg width="18" height="11" viewBox="0 0 18 11" aria-hidden="true">
                  <rect x="0.75" y="0.75" width="16.5" height="9.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </label>
              <label className="ambient-check-item" title="1080×1080 Short / TikTok">
                <input
                  type="checkbox"
                  checked={use1x1}
                  disabled={running}
                  onChange={(e) =>
                    setVideoField({ videoUse1x1: e.target.checked })
                  }
                />
                <span>1:1</span>
                <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
                  <rect x="0.75" y="0.75" width="11.5" height="11.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </label>
              <label className="ambient-check-item" title={t("video.hint9x16")}>
                <input
                  type="checkbox"
                  checked={use9x16}
                  disabled={running}
                  onChange={(e) =>
                    setVideoField({ videoUse9x16: e.target.checked })
                  }
                />
                <span>9:16</span>
                <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
                  <rect x="0.75" y="0.75" width="8.5" height="14.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </label>
            </div>
          </div>

          {(use16x9 || use1x1 || use9x16) && (() => {
            const enabledAspects = [
              ...(use16x9 ? (["16:9"] as const) : []),
              ...(use1x1 ? (["1:1"] as const) : []),
              ...(use9x16 ? (["9:16"] as const) : []),
            ];
            const currentAspect = enabledAspects.includes(activeAspectTab)
              ? activeAspectTab
              : enabledAspects[0];
            return (
              <div className="ambient-step">
                <label className="step-title">{t("video.step2")}</label>

                <div className="video-step2-toolbar">
                  {enabledAspects.length > 0 && (
                    <div className="video-aspect-tabs" role="tablist">
                      {enabledAspects.map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          role="tab"
                          aria-selected={currentAspect === ratio}
                          className={`video-aspect-tab ${currentAspect === ratio ? "is-active" : ""}`}
                          onClick={() => setActiveAspectTab(ratio)}
                        >
                          {ratio}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="video-preset-bar">
                    <select
                      value={selectedPreset}
                      disabled={running}
                      onChange={(e) => {
                        const name = e.target.value;
                        setSelectedPreset(name);
                        const found = presets.find((p) => p.name === name);
                        if (found) {
                          setVideoField({
                            videoFont: found.font,
                            videoLayouts16x9: normalizeLayoutsForAspect(found.layouts16x9, "16:9"),
                            videoLayouts1x1: normalizeLayoutsForAspect(found.layouts1x1, "1:1"),
                            videoLayouts9x16: normalizeLayoutsForAspect(found.layouts9x16, "9:16"),
                            videoThemes16x9: found.themes16x9,
                            videoThemes1x1: found.themes1x1,
                            videoThemes9x16: found.themes9x16,
                            videoStyle16x9: found.style16x9,
                            videoStyle1x1: found.style1x1,
                            videoStyle9x16: found.style9x16,
                            videoSubtitle16x9: normalizeSubtitleConfig(
                              found.subtitle16x9,
                              "16:9",
                              found.subtitleModes,
                            ),
                            videoSubtitle1x1: normalizeSubtitleConfig(
                              found.subtitle1x1,
                              "1:1",
                              found.subtitleModes,
                            ),
                            videoSubtitle9x16: normalizeSubtitleConfig(
                              found.subtitle9x16,
                              "9:16",
                              found.subtitleModes,
                            ),
                          });
                        }
                      }}
                    >
                      <option value="">{t("video.presetSelect", { count: presets.length })}</option>
                      {presets.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {selectedPreset && (
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => {
                          const next = presets.filter((p) => p.name !== selectedPreset);
                          setPresets(next);
                          saveVideoPresets(next);
                          setSelectedPreset("");
                        }}
                        title={t("video.deletePresetHint")}
                      >
                        {t("video.deletePreset")}
                      </button>
                    )}
                    {savingPreset ? (
                      <>
                        <input
                          type="text"
                          value={presetNameInput}
                          onChange={(e) => setPresetNameInput(e.target.value)}
                          placeholder={t("video.presetNamePh")}
                          style={{ width: 135 }}
                          disabled={running}
                        />
                        <button
                          type="button"
                          className="primary"
                          disabled={running || !presetNameInput.trim()}
                          onClick={() => {
                            const name = presetNameInput.trim();
                            if (!name) return;
                            const nextPreset: VideoStylePreset = {
                              name,
                              font,
                              layouts16x9,
                              layouts1x1,
                              layouts9x16,
                              themes16x9,
                              themes1x1,
                              themes9x16,
                              style16x9,
                              style1x1,
                              style9x16,
                              subtitle16x9,
                              subtitle1x1,
                              subtitle9x16,
                            };
                            const next = [
                              ...presets.filter((p) => p.name !== name),
                              nextPreset,
                            ];
                            setPresets(next);
                            saveVideoPresets(next);
                            setSelectedPreset(name);
                            setPresetNameInput("");
                            setSavingPreset(false);
                          }}
                        >
                          {t("video.save")}
                        </button>
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => {
                            setSavingPreset(false);
                            setPresetNameInput("");
                          }}
                        >
                          {t("video.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => setSavingPreset(true)}
                      >
                        {t("video.savePreset")}
                      </button>
                    )}
                  </div>
                </div>

                {currentAspect === "16:9" && (
                  <AspectConfigCard
                    aspect="16:9"
                    label={t("video.ratio16x9Label")}
                    selectedLayouts={layouts16x9}
                    onChangeLayouts={(next) =>
                      setVideoField({ videoLayouts16x9: next })
                    }
                    selectedThemes={themes16x9}
                    onChangeThemes={(next) =>
                      setVideoField({ videoThemes16x9: next })
                    }
                    style={style16x9}
                    defaultStyle={DEFAULT_LONG_STYLE}
                    onChangeStyle={(next) =>
                      setVideoField({ videoStyle16x9: next })
                    }
                    subtitleConfig={subtitle16x9}
                    onChangeSubtitleConfig={(next) =>
                      setVideoField({ videoSubtitle16x9: next })
                    }
                    font={font}
                    onChangeFont={(next) => setVideoField({ videoFont: next })}
                    needsCycle={needsCycle}
                    cycleSecs={cycleSecs}
                    onChangeCycleSecs={(next) =>
                      setVideoField({ videoCycleSecs: next })
                    }
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Partial<
                              Pick<
                                ReturnType<typeof useAppStore.getState>,
                                | "videoStyle1x1"
                                | "videoStyle9x16"
                                | "videoSubtitle1x1"
                                | "videoSubtitle9x16"
                              >
                            > = {};
                            if (use1x1) {
                              patch.videoStyle1x1 = { ...style16x9 };
                              patch.videoSubtitle1x1 = { ...subtitle16x9 };
                            }
                            if (use9x16) {
                              patch.videoStyle9x16 = { ...style16x9 };
                              patch.videoSubtitle9x16 = { ...subtitle16x9 };
                            }
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}

                {currentAspect === "1:1" && (
                  <AspectConfigCard
                    aspect="1:1"
                    label={t("video.ratio1x1Label")}
                    selectedLayouts={layouts1x1}
                    onChangeLayouts={(next) =>
                      setVideoField({ videoLayouts1x1: next })
                    }
                    selectedThemes={themes1x1}
                    onChangeThemes={(next) =>
                      setVideoField({ videoThemes1x1: next })
                    }
                    style={style1x1}
                    defaultStyle={DEFAULT_SHORT_STYLE}
                    onChangeStyle={(next) =>
                      setVideoField({ videoStyle1x1: next })
                    }
                    subtitleConfig={subtitle1x1}
                    onChangeSubtitleConfig={(next) =>
                      setVideoField({ videoSubtitle1x1: next })
                    }
                    font={font}
                    onChangeFont={(next) => setVideoField({ videoFont: next })}
                    needsCycle={needsCycle}
                    cycleSecs={cycleSecs}
                    onChangeCycleSecs={(next) =>
                      setVideoField({ videoCycleSecs: next })
                    }
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Partial<
                              Pick<
                                ReturnType<typeof useAppStore.getState>,
                                | "videoStyle16x9"
                                | "videoStyle9x16"
                                | "videoSubtitle16x9"
                                | "videoSubtitle9x16"
                              >
                            > = {};
                            if (use16x9) {
                              patch.videoStyle16x9 = { ...style1x1 };
                              patch.videoSubtitle16x9 = { ...subtitle1x1 };
                            }
                            if (use9x16) {
                              patch.videoStyle9x16 = { ...style1x1 };
                              patch.videoSubtitle9x16 = { ...subtitle1x1 };
                            }
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}

                {currentAspect === "9:16" && (
                  <AspectConfigCard
                    aspect="9:16"
                    label={t("video.ratio9x16Label")}
                    selectedLayouts={layouts9x16}
                    onChangeLayouts={(next) =>
                      setVideoField({ videoLayouts9x16: next })
                    }
                    selectedThemes={themes9x16}
                    onChangeThemes={(next) =>
                      setVideoField({ videoThemes9x16: next })
                    }
                    style={style9x16}
                    defaultStyle={DEFAULT_SHORT_STYLE}
                    onChangeStyle={(next) =>
                      setVideoField({ videoStyle9x16: next })
                    }
                    subtitleConfig={subtitle9x16}
                    onChangeSubtitleConfig={(next) =>
                      setVideoField({ videoSubtitle9x16: next })
                    }
                    font={font}
                    onChangeFont={(next) => setVideoField({ videoFont: next })}
                    needsCycle={needsCycle}
                    cycleSecs={cycleSecs}
                    onChangeCycleSecs={(next) =>
                      setVideoField({ videoCycleSecs: next })
                    }
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Partial<
                              Pick<
                                ReturnType<typeof useAppStore.getState>,
                                | "videoStyle16x9"
                                | "videoStyle1x1"
                                | "videoSubtitle16x9"
                                | "videoSubtitle1x1"
                              >
                            > = {};
                            if (use16x9) {
                              patch.videoStyle16x9 = { ...style9x16 };
                              patch.videoSubtitle16x9 = { ...subtitle9x16 };
                            }
                            if (use1x1) {
                              patch.videoStyle1x1 = { ...style9x16 };
                              patch.videoSubtitle1x1 = { ...subtitle9x16 };
                            }
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}
            </div>
            );
          })()}
        </div>

        <div className="video-col">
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
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setVideoField(
                    editingOutName
                      ? { videoTitle: nextTitle }
                      : { videoTitle: nextTitle, videoOutName: nextTitle },
                  );
                }}
                placeholder={t("ambient.titleField")}
                disabled={running}
              />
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
                {t("video.titlePreview")} <strong>{renderedTitle}</strong>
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

          <div
            className={`ambient-step video-output-step ${outDir.trim() ? "is-ready" : "is-missing"}`}
            aria-labelledby="video-output-folder-label"
          >
            <label id="video-output-folder-label" className="step-title">
              {t("video.step4")}
            </label>
            <div className="step-row">
              <button
                type="button"
                className={`output-folder-button ${!outDir.trim() ? "needs-input" : "primary"}`}
                onClick={pickOutDir}
                disabled={running}
              >
                <FolderOpen size={14} /> {t("ambient.pickOutDir")}
              </button>
              <span className={`muted step-file ${!outDir.trim() ? "missing-text" : ""}`}>
                {outDir || t("ambient.noOutDir")}
              </span>
            </div>
            {!outDir.trim() && (
              <span className="missing-text" role="status">
                {t("video.needOutDirWarn")}
              </span>
            )}
            {editingOutName ? (
              <div className="style-ctrl" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span style={{ flexShrink: 0 }}>{t("ambient.outNameLabel")}</span>
                <input
                  type="text"
                  value={outName}
                  onChange={(e) => setVideoField({ videoOutName: e.target.value })}
                  placeholder="filename"
                  disabled={running}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setEditingOutName(false);
                    setVideoField({ videoOutName: title });
                  }}
                  title={t("video.useTitleNameHint")}
                >
                  {t("video.useTitleName")}
                </button>
              </div>
            ) : (
              <div className="muted video-outname-row">
                <span className="video-outname-text">
                  {t("video.outFileLabel")} <strong>{(outName || title || "output").trim()}.mp4</strong>
                </span>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setEditingOutName(true)}
                  style={{ flexShrink: 0 }}
                >
                  {t("video.editFileName")}
                </button>
              </div>
            )}
            <label className="ambient-check-item">
              <input
                type="checkbox"
                checked={notifySound}
                disabled={running}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setVideoField({ videoNotifySound: checked });
                  if (checked) {
                    playAlignNotificationSound(1);
                  }
                }}
              />
              <span>{t("align.notifySound")}</span>
            </label>
            {!isBatchMode && selectedBlockIds.length > 0 && (
              <label className="ambient-check-item">
                <input
                  type="checkbox"
                  checked={selectedOnly}
                  disabled={running}
                  onChange={(e) => setSelectedOnly(e.target.checked)}
                />
                <span>
                  {t("video.selectedOnlyLabel", { count: selectedBlockIds.length })}
                </span>
              </label>
            )}

            <div className="step-row">
              {running ? (
                <button
                  className="danger"
                  disabled={stopping}
                  onClick={stopRender}
                >
                  <Square size={13} />{" "}
                  {stopping ? t("toolbar.stopping") : t("toolbar.stop")}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void runPreviewFrame(
                        use16x9 ? "16:9" : use9x16 ? "9:16" : "1:1",
                      )
                    }
                    disabled={effectivePhotos.length === 0 || previewLoading}
                    title={t("video.previewHint")}
                  >
                    {previewLoading ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Eye size={14} />
                    )}{" "}
                    {t("video.previewBtn")}
                  </button>
                  <button
                    className="primary"
                    onClick={renderVideo}
                    disabled={
                      !outDir ||
                      (!use16x9 && !use1x1 && !use9x16) ||
                      (!isBatchMode && (!effectiveAudio || !hasSubtitles || effectivePhotos.length === 0))
                    }
                  >
                    <Film size={14} />{" "}
                    {isBatchMode
                      ? t("batchVideo.run", { count: selectedBatch.length })
                      : t("ambient.renderBtn")}
                  </button>
                </>
              )}
            </div>

            {running && progress && (
              <div className="pct-progress-wrap">
                <div className="pct-progress-bar">
                  <div
                    className="pct-progress-fill"
                    style={{ width: `${progress.pct}%` }}
                  />
                </div>
                <span className="pct-progress-text">
                  {progress.pct}% · {progress.label}
                </span>
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowTech((v) => !v)}
              disabled={running}
            >
              {showTech ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronRight size={13} />
              )}
              {t("video.renderSettings")}
            </button>
            {showTech && (
              <div
                className="align-check-row"
                style={{
                  marginTop: 8,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "stretch",
                  gap: 8,
                }}
              >
                <label className="step-inline">
                  <span>{t("video.encoderLabel")}</span>
                  <select
                    value={encoder}
                    onChange={(e) =>
                      setVideoField({
                        videoEncoder: e.target.value as "auto" | "nvenc" | "cpu",
                      })
                    }
                    disabled={running}
                  >
                    <option value="auto">{t("ambient.encAuto")}</option>
                    <option value="nvenc">{t("ambient.encNvenc")}</option>
                    <option value="cpu">{t("ambient.encCpu")}</option>
                  </select>
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={checkEnv}
                    disabled={running || checking}
                  >
                    {checking ? <Loader2 size={14} className="spin" /> : null}
                    {checking ? t("align.checking") : t("ambient.check")}
                  </button>
                  {checkMsg && (
                    <span className={checkMsg.ok ? "form-ok" : "form-error"}>
                      {checkMsg.ok ? (
                        <CheckCircle2 size={13} />
                      ) : (
                        <XCircle size={13} />
                      )}{" "}
                      {checkMsg.text}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {previewOpen && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1250 }}
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="modal"
            style={{ maxWidth: 760, width: "92vw" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Eye size={16} /> {t("video.previewModalTitle", { ratio: previewRatio })}
              </span>
              <span style={{ display: "inline-flex", gap: 4 }}>
                {(["16:9", "1:1", "9:16"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`video-btn-compact ${previewRatio === r ? "primary" : ""}`}
                    disabled={previewLoading}
                    onClick={() => void runPreviewFrame(r)}
                  >
                    {r}
                  </button>
                ))}
              </span>
            </h2>
            <div
              style={{
                marginTop: 10,
                minHeight: 280,
                maxHeight: "68vh",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "var(--bg-sunken, #111)",
                borderRadius: 8,
                overflow: "hidden",
                padding: 8,
              }}
            >
              {previewLoading ? (
                <div className="muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Loader2 size={18} className="spin" /> {t("video.previewGenerating")}
                </div>
              ) : previewError ? (
                <div className="form-error" style={{ padding: 12 }}>
                  {previewError}
                </div>
              ) : previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Preview First Frame"
                  style={{
                    maxWidth: "100%",
                    maxHeight: "64vh",
                    objectFit: "contain",
                    borderRadius: 6,
                  }}
                />
              ) : null}
            </div>
            <div className="modal-actions" style={{ marginTop: 12 }}>
              <span className="muted video-hint-sm">
                {introCard ? t("video.previewModeIntro") : t("video.previewModeContent")}
              </span>
              <span className="spacer" />
              <button type="button" onClick={() => setPreviewOpen(false)}>
                {t("video.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {completedFiles.length > 0 && (!ytUploadFile || ytMinimized) && (
        <div className="modal-backdrop">
          <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()}>
            <h2>
              <CheckCircle2 size={18} style={{ color: "var(--ok)" }} />{" "}
              {t("video.renderCompleteTitle")}
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 240, overflowY: "auto" }}>
              {completedFiles.map((file) => {
                const uploaded = findUploadedEntry(ytHistory, file);
                return (
                <div
                  key={file}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "8px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: "var(--bg-raised)",
                  }}
                >
                  <span className="video-completed-name" title={file}>
                    {file.split(/[\\/]/).pop()}
                  </span>
                  {uploaded && (
                    <button
                      type="button"
                      className="video-uploaded-badge"
                      onClick={() => void openUrl(uploaded.url)}
                      title={t("video.uploadedTitle", { url: uploaded.url })}
                    >
                      {t("video.uploadedBadge")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openYouTubeModal(file)}
                    title={t("video.uploadYtHint")}
                  >
                    <Upload size={13} /> YouTube
                  </button>
                  <button
                    type="button"
                    onClick={() => void openTikTokHelper(file)}
                    title={t("video.tiktokHint")}
                  >
                    <Share2 size={13} /> TikTok
                  </button>
                  <button
                    type="button"
                    onClick={() => void revealItemInDir(file)}
                  >
                    <FolderOpen size={13} /> {t("video.folderBtn")}
                  </button>
                </div>
                );
              })}
            </div>
            {completedFiles.length > 1 && (
              <div
                style={{
                  marginTop: 10,
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg-raised)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div className="video-batch-yt-title">
                  {t("video.batchYtTitle", { count: completedFiles.length })}
                </div>
                <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center", flexWrap: "wrap" }}>
                  <label className="video-batch-yt-field">
                    <span>{t("video.scheduleStart")}</span>
                    <input
                      type="datetime-local"
                      value={batchScheduleStart}
                      onChange={(e) => setBatchScheduleStart(e.target.value)}
                    />
                  </label>
                  {batchScheduleStart && (
                    <label className="video-batch-yt-field">
                      <span>{t("video.intervalLabel")}</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={batchScheduleDays}
                        onChange={(e) => setBatchScheduleDays(Math.max(1, Number(e.target.value) || 1))}
                        style={{ width: 52 }}
                      />
                      <span>{t("video.daysPerEp")}</span>
                    </label>
                  )}
                  <button
                    type="button"
                    className="primary"
                    onClick={enqueueAllCompletedYouTube}
                    style={{ marginLeft: "auto" }}
                  >
                    <Upload size={13} /> {t("video.queueAllYt")}
                  </button>
                </div>
              </div>
            )}
            <div className="modal-actions" style={{ marginTop: 14 }}>
              {ytQueueItems.length > 0 && (
                <span className="muted video-hint-xs">
                  {t("video.ytQueueCount", { done: ytQueueItems.filter((it) => it.status === "done").length, total: ytQueueItems.length })}
                </span>
              )}
              <span className="spacer" />
              <button type="button" onClick={() => setCompletedFiles([])}>
                {t("video.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {ytUploadFile && !ytMinimized && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1200 }}
        >
          <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <h2>
              <Upload size={16} /> {t("video.ytModalTitle")}
            </h2>
            {ytConnectedChannel === "" && (
              <div className="video-missing-banner" style={{ margin: "8px 0 0" }}>
                <span>{t("video.ytNotConnectedWarn")}</span>
              </div>
            )}
            {ytConnectedChannel && (
              <div className="muted video-hint-sm" style={{ marginTop: "var(--space-1)" }}>
                {t("video.ytChannelLabel")} <strong>{ytConnectedChannel}</strong>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)", marginTop: "var(--space-3)" }}>
              <div className="muted video-hint-sm">
                {t("video.ytFileLabel")} <strong>{ytUploadFile.split(/[\\/]/).pop()}</strong>
              </div>
              {(() => {
                const prev = findUploadedEntry(ytHistory, ytUploadFile);
                if (!prev || ytUploadedUrl) return null;
                return (
                  <div
                    className="video-missing-banner"
                    style={{
                      margin: 0,
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span>{t("video.ytDupWarn")}</span>
                    <button type="button" onClick={() => void openUrl(prev.url)}>
                      <ExternalLink size={12} /> {t("video.ytViewOriginal")}
                    </button>
                  </div>
                );
              })()}
              <label>
                <span>{t("video.ytTitleField")}</span>
                <input
                  type="text"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                  disabled={ytUploading}
                />
              </label>
              <label>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    {t("video.ytDescField")}{" "}
                    <span className="muted video-hint-xs">
                      ({ytDesc.length.toLocaleString()} /{" "}
                      {YOUTUBE_MAX_DESCRIPTION_CHARS.toLocaleString()})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const batchLines = ytUploadFile
                        ? completedTranscripts[ytUploadFile]
                        : undefined;
                      const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
                      const sourceTranscript = hasScopedLines ? "" : alignTranscript;
                      const sourceLines = hasScopedLines
                        ? batchLines!
                        : blocks.map((b) => b.text);
                      const rawLen = (
                        sourceTranscript.trim() ||
                        sourceLines
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .join("\n")
                      ).length;
                      const filled = buildTranscriptDescription(
                        sourceTranscript,
                        sourceLines,
                      );
                      setYtDesc(filled);
                      if (rawLen > YOUTUBE_MAX_DESCRIPTION_CHARS) {
                        toast.info(
                          t("video.ytDescTruncated", { max: YOUTUBE_MAX_DESCRIPTION_CHARS.toLocaleString() }),
                        );
                      }
                    }}
                    disabled={
                      ytUploading ||
                      (!(ytUploadFile && completedTranscripts[ytUploadFile]?.length) &&
                        !alignTranscript.trim() &&
                        blocks.length === 0)
                    }
                    title={t("video.ytFillDescHint")}
                    className="video-btn-compact"
                  >
                    <FileText size={12} /> {t("video.ytFillDescBtn")}
                  </button>
                </div>
                <textarea
                  rows={4}
                  maxLength={YOUTUBE_MAX_DESCRIPTION_CHARS}
                  value={ytDesc}
                  onChange={(e) =>
                    setYtDesc(
                      e.target.value.slice(0, YOUTUBE_MAX_DESCRIPTION_CHARS),
                    )
                  }
                  disabled={ytUploading}
                />
              </label>
              <div className="align-grid">
                <label>
                  <span>{t("video.ytTagsField")}</span>
                  <input
                    type="text"
                    value={ytTags}
                    onChange={(e) => {
                      const val = e.target.value;
                      setYtTags(val);
                      saveYouTubeUploadPrefs({ tags: val });
                    }}
                    disabled={ytUploading}
                  />
                </label>
                <label>
                  <span>{t("video.ytPrivacyField")}</span>
                  <select
                    value={ytPrivacy}
                    onChange={(e) => {
                      const val = e.target.value as YouTubePrivacyStatus;
                      setYtPrivacy(val);
                      saveYouTubeUploadPrefs({ privacyStatus: val });
                    }}
                    disabled={ytUploading}
                  >
                    <option value="private">{t("settings.accPrivacyPrivate")}</option>
                    <option value="unlisted">{t("settings.accPrivacyUnlisted")}</option>
                    <option value="public">{t("settings.accPrivacyPublic")}</option>
                  </select>
                </label>
              </div>
              <div className="align-grid">
                <label>
                  <span>{t("video.ytCategoryField")}</span>
                  <select
                    value={ytCategory}
                    onChange={(e) => {
                      const val = e.target.value;
                      setYtCategory(val);
                      saveYouTubeUploadPrefs({ categoryId: val });
                    }}
                    disabled={ytUploading}
                  >
                    <option value="22">{t("video.ytCatPeople")}</option>
                    <option value="27">{t("video.ytCatEdu")}</option>
                    <option value="29">{t("video.ytCatNonprofit")}</option>
                    <option value="24">{t("video.ytCatEnt")}</option>
                  </select>
                </label>
                <div className="muted video-hint-xs" style={{ alignSelf: "end", paddingBottom: "var(--space-2)" }}>
                  {t("video.ytMetaLine")} <strong>{t("video.ytMetaLang")}</strong> · Made for Kids: <strong>{t("video.ytMetaNo")}</strong>
                </div>
              </div>
              <label>
                <span>{t("video.ytPlaylistField")}</span>
                <select
                  value={ytPlaylistId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setYtPlaylistId(val);
                    saveYouTubeUploadPrefs({ playlistId: val });
                  }}
                  disabled={ytUploading}
                >
                  <option value="">{t("video.ytNoPlaylist")}</option>
                  {ytPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("video.ytScheduleField")}</span>
                <input
                  type="datetime-local"
                  value={ytPublishAt}
                  onChange={(e) => setYtPublishAt(e.target.value)}
                  disabled={ytUploading}
                />
              </label>
              <label className="ambient-check-item">
                <input
                  type="checkbox"
                  checked={ytAutoThumbnail}
                  disabled={ytUploading}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setYtAutoThumbnail(checked);
                    saveYouTubeUploadPrefs({ autoThumbnail: checked });
                  }}
                />
                <span>{t("video.ytAutoThumb")}</span>
              </label>

              {ytProgress && (
                <div className="pct-progress-wrap">
                  <div className="pct-progress-bar">
                    <div
                      className="pct-progress-fill"
                      style={{ width: `${ytProgress.pct}%` }}
                    />
                  </div>
                  <span className="pct-progress-text">
                    {ytProgress.pct}% · {ytProgress.label}
                  </span>
                </div>
              )}

              {ytUploadedUrl && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--accent)", background: "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" }}>
                  <CheckCircle2 size={15} style={{ color: "var(--accent)" }} />
                  <span className="video-uploaded-url">{ytUploadedUrl}</span>
                  <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
                    <ExternalLink size={13} /> {t("ytFloat.openOnYt")}
                  </button>
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                onClick={() => setYtMinimized(true)}
                title={t("video.ytBgHint")}
              >
                {t("video.ytBgBtn")}
              </button>
              <span className="spacer" />
              {ytUploading ? (
                <button
                  type="button"
                  className="danger"
                  onClick={() => void youtubeCancelUpload()}
                >
                  <Square size={13} /> {t("video.ytCancelBtn")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setYtUploadFile(null)}
                >
                  {t("video.close")}
                </button>
              )}
              <button
                type="button"
                disabled={ytUploading || !ytTitle.trim()}
                onClick={enqueueSingleYouTubeUpload}
                title={t("video.ytQueueBgHint")}
              >
                {t("video.ytQueueBgBtn")}
              </button>
              <button
                type="button"
                className="primary"
                disabled={ytUploading || !ytTitle.trim()}
                onClick={() => void runYouTubeUpload()}
              >
                {ytUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                {ytUploading ? t("video.ytUploadingBtn") : t("video.ytStartBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
