import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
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
import { buildYouTubeTemplate } from "../lib/youtube/templates";
import {
  extractFileName,
  findUploadedEntry,
  loadUploadHistory,
  saveUploadHistory,
  upsertUploadHistory,
  type YouTubeUploadHistoryEntry,
} from "../lib/youtube/history";
import { buildScheduleIso } from "../lib/youtube/schedule";
import { useYouTubeQueueStore } from "../state/youtubeQueue";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { blocksToSrt } from "../lib/srt/generate";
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
import { formatEpisodeTitle, type TitleRuleMode } from "../lib/ambient/title";
import { BatchVideoDialog } from "./BatchVideoDialog";

const PHOTO_EXT = ["jpg", "jpeg", "png", "webp"];
const VIDEO_PRESETS_KEY = "srt-editor.video-style-presets";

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
};

function loadVideoPresets(): VideoStylePreset[] {
  try {
    const raw = localStorage.getItem(VIDEO_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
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
        title={photos.length > 0 ? "คลิกเพื่อดู/เปลี่ยนรูปแรก" : ""}
        onClick={() => {
          if (photos.length > 0) setOpen((v) => !v);
        }}
        style={{ cursor: photos.length > 0 ? "pointer" : "default" }}
      >
        <span className="ui-file-chip-name">
          {photos.length > 1
            ? `${photos.length} รูป (${photos[0].split(/[\\/]/).pop()})`
            : photos[0]?.split(/[\\/]/).pop() ?? t("ambient.noPhoto")}
        </span>
        {photos.length > 0 && !running && (
          <button
            type="button"
            className="ui-file-chip-clear"
            title="ล้างรูปทั้งหมด"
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
            <span>รูปภาพที่เลือก ({photos.length})</span>
            <button
              type="button"
              disabled={running}
              onClick={() => setPhotos([])}
            >
              ล้างทั้งหมด
            </button>
          </div>
          {photos.length > 6 && (
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="ค้นหาชื่อรูป..."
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
                        ตั้งเป็นรูปแรก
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

const THEME_LABELS: Record<string, string> = {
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

const LAYOUTS_16X9 = [
  { id: "blend", label: "ภาพขอบฟุ้งกลืนฉากหลัง (blend)" },
  { id: "card-left", label: "การ์ดขอบมนด้านซ้าย (card-left)" },
  { id: "card-right", label: "การ์ดขอบมนด้านขวา (card-right)" },
  { id: "card-top", label: "การ์ดใหญ่ด้านบน (card-top)" },
  { id: "mini-top", label: "การ์ดเล็กด้านบน (mini-top)" },
  { id: "full-bg", label: "ภาพพื้นหลังเต็มจอ (full-bg)" },
];

const LAYOUTS_1X1 = [
  { id: "blend", label: "ภาพขอบฟุ้งกลืนฉากหลัง (blend)" },
  { id: "card-top", label: "การ์ดใหญ่ด้านบน (card-top)" },
  { id: "mini-top", label: "การ์ดเล็กด้านบน (mini-top)" },
  { id: "full-bg", label: "ภาพพื้นหลังเต็มจอ (full-bg)" },
];

const LAYOUTS_9X16 = [
  { id: "blend", label: "ภาพขอบฟุ้งกลืนฉากหลัง (blend)" },
  { id: "card-top", label: "การ์ดใหญ่ด้านบน (card-top)" },
  { id: "mini-top", label: "การ์ดเล็กด้านบน (mini-top)" },
  { id: "full-bg", label: "ภาพพื้นหลังเต็มจอ (full-bg)" },
];

function toggleListItem(list: string[], id: string): string[] {
  if (list.includes(id)) {
    const next = list.filter((x) => x !== id);
    return next.length > 0 ? next : list;
  }
  return [...list, id];
}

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
      {id === "card-left" && (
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
      {(id === "blend" ||
        (id !== "card-left" &&
          id !== "card-right" &&
          id !== "card-top" &&
          id !== "mini-top" &&
          id !== "full-bg")) && (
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
  label,
  layoutsList,
  selectedLayouts,
  onChangeLayouts,
  selectedThemes,
  onChangeThemes,
  style,
  defaultStyle,
  onChangeStyle,
  onCopyStyleToOthers,
  disabled,
}: {
  label: string;
  layoutsList: Array<{ id: string; label: string }>;
  selectedLayouts: string[];
  onChangeLayouts: (next: string[]) => void;
  selectedThemes: string[];
  onChangeThemes: (next: string[]) => void;
  style: AmbientStyleConfig;
  defaultStyle: AmbientStyleConfig;
  onChangeStyle: (next: AmbientStyleConfig) => void;
  onCopyStyleToOthers?: () => void;
  disabled: boolean;
}) {
  const t = useT();
  const [showColors, setShowColors] = useState(false);
  const [showTextStyle, setShowTextStyle] = useState(false);
  const isProceduralTheme =
    selectedThemes.includes("procedural") ||
    (selectedThemes.length === 1 && selectedThemes[0] === "auto");
  const allThemesSelected =
    !isProceduralTheme && ALL_THEME_IDS.every((id) => selectedThemes.includes(id));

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
              title="คัดลอกสีพื้นหลัง สีตัวอักษร และความโปร่งใสไปยังขนาดอื่นที่เปิดอยู่"
            >
              คัดลอกสไตล์ไปยังขนาดอื่น
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeStyle(defaultStyle)}
            disabled={disabled}
            title={t("ambient.resetStyle")}
          >
            <RotateCcw size={12} /> {t("ambient.resetStyle")}
          </button>
        </div>
      </div>

      <div className="ambient-group">
        <div className="ambient-group-head">
          <span className="muted">{t("ambient.pickLayouts")}</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChangeLayouts(layoutsList.map((l) => l.id))}
          >
            {t("clips.selectAll")}
          </button>
        </div>
        <div className="ambient-checks-row">
          {layoutsList.map((l) => (
            <label key={l.id} className="ambient-check-item">
              <input
                type="checkbox"
                checked={selectedLayouts.includes(l.id)}
                disabled={disabled}
                onChange={() =>
                  onChangeLayouts(toggleListItem(selectedLayouts, l.id))
                }
              />
              <LayoutWireframe id={l.id} />
              <span>{l.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="ambient-group">
        <div className="ambient-checks-row">
          <button
            type="button"
            disabled={disabled}
            className={showColors ? "primary" : ""}
            onClick={() => {
              setShowColors((v) => !v);
              setShowTextStyle(false);
            }}
          >
            เลือกสี ({isProceduralTheme ? "สุ่มอิสระไม่ซ้ำ" : `${selectedThemes.length} สี`})
          </button>
          <button
            type="button"
            disabled={disabled}
            className={showTextStyle ? "primary" : ""}
            onClick={() => {
              setShowTextStyle((v) => !v);
              setShowColors(false);
            }}
          >
            สีตัวอักษร
          </button>
        </div>

        {showColors && (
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
                  สุ่มอิสระไม่ซ้ำ (รวมขาวนวล)
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  className={allThemesSelected ? "primary" : ""}
                  onClick={() => onChangeThemes([...ALL_THEME_IDS])}
                >
                  เลือกทั้ง 14 สี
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
                    <span>{THEME_LABELS[id]}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {showTextStyle && (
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
  const [ytUploadFile, setYtUploadFile] = useState<string | null>(null);
  const [ytTitle, setYtTitle] = useState("");
  const [ytDesc, setYtDesc] = useState("");
  const [ytTags, setYtTags] = useState("");
  const [ytPrivacy, setYtPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [ytCategory, setYtCategory] = useState("22");
  const [ytAutoThumbnail, setYtAutoThumbnail] = useState(true);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistId, setYtPlaylistId] = useState<string>(() => {
    try {
      return localStorage.getItem("srt-editor.yt-last-playlist") ?? "";
    } catch {
      return "";
    }
  });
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
    const tpl = buildYouTubeTemplate(
      filePath,
      preferredTitle,
      ytCfg?.defaultDescription ?? "",
      ytCfg?.defaultTags ?? "ธรรมะ, เคสสตั๊ดดี้",
    );
    setYtUploadFile(filePath);
    setYtMinimized(false);
    setYtTitle(preferredTitle);
    setYtDesc(tpl.description);
    setYtTags(tpl.tags);
    setYtPrivacy(ytCfg?.defaultPrivacy ?? "private");
    setYtCategory("22");
    setYtPublishAt("");
    setYtProgress(null);
    setYtUploadedUrl(null);
    setYtConnectedChannel(null);
    void youtubeAuthStatus()
      .then((st) => {
        setYtConnectedChannel(
          st.connected ? st.channelTitle || "เชื่อมต่อแล้ว" : "",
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
    const tags = ytTags
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const publishIso = buildScheduleIso(ytPublishAt, 0, 0);
    enqueueYouTube([
      {
        filePath: ytUploadFile,
        title: ytTitle.trim() || fileStem(ytUploadFile),
        description: ytDesc,
        tags,
        privacyStatus: ytPrivacy,
        categoryId: ytCategory,
        autoThumbnail: ytAutoThumbnail,
        playlistId: ytPlaylistId || undefined,
        publishAt: publishIso,
      },
    ]);
    toast.info(`ส่ง "${ytTitle.trim() || fileStem(ytUploadFile)}" เข้าคิวอัปโหลด YouTube แล้ว`);
    setYtUploadFile(null);
  };

  const enqueueAllCompletedYouTube = () => {
    if (completedFiles.length === 0) return;
    const ytCfg = settings.youtube;
    const items = completedFiles.map((filePath, idx) => {
      const stem = fileStem(filePath).replace(/_(16x9|1x1|9x16)$/i, "");
      const tpl = buildYouTubeTemplate(
        filePath,
        stem,
        ytCfg?.defaultDescription ?? "",
        ytCfg?.defaultTags ?? "ธรรมะ, เคสสตั๊ดดี้",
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
        privacyStatus: ytCfg?.defaultPrivacy ?? "private",
        categoryId: ytCategory,
        autoThumbnail: ytAutoThumbnail,
        playlistId: ytPlaylistId || undefined,
        publishAt: publishIso,
      };
    });
    enqueueYouTube(items);
    toast.ok(`ส่ง ${items.length} ไฟล์เข้าคิวอัปโหลด YouTube แล้ว`);
  };

  const runYouTubeUpload = async () => {
    if (!ytUploadFile || ytUploading) return;
    setYtUploading(true);
    setYtProgress({ pct: 0, label: "กำลังเชื่อมต่อ YouTube API…" });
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
        ytDesc,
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
        appendLog("ตั้งภาพปก YouTube อัตโนมัติจากฉากแรกเรียบร้อย", "ok");
      } else if (res.thumbnailWarning) {
        appendLog(`[YouTube Thumbnail] ${res.thumbnailWarning}`, "info");
      }
      if (res.playlistAdded) {
        appendLog("เพิ่มวิดีโอเข้า Playlist YouTube เรียบร้อย", "ok");
      } else if (res.playlistWarning) {
        appendLog(`[YouTube Playlist] ${res.playlistWarning}`, "info");
      }
      appendLog(`อัปโหลด YouTube สำเร็จ: ${res.url}`, "ok");
      toast.ok(`อัปโหลดขึ้น YouTube สำเร็จ (${res.videoId})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      appendLog(`อัปโหลด YouTube ไม่สำเร็จ: ${msg}`, "err");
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
      toast.ok("คัดลอกชื่อคลิป + แฮชแท็ก และเปิดโฟลเดอร์ไฟล์ให้แล้ว (ลากไฟล์วางใน TikTok Studio ได้เลย)");
    } catch {
      toast.info("เปิดหน้าอัปโหลด TikTok Studio และโฟลเดอร์ไฟล์ให้แล้ว");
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
    if (!effectiveAudio) missingItems.push("ยังไม่ได้เลือกไฟล์เสียง");
    if (!hasSubtitles) missingItems.push("ยังไม่ได้เลือกไฟล์ .srt");
  }
  if (!hasPhotos) missingItems.push("ยังไม่ได้เลือกรูปภาพ");
  if (!use16x9 && !use1x1 && !use9x16) missingItems.push("ยังไม่ได้เลือกขนาดวิดีโอ");
  if (!outDir.trim()) missingItems.push("ยังไม่ได้เลือกโฟลเดอร์เซฟไฟล์");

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
      videoProgress: { pct: 0, label: "กำลังเริ่มต้นเรนเดอร์…" },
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
          jobs.push({
            mode: "long",
            layout: layouts16x9.join(","),
            theme: themes16x9.join(","),
            ...style16x9,
          });
        }
        if (use1x1) {
          jobs.push({
            mode: "short",
            layout: layouts1x1.join(","),
            theme: themes1x1.join(","),
            ...style1x1,
          });
        }
        if (use9x16) {
          jobs.push({
            mode: "vertical",
            layout: layouts9x16.join(","),
            theme: themes9x16.join(","),
            ...style9x16,
          });
        }
        return jobs;
      };

      if (isBatchMode) {
        let doneCount = 0;
        let errCount = 0;
        const jobs = buildJobs();

        const batchCreated: string[] = [];
        for (let i = 0; i < selectedBatch.length; i++) {
          if (useAppStore.getState().videoStopRequested) break;
          const cur = selectedBatch[i];
          const stem = fileStem(cur.path);
          const chosenPhoto = effectivePhotos.join("|");
          const batchTitle = cur.customTitle?.trim()
            ? cur.customTitle.trim()
            : formatEpisodeTitle(stem, titleMode, titleDelimiter);
          activeBatchLabel = `[${i + 1}/${selectedBatch.length}] ${cur.name}`;
          setVideoField({
            videoProgress: { pct: 0, label: activeBatchLabel },
          });

          try {
            const srtContent = await readTextFile(cur.srtPath);
            const res = await invoke<{ files: string[] }>("render_ambient_video", {
              pythonPath,
              mediaPath: cur.path,
              photoPath: chosenPhoto,
              srtContent,
              outDir,
              outName: stem,
              jobs,
              fontFamily: font,
              title: batchTitle,
              speaker,
              fps,
              cycleSecs,
              encoder,
              introCard,
              introCue,
            });
            doneCount++;
            batchCreated.push(...res.files);
            appendLog(`[วิดีโอชุด] ทำสำเร็จ: ${cur.name}`, "ok");
            if (notifySound && i < selectedBatch.length - 1) {
              playAlignNotificationSound(1);
            }
          } catch (e) {
            if (useAppStore.getState().videoStopRequested) break;
            errCount++;
            const msg = e instanceof Error ? e.message : String(e);
            appendLog(`[วิดีโอชุด] ไม่สำเร็จ: ${cur.name}: ${msg}`, "err");
          }
        }

        if (!useAppStore.getState().videoStopRequested) {
          setVideoField({
            videoProgress: { pct: 100, label: "เสร็จทั้งหมด" },
          });
          if (notifySound && doneCount > 0) {
            playAlignNotificationSound(2);
          }
          if (batchCreated.length > 0) {
            setCompletedFiles(batchCreated);
          }
          toast.ok(t("batchVideo.finished", { done: doneCount, error: errCount }));
        } else {
          toast.ok(t("toolbar.stopping"));
        }
      } else {
        let targetAudio = effectiveAudio;
        let srtContent = blocksToSrt(blocks);
        const origBase = outName.trim() || fileStem(effectiveAudio);
        const customTitle = (renderedTitle || title || "")
          .trim()
          .replace(/[\\/:*?"<>|]/g, "_");
        let finalOutName =
          customTitle && customTitle !== origBase
            ? `${customTitle} (${origBase})`
            : origBase;

        const tempCleanupPaths: string[] = [];
        try {
          if (selectedOnly && selectedBlockIds.length > 0) {
            setVideoField({
              videoProgress: {
                pct: 5,
                label: `กำลังตัดต่อเสียง ${selectedBlockIds.length} ท่อนที่เลือก…`,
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
              throw new Error("ไม่พบไฟล์เสียงที่รวมจากท่อนที่เลือก");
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
          }

          const jobs = buildJobs();
          appendLog(
            `กำลังเรนเดอร์วิดีโอ (${jobs.map((j) => j.mode).join(" + ")}, ฟอนต์ ${font}, ตัวเข้ารหัส ${encoder})…`,
            "run",
          );
          const res = await invoke<{ files: string[] }>("render_ambient_video", {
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
          });
          setVideoField({
            videoProgress: { pct: 100, label: "เสร็จเรียบร้อย" },
          });
          if (notifySound) {
            playAlignNotificationSound(1);
          }
          appendLog(
            `เรนเดอร์วิดีโอเสร็จแล้ว (${res.files.length} ไฟล์) บันทึกที่ ${outDir}`,
            "ok",
          );
          if (res.files.length > 0) {
            setCompletedFiles(res.files);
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
        appendLog(`เรนเดอร์วิดีโอไม่สำเร็จ: ${msg}`, "err");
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
      toast.err("กรุณาเลือกรูปภาพก่อนดูตัวอย่างการ์ดแรก");
      return;
    }
    setPreviewOpen(true);
    setPreviewRatio(ratio);
    setPreviewLoading(true);
    setPreviewError(null);
    const job =
      ratio === "16:9"
        ? {
            mode: "long",
            layout: layouts16x9.join(",") || "blend",
            theme: themes16x9.join(",") || "auto",
            ...style16x9,
          }
        : ratio === "1:1"
          ? {
              mode: "short",
              layout: layouts1x1.join(",") || "blend",
              theme: themes1x1.join(",") || "auto",
              ...style1x1,
            }
          : {
              mode: "vertical",
              layout: layouts9x16.join(",") || "blend",
              theme: themes9x16.join(",") || "auto",
              ...style9x16,
            };
    try {
      const dataUrl = await invoke<string>("preview_ambient_frame", {
        pythonPath,
        photoPath: effectivePhotos[0],
        job,
        fontFamily: font,
        title: renderedTitle || title || "ตัวอย่างชื่อตอน",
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
          <span>⚠️ ยังขาดข้อมูล: {missingItems.join(" • ")}</span>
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
            background: ytUploadedUrl
              ? "color-mix(in srgb, var(--ok) 14%, var(--bg-raised))"
              : "color-mix(in srgb, var(--accent) 14%, var(--bg-raised))",
            borderColor: ytUploadedUrl ? "var(--ok)" : "var(--accent)",
            color: "var(--text)",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {ytUploading ? (
              <Loader2 size={14} className="spin" />
            ) : ytUploadedUrl ? (
              <CheckCircle2 size={14} style={{ color: "var(--ok)" }} />
            ) : (
              <Upload size={14} />
            )}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {ytUploading
                ? `กำลังอัปโหลด YouTube (${ytProgress?.pct ?? 0}%): ${ytTitle}`
                : ytUploadedUrl
                  ? `อัปโหลด YouTube สำเร็จ: ${ytTitle}`
                  : `YouTube: ${ytTitle}`}
            </span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            {ytUploadedUrl && (
              <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
                <ExternalLink size={12} /> เปิดดูบน YouTube
              </button>
            )}
            <button type="button" onClick={() => setYtMinimized(false)}>
              แสดงหน้าต่าง
            </button>
            {ytUploading ? (
              <button
                type="button"
                className="danger"
                onClick={() => void youtubeCancelUpload()}
              >
                ยกเลิก
              </button>
            ) : (
              <button type="button" onClick={() => setYtUploadFile(null)}>
                ปิด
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
            <label className="step-title">1. ขนาดวิดีโอ</label>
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
              <label className="ambient-check-item" title="1920×1080 YouTube แนวนอน">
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
              <label className="ambient-check-item" title="1080×1920 TikTok / Shorts แนวตั้ง">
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
                <div className="ambient-subcard-head" style={{ marginBottom: 8 }}>
                  <label className="step-title">2. รูปแบบภาพและสี</label>
                  {enabledAspects.length > 1 && (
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
                </div>

                <div
                  className="ambient-checks-row"
                  style={{ marginBottom: 8, alignItems: "center", gap: 6 }}
                >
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
                          videoLayouts16x9: found.layouts16x9,
                          videoLayouts1x1: found.layouts1x1,
                          videoLayouts9x16: found.layouts9x16,
                          videoThemes16x9: found.themes16x9,
                          videoThemes1x1: found.themes1x1,
                          videoThemes9x16: found.themes9x16,
                          videoStyle16x9: found.style16x9,
                          videoStyle1x1: found.style1x1,
                          videoStyle9x16: found.style9x16,
                        });
                      }
                    }}
                    style={{ maxWidth: 200 }}
                  >
                    <option value="">— Preset สไตล์ช่อง ({presets.length}) —</option>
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
                      title="ลบ Preset ที่เลือก"
                    >
                      ลบ Preset
                    </button>
                  )}
                  {savingPreset ? (
                    <>
                      <input
                        type="text"
                        value={presetNameInput}
                        onChange={(e) => setPresetNameInput(e.target.value)}
                        placeholder="ชื่อ Preset เช่น ช่องหลัก"
                        style={{ maxWidth: 160 }}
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
                        บันทึก
                      </button>
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => {
                          setSavingPreset(false);
                          setPresetNameInput("");
                        }}
                      >
                        ยกเลิก
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setSavingPreset(true)}
                    >
                      บันทึก Preset
                    </button>
                  )}
                </div>

                {currentAspect === "16:9" && (
                  <AspectConfigCard
                    label="ตั้งค่าเฉพาะ 16:9 (แนวนอน)"
                    layoutsList={LAYOUTS_16X9}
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
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Record<string, AmbientStyleConfig> = {};
                            if (use1x1) patch.videoStyle1x1 = { ...style16x9 };
                            if (use9x16) patch.videoStyle9x16 = { ...style16x9 };
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}

                {currentAspect === "1:1" && (
                  <AspectConfigCard
                    label="ตั้งค่าเฉพาะ 1:1 (จัตุรัส)"
                    layoutsList={LAYOUTS_1X1}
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
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Record<string, AmbientStyleConfig> = {};
                            if (use16x9) patch.videoStyle16x9 = { ...style1x1 };
                            if (use9x16) patch.videoStyle9x16 = { ...style1x1 };
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}

                {currentAspect === "9:16" && (
                  <AspectConfigCard
                    label="ตั้งค่าเฉพาะ 9:16 (แนวตั้ง TikTok / Shorts)"
                    layoutsList={LAYOUTS_9X16}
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
                    onCopyStyleToOthers={
                      enabledAspects.length > 1
                        ? () => {
                            const patch: Record<string, AmbientStyleConfig> = {};
                            if (use16x9) patch.videoStyle16x9 = { ...style9x16 };
                            if (use1x1) patch.videoStyle1x1 = { ...style9x16 };
                            setVideoField(patch);
                          }
                        : undefined
                    }
                    disabled={running}
                  />
                )}

              {needsCycle && (
                <label className="step-inline">
                  <span>{t("ambient.cycleSecs")}</span>
                  <select
                    value={cycleSecs}
                    onChange={(e) =>
                      setVideoField({ videoCycleSecs: Number(e.target.value) })
                    }
                    disabled={running}
                  >
                    <option value={20}>20 วินาที</option>
                    <option value={30}>30 วินาที</option>
                    <option value={45}>45 วินาที</option>
                    <option value={60}>60 วินาที</option>
                    <option value={90}>90 วินาที</option>
                  </select>
                </label>
              )}
            </div>
            );
          })()}
        </div>

        <div className="video-col">
          <div className="ambient-step">
            <div className="ambient-subcard-head">
              <label className="step-title">3. ชื่อตอนและฟอนต์</label>
              <button
                type="button"
                disabled={running}
                onClick={() =>
                  setVideoField({
                    videoFont: "sarabun",
                    videoEncoder: "auto",
                    videoFps: 30,
                    videoTitle: effectiveAudio ? fileStem(effectiveAudio) : "",
                    videoOutName: effectiveAudio ? fileStem(effectiveAudio) : "",
                    videoSpeaker: "",
                  })
                }
              >
                <RotateCcw size={12} /> {t("ambient.resetStyle")}
              </button>
            </div>

            <label className="step-inline">
              <span>{t("ambient.fontLabel")}</span>
              <select
                value={font}
                onChange={(e) =>
                  setVideoField({ videoFont: e.target.value as AmbientFontId })
                }
                disabled={running}
              >
                <option value="sarabun">
                  Sarabun (อ่านง่าย สบายตา — ค่าตั้งต้น)
                </option>
                <option value="ibm-plex">
                  IBM Plex Sans Thai (ทันสมัย คมชัด)
                </option>
              </select>
            </label>

            <label
              className="step-inline"
              style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
            >
              <span>ชื่อตอน (ใช้แสดงบนวิดีโอ, ตั้งชื่อไฟล์ และชื่อคลิป YouTube):</span>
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
              <span>รูปแบบชื่อตอน:</span>
              <select
                value={titleMode}
                disabled={running}
                onChange={(e) =>
                  setVideoField({
                    videoTitleMode: e.target.value as TitleRuleMode,
                  })
                }
              >
                <option value="full">ใช้ชื่อเต็ม</option>
                <option value="strip-prefix">ตัดคำนำหน้าตอน (EP.01 / กัณฑ์ที่ ๓๐)</option>
                <option value="parentheses">ดึงเฉพาะข้อความในวงเล็บ ( ... )</option>
                <option value="strip-parentheses">ตัดข้อความในวงเล็บ ( ... ) ทิ้ง</option>
                <option value="after-delimiter">ตัดเอาข้อความหลังคำคั่นที่กำหนด</option>
              </select>
            </label>
            {titleMode === "after-delimiter" && (
              <label
                className="step-inline"
                style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
              >
                <span>คำคั่นสำหรับตัด (แสดงเฉพาะข้อความหลังคำนี้):</span>
                <input
                  type="text"
                  value={titleDelimiter}
                  onChange={(e) =>
                    setVideoField({ videoTitleDelimiter: e.target.value })
                  }
                  placeholder="ใส่คำคั่น เช่น - หรือ คาถา"
                  disabled={running}
                />
              </label>
            )}
            {renderedTitle && (titleMode !== "full" || renderedTitle !== title.trim()) && (
              <div className="muted" style={{ fontSize: 11.5 }}>
                ชื่อตอนที่จะแสดง: <strong>{renderedTitle}</strong>
              </div>
            )}
            <label
              className="step-inline"
              style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
            >
              <span>ชื่อผู้บรรยาย (ไม่บังคับ — เว้นว่างได้):</span>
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
                <span>แสดงการ์ดชื่อเรื่องใหญ่ก่อนเข้าเนื้อหา</span>
              </label>
              {introCard && (
                <label className="ambient-check-item">
                  <span className="muted">Transition เมื่อถึง</span>
                  <select
                    value={introCue}
                    disabled={running}
                    onChange={(e) =>
                      setVideoField({
                        videoIntroCue: Number(e.target.value) as 1 | 2 | 3,
                      })
                    }
                  >
                    <option value={1}>ประโยคที่ 1</option>
                    <option value={2}>ประโยคที่ 2</option>
                    <option value={3}>ประโยคที่ 3</option>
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
              4. บันทึกและสร้างวิดีโอ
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
                ต้องเลือกโฟลเดอร์บันทึกก่อนเริ่มเรนเดอร์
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
                  title="ใช้ชื่อเดียวกับชื่อตอน"
                >
                  ใช้ตามชื่อตอน
                </button>
              </div>
            ) : (
              <div
                className="muted"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  ชื่อไฟล์ที่จะบันทึก: <strong>{(outName || title || "output").trim()}.mp4</strong>
                </span>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setEditingOutName(true)}
                  style={{ flexShrink: 0 }}
                >
                  แก้ไขชื่อไฟล์
                </button>
              </div>
            )}
            <label className="ambient-check-item">
              <input
                type="checkbox"
                checked={notifySound}
                disabled={running}
                onChange={(e) =>
                  setVideoField({ videoNotifySound: e.target.checked })
                }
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
                  ทำวิดีโอเฉพาะท่อนที่ติ๊กเลือกไว้ ({selectedBlockIds.length} ท่อน)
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
                    title="สร้างภาพตัวอย่างเฟรมแรก (รูปโปรไฟล์ + ชื่อตอน + ฟอนต์ + สี) ภายใน ~1 วินาที"
                  >
                    {previewLoading ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Eye size={14} />
                    )}{" "}
                    ดูตัวอย่างการ์ดแรก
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
              ตั้งค่าระบบเรนเดอร์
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
                  <span>ตัวเข้ารหัส (Encoder):</span>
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
                <Eye size={16} /> ตัวอย่างการ์ดแรก ({previewRatio})
              </span>
              <span style={{ display: "inline-flex", gap: 4 }}>
                {(["16:9", "1:1", "9:16"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={previewRatio === r ? "primary" : ""}
                    disabled={previewLoading}
                    onClick={() => void runPreviewFrame(r)}
                    style={{ fontSize: 12, padding: "3px 8px" }}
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
                  <Loader2 size={18} className="spin" /> กำลังสร้างภาพตัวอย่างเฟรมแรก…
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
              <span className="muted" style={{ fontSize: 12 }}>
                {introCard ? "โหมดการ์ดชื่อเรื่อง (Intro Card)" : "โหมดหน้าเนื้อหา (เฟรมแรก)"}
              </span>
              <span className="spacer" />
              <button type="button" onClick={() => setPreviewOpen(false)}>
                ปิด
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
              สร้างวิดีโอเสร็จเรียบร้อยแล้ว!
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
                  <span style={{ flex: 1, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={file}>
                    {file.split(/[\\/]/).pop()}
                  </span>
                  {uploaded && (
                    <button
                      type="button"
                      onClick={() => void openUrl(uploaded.url)}
                      title={`อัปโหลดแล้ว: ${uploaded.url}`}
                      style={{
                        fontSize: 11,
                        padding: "2px 6px",
                        borderColor: "var(--ok)",
                        color: "var(--ok)",
                      }}
                    >
                      ✓ อัปโหลดแล้ว
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openYouTubeModal(file)}
                    title="อัปโหลดวิดีโอนี้ขึ้น YouTube"
                  >
                    <Upload size={13} /> YouTube
                  </button>
                  <button
                    type="button"
                    onClick={() => void openTikTokHelper(file)}
                    title="เปิด TikTok Studio + โฟลเดอร์ + คัดลอกแคปชัน"
                  >
                    <Share2 size={13} /> TikTok
                  </button>
                  <button
                    type="button"
                    onClick={() => void revealItemInDir(file)}
                  >
                    <FolderOpen size={13} /> โฟลเดอร์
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
                <div style={{ fontSize: 12, fontWeight: 600 }}>
                  อัปโหลดทั้งหมดเข้าคิว YouTube ({completedFiles.length} ไฟล์)
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <label style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span>ตั้งเวลาเริ่ม (ไม่บังคับ):</span>
                    <input
                      type="datetime-local"
                      value={batchScheduleStart}
                      onChange={(e) => setBatchScheduleStart(e.target.value)}
                    />
                  </label>
                  {batchScheduleStart && (
                    <label style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <span>ห่างกัน</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={batchScheduleDays}
                        onChange={(e) => setBatchScheduleDays(Math.max(1, Number(e.target.value) || 1))}
                        style={{ width: 52 }}
                      />
                      <span>วัน/ตอน</span>
                    </label>
                  )}
                  <button
                    type="button"
                    className="primary"
                    onClick={enqueueAllCompletedYouTube}
                    style={{ marginLeft: "auto" }}
                  >
                    <Upload size={13} /> ส่งทั้งหมดเข้าคิว YouTube
                  </button>
                </div>
              </div>
            )}
            <div className="modal-actions" style={{ marginTop: 14 }}>
              {ytQueueItems.length > 0 && (
                <span className="muted" style={{ fontSize: 11.5 }}>
                  คิว YouTube: {ytQueueItems.filter((it) => it.status === "done").length}/{ytQueueItems.length}
                </span>
              )}
              <span className="spacer" />
              <button type="button" onClick={() => setCompletedFiles([])}>
                ปิด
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
              <Upload size={16} /> อัปโหลดขึ้น YouTube
            </h2>
            {ytConnectedChannel === "" && (
              <div className="video-missing-banner" style={{ margin: "8px 0 0" }}>
                <span>⚠️ ยังไม่ได้เชื่อมต่อบัญชี YouTube — กรุณาไปที่ ตั้งค่า (⚙) → ตั้งค่าขั้นสูง → ข้อ 5</span>
              </div>
            )}
            {ytConnectedChannel && (
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                ช่องที่เชื่อมต่อ: <strong>{ytConnectedChannel}</strong>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              <div className="muted" style={{ fontSize: 12 }}>
                ไฟล์: <strong>{ytUploadFile.split(/[\\/]/).pop()}</strong>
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
                    <span>⚠️ ไฟล์นี้เคยอัปโหลดขึ้น YouTube แล้ว (กันอัปโหลดซ้ำ)</span>
                    <button type="button" onClick={() => void openUrl(prev.url)}>
                      <ExternalLink size={12} /> ดูคลิปเดิม
                    </button>
                  </div>
                );
              })()}
              <label>
                <span>ชื่อวิดีโอ (Title)</span>
                <input
                  type="text"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                  disabled={ytUploading}
                />
              </label>
              <label>
                <span>คำอธิบาย (Description)</span>
                <textarea
                  rows={3}
                  value={ytDesc}
                  onChange={(e) => setYtDesc(e.target.value)}
                  disabled={ytUploading}
                />
              </label>
              <div className="align-grid">
                <label>
                  <span>แท็ก (คั่นด้วยลูกน้ำ ,)</span>
                  <input
                    type="text"
                    value={ytTags}
                    onChange={(e) => setYtTags(e.target.value)}
                    disabled={ytUploading}
                  />
                </label>
                <label>
                  <span>ความเป็นส่วนตัว</span>
                  <select
                    value={ytPrivacy}
                    onChange={(e) =>
                      setYtPrivacy(e.target.value as "private" | "unlisted" | "public")
                    }
                    disabled={ytUploading}
                  >
                    <option value="private">Private (ส่วนตัว)</option>
                    <option value="unlisted">Unlisted (มีลิงก์ดูได้)</option>
                    <option value="public">Public (สาธารณะ)</option>
                  </select>
                </label>
              </div>
              <div className="align-grid">
                <label>
                  <span>หมวดหมู่ (Category)</span>
                  <select
                    value={ytCategory}
                    onChange={(e) => setYtCategory(e.target.value)}
                    disabled={ytUploading}
                  >
                    <option value="22">บุคคลและบล็อก (People & Blogs)</option>
                    <option value="27">การศึกษา (Education)</option>
                    <option value="29">องค์กรไม่แสวงหากำไร (Nonprofits)</option>
                    <option value="24">บันเทิง (Entertainment)</option>
                  </select>
                </label>
                <div className="muted" style={{ fontSize: 11.5, alignSelf: "end", paddingBottom: 6 }}>
                  ภาษา: <strong>ไทย (th)</strong> · Made for Kids: <strong>ไม่ใช่</strong>
                </div>
              </div>
              <label>
                <span>เพิ่มเข้า Playlist (ไม่บังคับ)</span>
                <select
                  value={ytPlaylistId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setYtPlaylistId(val);
                    try {
                      localStorage.setItem("srt-editor.yt-last-playlist", val);
                    } catch {
                      // ignore
                    }
                  }}
                  disabled={ytUploading}
                >
                  <option value="">— ไม่เพิ่มเข้า Playlist —</option>
                  {ytPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>ตั้งเวลาเผยแพร่ (Schedule — ไม่บังคับ)</span>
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
                  onChange={(e) => setYtAutoThumbnail(e.target.checked)}
                />
                <span>ตั้งภาพปก (Thumbnail) อัตโนมัติจากฉากแรกของวิดีโอ</span>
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
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--ok)", background: "var(--bg-raised)" }}>
                  <CheckCircle2 size={15} style={{ color: "var(--ok)" }} />
                  <span style={{ flex: 1, fontSize: 12.5 }}>{ytUploadedUrl}</span>
                  <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
                    <ExternalLink size={13} /> เปิดดูบน YouTube
                  </button>
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                onClick={() => setYtMinimized(true)}
                title="ซ่อนหน้าต่างนี้และทำงานอื่นต่อระหว่างอัปโหลด"
              >
                ทำงานเบื้องหลัง
              </button>
              <span className="spacer" />
              {ytUploading ? (
                <button
                  type="button"
                  className="danger"
                  onClick={() => void youtubeCancelUpload()}
                >
                  <Square size={13} /> ยกเลิกการอัปโหลด
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setYtUploadFile(null)}
                >
                  ปิด
                </button>
              )}
              <button
                type="button"
                disabled={ytUploading || !ytTitle.trim()}
                onClick={enqueueSingleYouTubeUpload}
                title="ส่งเข้าคิวทำงานเบื้องหลังและกลับไปจัดการไฟล์อื่นต่อได้ทันที"
              >
                ส่งเข้าคิว (เบื้องหลัง)
              </button>
              <button
                type="button"
                className="primary"
                disabled={ytUploading || !ytTitle.trim()}
                onClick={() => void runYouTubeUpload()}
              >
                {ytUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                {ytUploading ? "กำลังอัปโหลด…" : "เริ่มอัปโหลด"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
