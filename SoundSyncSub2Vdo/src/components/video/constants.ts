import { STORAGE_KEYS } from "../../lib/storage/migrate";
import {
  normalizeLayoutsForAspect,
  type CardLayoutId,
  type FullBgLayoutId,
} from "../../lib/ambient/layouts";
import {
  normalizeSubtitleConfig,
  type SubtitleDisplayConfig,
  type SubtitleDisplayMode,
} from "../../lib/ambient/subtitleMode";
import type { AmbientFontId, AmbientStyleConfig } from "../../lib/ambient/types";

export const PHOTO_EXT = ["jpg", "jpeg", "png", "webp"];
export const VIDEO_PRESETS_KEY = STORAGE_KEYS.VIDEO_STYLE_PRESETS;

export type VideoStylePreset = {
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

export function loadVideoPresets(): VideoStylePreset[] {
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

export function saveVideoPresets(presets: VideoStylePreset[]) {
  try {
    localStorage.setItem(VIDEO_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors
  }
}

export const THEME_LABELS_TH: Record<string, string> = {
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

export const THEME_LABELS_EN: Record<string, string> = {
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

export const CARD_SUBTYPE_LABEL_KEYS: Record<
  CardLayoutId,
  "video.layoutCardLeft" | "video.layoutCardRight" | "video.layoutCardTop" | "video.layoutMiniTop"
> = {
  "card-left": "video.layoutCardLeft",
  "card-right": "video.layoutCardRight",
  "card-top": "video.layoutCardTop",
  "mini-top": "video.layoutMiniTop",
};

export const FULL_BG_LABEL_KEYS: Record<
  FullBgLayoutId,
  "video.layoutFullBgClear" | "video.layoutFullBgBlur"
> = {
  "full-bg": "video.layoutFullBgClear",
  "full-bg-blur": "video.layoutFullBgBlur",
};
