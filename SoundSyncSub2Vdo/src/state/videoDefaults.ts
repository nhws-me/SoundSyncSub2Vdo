import {
  DEFAULT_LONG_STYLE,
  DEFAULT_SHORT_STYLE,
  type AmbientFontId,
  type AmbientStyleConfig,
} from "../lib/ambient/types";
import { DEFAULT_LAYOUTS_BY_ASPECT } from "../lib/ambient/layouts";
import {
  defaultSubtitleConfigForAspect,
  type SubtitleDisplayConfig,
} from "../lib/ambient/subtitleMode";
import {
  loadPerAspectIntroCoverPrefs,
  type IntroCoverConfig,
} from "../lib/ambient/coverIntro";
import {
  loadBatchSaveCoversPref,
  type BatchVideoItem,
} from "../lib/ambient/batch";
import type { TitleRuleMode } from "../lib/ambient/title";

export interface VideoSliceState {
  videoAudioPath: string;
  videoPhotoPath: string;
  videoPhotoPaths: string[];
  videoUse16x9: boolean;
  videoUse1x1: boolean;
  videoUse9x16: boolean;
  videoLayouts16x9: string[];
  videoLayouts1x1: string[];
  videoLayouts9x16: string[];
  videoThemes16x9: string[];
  videoThemes1x1: string[];
  videoThemes9x16: string[];
  videoStyle16x9: AmbientStyleConfig;
  videoStyle1x1: AmbientStyleConfig;
  videoStyle9x16: AmbientStyleConfig;
  videoSubtitle16x9: SubtitleDisplayConfig;
  videoSubtitle1x1: SubtitleDisplayConfig;
  videoSubtitle9x16: SubtitleDisplayConfig;
  videoIntroCard: boolean;
  videoIntroCue: 1 | 2 | 3;
  videoIntroCover16x9: IntroCoverConfig;
  videoIntroCover1x1: IntroCoverConfig;
  videoIntroCover9x16: IntroCoverConfig;
  videoCoverPhoto16x9: string;
  videoCoverPhoto1x1: string;
  videoCoverPhoto9x16: string;
  videoTitleOverride16x9: string;
  videoTitleOverride1x1: string;
  videoTitleOverride9x16: string;
  videoFont: AmbientFontId;
  videoCycleSecs: number;
  videoEncoder: "auto" | "nvenc" | "cpu";
  videoTitle: string;
  videoSpeaker: string;
  videoOutDir: string;
  videoOutName: string;
  videoStripEpisodePrefix: boolean;
  videoTitleMode: TitleRuleMode;
  videoTitleDelimiter: string;
  videoNotifySound: boolean;
  videoFps: number;
  videoRunning: boolean;
  videoStopping: boolean;
  videoStopRequested: boolean;
  videoProgress: { pct: number; label: string } | null;
  videoBatchItems: BatchVideoItem[];
  videoBatchDialogOpen: boolean;
  videoBatchSaveCovers: boolean;
}

const initialIntroCover = loadPerAspectIntroCoverPrefs();

export const INITIAL_VIDEO_STATE: VideoSliceState = {
  videoAudioPath: "",
  videoPhotoPath: "",
  videoPhotoPaths: [],
  videoUse16x9: true,
  videoUse1x1: true,
  videoUse9x16: true,
  videoLayouts16x9: [...DEFAULT_LAYOUTS_BY_ASPECT["16:9"]],
  videoLayouts1x1: [...DEFAULT_LAYOUTS_BY_ASPECT["1:1"]],
  videoLayouts9x16: [...DEFAULT_LAYOUTS_BY_ASPECT["9:16"]],
  videoThemes16x9: ["procedural"],
  videoThemes1x1: ["procedural"],
  videoThemes9x16: ["procedural"],
  videoStyle16x9: DEFAULT_LONG_STYLE,
  videoStyle1x1: DEFAULT_SHORT_STYLE,
  videoStyle9x16: DEFAULT_SHORT_STYLE,
  videoSubtitle16x9: defaultSubtitleConfigForAspect("16:9"),
  videoSubtitle1x1: defaultSubtitleConfigForAspect("1:1"),
  videoSubtitle9x16: defaultSubtitleConfigForAspect("9:16"),
  videoIntroCard: true,
  videoIntroCue: 1,
  videoIntroCover16x9: initialIntroCover["16:9"],
  videoIntroCover1x1: initialIntroCover["1:1"],
  videoIntroCover9x16: initialIntroCover["9:16"],
  videoCoverPhoto16x9: "",
  videoCoverPhoto1x1: "",
  videoCoverPhoto9x16: "",
  videoTitleOverride16x9: "",
  videoTitleOverride1x1: "",
  videoTitleOverride9x16: "",
  videoFont: "sarabun",
  videoCycleSecs: 45,
  videoEncoder: "auto",
  videoTitle: "",
  videoSpeaker: "",
  videoOutDir: "",
  videoOutName: "",
  videoStripEpisodePrefix: false,
  videoTitleMode: "full",
  videoTitleDelimiter: "",
  videoNotifySound: true,
  videoFps: 30,
  videoRunning: false,
  videoStopping: false,
  videoStopRequested: false,
  videoProgress: null,
  videoBatchItems: [],
  videoBatchDialogOpen: false,
  videoBatchSaveCovers: loadBatchSaveCoversPref(),
};
