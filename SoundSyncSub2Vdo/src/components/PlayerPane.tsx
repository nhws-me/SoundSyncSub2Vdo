/**
 * Media player pane.
 * Note: Always pick `<audio>` for audio-only media and `<video>` for video —
 * WKWebView renders nothing for a `<video controls>` pointed at a WAV/audio file.
 */
import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { findActiveBlock } from "../lib/blocks/active";
import type { SubtitleBlock } from "../lib/blocks/types";
import {
  PLAYBACK_RATES,
  getPlaybackRate,
  registerMedia,
  seekBy,
  seekTo,
  setPlaybackRate,
  togglePlay,
} from "../lib/player";
import {
  FastForward,
  LocateFixed,
  Pause,
  Play,
  Repeat,
  Rewind,
  Volume2,
  VolumeX,
} from "lucide-react";
import { CaptionPreview } from "./CaptionPreview";

/** Seconds → `m:ss` (or `h:mm:ss`), the compact form transport bars use. */
function fmtClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

interface PlayerPaneProps {
  followPlayhead?: boolean;
  onToggleFollowPlayhead?: () => void;
}

/** Video/audio player with transport controls and subtitle overlay. */
export function PlayerPane({
  followPlayhead,
  onToggleFollowPlayhead,
}: PlayerPaneProps = {}) {
  const {
    mediaUrl,
    mediaKind,
    blocks,
    currentTime,
    setCurrentTime,
    settings,
  } = useAppStore();
  const t = useT();
  const workspaceTab = useAppStore((s) => s.workspaceTab);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const activeBlock = findActiveBlock(blocks, currentTime);
  // One line per ticked language, in the order they were ticked. Languages the
  // active block has no translation for are skipped rather than left blank.
  const overlayLines = settings.overlayLanguages
    .map((lang) => ({
      lang,
      text: activeBlock?.translations?.[lang]?.trim() ?? "",
    }))
    .filter((line) => line.text !== "");

  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const [rate, setRate] = useState(getPlaybackRate());
  const [loop, setLoop] = useState(false);
  // Transport state mirrored off the media element for the custom controls —
  // the native overlay is off so captions preview on a clean picture.
  const [paused, setPaused] = useState(true);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  /** Block to loop: the last one the playhead was inside. */
  const loopTarget = useRef<SubtitleBlock | null>(null);
  if (activeBlock) loopTarget.current = activeBlock;

  // Register the media element for getMedia()/seekTo()/togglePlay(), keep the
  // transport bar in sync, and track currentTime per frame for the subtitle
  // overlay and Follow Playhead.
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !mediaUrl) return;

    registerMedia(el);
    setPaused(el.paused);
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    setMuted(el.muted);

    let frame = 0;
    const tick = () => {
      setCurrentTime(el.currentTime);
      frame = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPaused(false);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPaused(true);
      cancelAnimationFrame(frame);
    };
    const onTime = () => setCurrentTime(el.currentTime);
    const onDuration = () =>
      setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onVolume = () => setMuted(el.muted);

    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onPause);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("seeked", onTime);
    el.addEventListener("loadedmetadata", onDuration);
    el.addEventListener("durationchange", onDuration);
    el.addEventListener("volumechange", onVolume);

    if (!el.paused) {
      frame = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onPause);
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("seeked", onTime);
      el.removeEventListener("loadedmetadata", onDuration);
      el.removeEventListener("durationchange", onDuration);
      el.removeEventListener("volumechange", onVolume);
      registerMedia(null);
    };
  }, [mediaUrl, mediaKind, setCurrentTime]);

  // Loop the block the playhead was last inside: once the time passes its end,
  // jump back to its start. Gaps between blocks still belong to the last block.
  useEffect(() => {
    if (!loop) return;
    const target = loopTarget.current;
    if (target && currentTime > target.end) seekTo(target.start);
  }, [loop, currentTime]);

  // Keyboard transport: space toggles playback, arrows nudge the playhead
  // (Shift for bigger steps). Typing in a field must keep its keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.tagName === "BUTTON" ||
          el.isContentEditable)
      ) {
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBy(e.shiftKey ? -5 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBy(e.shiftKey ? 5 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!mediaUrl) {
    return (
      <div className="player-pane empty">{t("player.empty")}</div>
    );
  }

  return (
    <div className="player-pane">
      {mediaKind === "audio" ? (
        <audio
          ref={mediaRef as React.RefObject<HTMLAudioElement>}
          src={mediaUrl}
          controls
          className="media audio-only"
        />
      ) : (
        <div className="media-frame" ref={frameRef}>
          {/* No native controls: their dark gradient sat over the picture and
              fought the caption preview. The transport bar below replaces them. */}
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            src={mediaUrl}
            className="media"
            onClick={togglePlay}
          />
          {workspaceTab === "video" ? (
            <CaptionPreview container={frameRef} />
          ) : (
            activeBlock && (
              <div className="subtitle-overlay">
                <span>{activeBlock.text}</span>
                {overlayLines.map((line) => (
                  <span key={line.lang} className="translated">
                    {line.text}
                  </span>
                ))}
              </div>
            )
          )}
        </div>
      )}
      <div className="transport">
        {mediaKind !== "audio" && (
          <>
            <button
              className="icon-only"
              onClick={() => seekBy(-5)}
              title={t("player.back5")}
              aria-label={t("player.back5")}
            >
              <Rewind size={14} />
            </button>
            <button
              className="icon-only transport-play"
              onClick={togglePlay}
              title={paused ? t("player.play") : t("player.pause")}
              aria-label={paused ? t("player.play") : t("player.pause")}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
            </button>
            <button
              className="icon-only"
              onClick={() => seekBy(5)}
              title={t("player.fwd5")}
              aria-label={t("player.fwd5")}
            >
              <FastForward size={14} />
            </button>
            <span className="transport-time">{fmtClock(currentTime)}</span>
            <input
              className="transport-seek"
              type="range"
              min={0}
              max={Math.max(duration, 0.01)}
              step={0.01}
              value={Math.min(currentTime, duration || Infinity)}
              aria-label={t("player.seek")}
              onChange={(e) => seekTo(Number(e.target.value))}
            />
            <span className="transport-time">{fmtClock(duration)}</span>
            <button
              className="icon-only"
              onClick={() => {
                const el = mediaRef.current;
                if (el) el.muted = !el.muted;
              }}
              title={muted ? t("player.unmute") : t("player.mute")}
              aria-label={muted ? t("player.unmute") : t("player.mute")}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </>
        )}
        <select
          className="rate-select"
          value={rate}
          title={t("player.speed")}
          aria-label={t("player.speed")}
          onChange={(e) => {
            const next = Number(e.target.value);
            setRate(next);
            setPlaybackRate(next);
          }}
        >
          {PLAYBACK_RATES.map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
        <button
          className={loop ? "icon-only loop-on" : "icon-only"}
          onClick={() => setLoop((v) => !v)}
          title={t("player.loopHint")}
          aria-label={t("player.loopHint")}
          aria-pressed={loop}
        >
          <Repeat size={13} />
        </button>
        {onToggleFollowPlayhead && (
          <button
            type="button"
            className={followPlayhead ? "follow-playhead-btn loop-on" : "follow-playhead-btn"}
            onClick={onToggleFollowPlayhead}
            title={t("player.followPlayheadHint")}
            aria-label={t("player.followPlayhead")}
            aria-pressed={followPlayhead}
          >
            <LocateFixed size={12} />
            <span>{t("player.followPlayhead")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
