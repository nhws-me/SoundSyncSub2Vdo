import type { useAppStore } from "../../state/store";
import { resolveJobCoverPhoto } from "../../lib/ambient/coverIntro";
import type { AspectRatioKey } from "../../lib/ambient/layouts";
import { resolveEngineSubtitleArgs } from "../../lib/ambient/subtitleMode";
import { resolveAspectEpisodeTitle } from "../../lib/ambient/title";

type VideoStoreState = ReturnType<typeof useAppStore.getState>;

export function buildAspectJobFromState(
  state: VideoStoreState,
  ratio: AspectRatioKey,
  effectivePhotos: string[],
  renderedTitle: string,
  fallbackDefaults = false,
  overrideBaseTitle?: string,
) {
  const subArgs = resolveEngineSubtitleArgs(
    ratio === "16:9"
      ? state.videoSubtitle16x9
      : ratio === "1:1"
        ? state.videoSubtitle1x1
        : state.videoSubtitle9x16,
  );
  const mode =
    ratio === "16:9" ? "long" : ratio === "1:1" ? "short" : "vertical";
  const layouts =
    ratio === "16:9"
      ? state.videoLayouts16x9
      : ratio === "1:1"
        ? state.videoLayouts1x1
        : state.videoLayouts9x16;
  const themes =
    ratio === "16:9"
      ? state.videoThemes16x9
      : ratio === "1:1"
        ? state.videoThemes1x1
        : state.videoThemes9x16;
  const style =
    ratio === "16:9"
      ? state.videoStyle16x9
      : ratio === "1:1"
        ? state.videoStyle1x1
        : state.videoStyle9x16;
  const introCover =
    ratio === "16:9"
      ? state.videoIntroCover16x9
      : ratio === "1:1"
        ? state.videoIntroCover1x1
        : state.videoIntroCover9x16;
  const aspectCoverPhoto =
    ratio === "16:9"
      ? state.videoCoverPhoto16x9
      : ratio === "1:1"
        ? state.videoCoverPhoto1x1
        : state.videoCoverPhoto9x16;
  const aspectTitleOverride =
    ratio === "16:9"
      ? state.videoTitleOverride16x9
      : ratio === "1:1"
        ? state.videoTitleOverride1x1
        : state.videoTitleOverride9x16;
  const { coverPhoto, isDedicatedCover } = resolveJobCoverPhoto(
    aspectCoverPhoto,
    effectivePhotos,
  );
  const jobTitle =
    overrideBaseTitle !== undefined
      ? overrideBaseTitle
      : resolveAspectEpisodeTitle(renderedTitle, aspectTitleOverride);
  return {
    mode,
    layout: layouts.join(",") || (fallbackDefaults ? "blend" : ""),
    theme: themes.join(",") || (fallbackDefaults ? "auto" : ""),
    subtitleMode: subArgs.subtitleMode,
    textAlign: subArgs.textAlign,
    ...(subArgs.subtitleMode === "lyrics-block"
      ? { lyricsBlockBackdrop: subArgs.blockBackdrop }
      : {}),
    ...(subArgs.fontSize !== null ? { fontSize: subArgs.fontSize } : {}),
    ...style,
    ...(jobTitle ? { title: jobTitle } : {}),
    ...(isDedicatedCover && coverPhoto ? { introPhoto: coverPhoto } : {}),
    introCoverMode: introCover.coverMode,
    introTitlePos: introCover.titlePos,
    introScrim: introCover.scrim,
    introHideTitle: introCover.hideTitle,
    ...(introCover.titleFontSize !== null
      ? { introTitleSize: introCover.titleFontSize }
      : {}),
    ...(introCover.speakerFontSize !== null
      ? { introSpeakerSize: introCover.speakerFontSize }
      : {}),
  };
}

export function getAspectCoverPhoto(
  state: VideoStoreState,
  ratio: AspectRatioKey,
): string {
  return ratio === "16:9"
    ? state.videoCoverPhoto16x9
    : ratio === "1:1"
      ? state.videoCoverPhoto1x1
      : state.videoCoverPhoto9x16;
}
