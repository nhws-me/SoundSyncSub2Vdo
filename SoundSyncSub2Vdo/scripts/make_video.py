#!/usr/bin/env python3
"""
LuangPu-style Ambient Lyrics Video Generator (dhamma-player Edition)
Ports the visual engine of dhamma-player (https://luangpu.vercel.app/) to MP4:
- IBM Plex Sans Thai / Sarabun typography
- Moving 6-orb Fluid Canvas background (exact FLUID_ORBS_CONFIG + 14 THEMES or auto-from-photo)
- Ambient diffusion vignette + subtle film grain
- Portrait with elliptical radial mask + luminosity blend + contrast-110
- Apple Music / Spicy Lyrics synced scrolling + active line scale & karaoke sweep
- 16:9 (1920x1080), 1:1 (1080x1080), and 9:16 (1080x1920)
- No bottom player UI
"""

import argparse
import random
import re
import sys
from pathlib import Path
from typing import List, Optional

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

# Disable these to roll back T-079 without undoing the T-078 photo timing change.
RANDOMIZE_TRANSITION_LAYOUTS = True
RANDOMIZE_TRANSITION_MOTION = True
RANDOMIZE_PHOTO_SEQUENCE = True
RANDOMIZE_THEME_TIMING = True
RANDOM_THEME_INTERVAL_MIN_SECS = 30.0
RANDOM_THEME_INTERVAL_MAX_SECS = 60.0

from video_render.backdrop import AnimatedBackdrop
from video_render.cinema import CinemaSubtitleRenderer
from video_render.cover_intro import (
    build_full_cover_frame,
    does_photo_match_aspect,
    fit_title_lines,
    resolve_intro_layout,
    save_cover_image,
    select_body_photos,
)
from video_render.lyrics_compositor import (
    LyricsBlockPage,
    LyricsBlockRenderer,
    apply_karaoke_sweep,
    composite_lyrics,
    composite_lyrics_arr,
    composite_lyrics_gpu,
    compute_timeline_state,
    ease_out_cubic,
    group_cues_into_blocks,
    resolve_subtitle_mode,
    resolve_text_align,
)
from video_render.lyrics_layout import RenderedCueLayout, build_cue_layouts
from video_render.pipeline import generate_video
from video_render.runtime import (
    HAS_CUDA_TORCH,
    HAS_PYQT6,
    SCRIPT_DIR,
    gpu_rgb_to_yuv420p_bytes,
    has_nvenc,
)
from video_render.text import (
    Cue,
    batch_tokenize_thai,
    draw_lines_rgba,
    find_thai_font,
    get_audio_metadata,
    make_qt_font,
    measure_text_width,
    parse_hex_rgb,
    parse_srt,
    split_thai_clusters,
    tokenize_thai_words,
    wrap_text,
)
from video_render.themes import (
    FLUID_ORBS_CONFIG,
    THEMES,
    _theme_cycle_indices,
    build_photo_cycle_sequence,
    build_theme_cycle_starts,
    extract_theme_from_photo,
    generate_procedural_palette,
    order_photos_for_video,
    order_transition_layouts,
    random_transition_motion,
    resolve_theme,
    theme_at_time,
    transition_motion_shift,
)
from video_render.transitions import is_full_bg_layout, layout_geometry, make_rounded_card

__all__ = [
    "RANDOMIZE_TRANSITION_LAYOUTS",
    "RANDOMIZE_TRANSITION_MOTION",
    "RANDOMIZE_PHOTO_SEQUENCE",
    "RANDOMIZE_THEME_TIMING",
    "RANDOM_THEME_INTERVAL_MIN_SECS",
    "RANDOM_THEME_INTERVAL_MAX_SECS",
    "HAS_CUDA_TORCH",
    "HAS_PYQT6",
    "SCRIPT_DIR",
    "THEMES",
    "FLUID_ORBS_CONFIG",
    "Cue",
    "RenderedCueLayout",
    "LyricsBlockPage",
    "LyricsBlockRenderer",
    "group_cues_into_blocks",
    "AnimatedBackdrop",
    "CinemaSubtitleRenderer",
    "does_photo_match_aspect",
    "fit_title_lines",
    "resolve_intro_layout",
    "select_body_photos",
    "build_full_cover_frame",
    "save_cover_image",
    "parse_srt",
    "get_audio_metadata",
    "find_thai_font",
    "parse_hex_rgb",
    "draw_lines_rgba",
    "make_qt_font",
    "measure_text_width",
    "split_thai_clusters",
    "batch_tokenize_thai",
    "tokenize_thai_words",
    "wrap_text",
    "extract_theme_from_photo",
    "generate_procedural_palette",
    "resolve_theme",
    "build_theme_cycle_starts",
    "order_transition_layouts",
    "transition_motion_shift",
    "random_transition_motion",
    "order_photos_for_video",
    "build_photo_cycle_sequence",
    "_theme_cycle_indices",
    "theme_at_time",
    "is_full_bg_layout",
    "make_rounded_card",
    "layout_geometry",
    "build_cue_layouts",
    "ease_out_cubic",
    "compute_timeline_state",
    "apply_karaoke_sweep",
    "composite_lyrics_gpu",
    "composite_lyrics_arr",
    "composite_lyrics",
    "resolve_subtitle_mode",
    "resolve_text_align",
    "has_nvenc",
    "gpu_rgb_to_yuv420p_bytes",
    "generate_video",
    "sanitize_filename_stem",
    "unique_output_path",
    "main",
]


def sanitize_filename_stem(name: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name).strip().rstrip(".")
    return cleaned or "output"


def unique_output_path(path: Path) -> Path:
    if not path.exists():
        return path
    stem = path.stem
    suffix = path.suffix
    parent = path.parent
    idx = 1
    while True:
        candidate = parent / f"{stem}_{idx}{suffix}"
        if not candidate.exists():
            print(f"[rename] พบไฟล์ชื่อซ้ำ '{path.name}' — บันทึกเป็น '{candidate.name}' แทน", flush=True)
            return candidate
        idx += 1


def main():
    parser = argparse.ArgumentParser(description="Generate dhamma-player style ambient lyrics video")
    parser.add_argument("--audio", required=False, help="Path to audio file (.mp3, .wav, .m4a)")
    parser.add_argument("--photo", help="Path to photo (if omitted, picks randomly from 02_luangpu_photos)")
    parser.add_argument("--srt", help="Path to .srt file (if omitted, matches audio stem in 03_srt_sub)")
    parser.add_argument("--out-dir", default=str(SCRIPT_DIR / "04_vdo_outputs"))
    parser.add_argument("--mode", choices=["long", "short", "vertical", "both"], default="both")
    parser.add_argument("--preview-frame", default="", help="Render only the first frame (intro card / layout) to this PNG path and exit")
    parser.add_argument(
        "--theme",
        default="auto",
        help="auto (from photo), random, or one of: " + ", ".join(THEMES.keys()),
    )
    parser.add_argument("--font", help="Path to .ttf font file")
    parser.add_argument("--font-family", default="sarabun", choices=["sarabun", "ibm-plex", "duangkaew"])
    parser.add_argument("--font-size", type=int, help="Override font size in px (default: 72)")
    parser.add_argument(
        "--layout",
        default="blend",
        help="Visual layout or comma-separated list of layouts",
    )
    parser.add_argument(
        "--subtitle-mode",
        default="lyrics",
        help="Subtitle display mode: lyrics, lyrics-line, lyrics-block, subtitle-static, or subtitle-wave",
    )
    parser.add_argument(
        "--text-align",
        default="",
        choices=["", "left", "center", "right"],
        help="Text alignment: left, center, or right (default: left for 16:9 lyrics, center otherwise)",
    )
    parser.add_argument(
        "--lyrics-block-backdrop",
        action="store_true",
        help="Render a dark translucent rounded backdrop pill behind text in lyrics-block mode",
    )
    parser.add_argument("--active-color", default="#ffffff")
    parser.add_argument("--active-opacity", type=float, default=0.72)
    parser.add_argument("--inactive-color", default="#605e60")
    parser.add_argument("--inactive-opacity", type=float, default=0.78)
    parser.add_argument("--portrait-opacity", type=float, default=None)
    parser.add_argument("--title", help="Episode title shown on card layouts (default: audio title/filename)")
    parser.add_argument("--speaker", help="Speaker name shown on card layouts (default: audio artist)")
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--cycle-secs", type=float, default=45.0, help="Seconds per theme/layout cycle")
    parser.add_argument("--encoder", choices=["auto", "nvenc", "cpu"], default="auto")
    parser.add_argument("--out-name", default="", help="Custom output filename stem (without extension)")
    parser.add_argument("--suffix", default="", help="Optional filename suffix (e.g. _v3)")
    parser.add_argument("--intro-card", action="store_true", help="Show centered intro title card before target cue, then morph into content layout")
    parser.add_argument("--intro-cue", type=int, default=1, choices=[1, 2, 3], help="Cue number (1, 2, or 3) to transition from intro card into content")
    parser.add_argument("--intro-cover-mode", default="auto", choices=["auto", "card", "full"], help="Cover intro style: auto (full-frame if ratio matches within 5%), card, or full")
    parser.add_argument("--intro-title-pos", default="bottom", choices=["top", "center", "bottom"], help="Title + speaker position on full-frame cover intro")
    parser.add_argument("--no-intro-scrim", action="store_true", help="Disable gradient scrim behind text on full-frame cover intro")
    parser.add_argument("--intro-hide-title", action="store_true", help="Hide title and speaker on full-frame cover intro (for pre-lettered covers)")
    parser.add_argument("--intro-title-size", type=int, default=None, help="Explicit intro cover title font size in px (40-180)")
    parser.add_argument("--intro-speaker-size", type=int, default=None, help="Explicit intro cover speaker font size in px (20-110)")
    parser.add_argument("--intro-photo", default="", help="Dedicated cover photo used only for the intro card/cover (body keeps using --photo)")
    parser.add_argument("--prev-photo-order", default="", help="Pipe-separated photo names/paths from the previous render to avoid repeating the same shuffle")
    args = parser.parse_args()

    if not args.preview_frame and not args.audio:
        parser.error("--audio is required unless --preview-frame is specified")

    base_dir = SCRIPT_DIR

    if args.photo:
        base_photo_paths = [Path(p.strip()) for p in args.photo.split("|") if p.strip()]
        photo_path = base_photo_paths[0]
    else:
        photos = sorted(
            p for p in (base_dir / "02_luangpu_photos").iterdir()
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        )
        if not photos:
            raise FileNotFoundError("No photos found in 02_luangpu_photos")
        photo_path = random.choice(photos)
        base_photo_paths = [photo_path]
    prev_photo_order: Optional[List[str]] = (
        [p.strip() for p in args.prev_photo_order.split("|") if p.strip()]
        if args.prev_photo_order
        else None
    )
    photo_paths = order_photos_for_video(base_photo_paths, previous_order=prev_photo_order)
    photo_path = photo_paths[0]

    font_path = find_thai_font(args.font, args.font_family)

    intro_photo_path: Optional[Path] = (
        Path(args.intro_photo.strip()) if args.intro_photo and args.intro_photo.strip() else None
    )

    if args.preview_frame:
        preview_mode = "long" if args.mode == "both" else args.mode
        parts = [p.strip() for p in args.layout.split(",") if p.strip()]
        base_layout = parts[0] if parts else "blend"
        if base_layout in ("cycle", "card"):
            base_layout = "card-left" if preview_mode == "long" else "card-top"
        width, height, _, _, _, _, _ = layout_geometry(
            preview_mode,
            base_layout,
        )
        preview_photo = (
            intro_photo_path
            if (args.intro_card and intro_photo_path is not None)
            else photo_path
        )
        preview_layout = (
            resolve_intro_layout(args.intro_cover_mode, preview_photo, width, height)
            if args.intro_card
            else base_layout
        )
        theme = resolve_theme(args.theme, preview_photo)
        bd = AnimatedBackdrop(
            width,
            height,
            preview_photo,
            mode=preview_mode,
            theme=theme,
            layout=preview_layout,
            title=args.title or "",
            speaker=(args.speaker or "").strip(),
            font_path=font_path,
            portrait_opacity=args.portrait_opacity,
            intro_title_pos=args.intro_title_pos,
            intro_scrim=not args.no_intro_scrim,
            intro_hide_title=args.intro_hide_title,
            intro_title_size=args.intro_title_size,
            intro_speaker_size=args.intro_speaker_size,
        )
        img = bd.render_bg(0.0, cycle_secs=args.cycle_secs)
        out_p = Path(args.preview_frame)
        save_cover_image(img, out_p)
        print(f"PREVIEW_SAVED:{out_p}", flush=True)
        return

    audio_path = Path(args.audio)

    if args.srt:
        srt_path = Path(args.srt)
    else:
        srt_path = base_dir / "03_srt_sub" / f"{audio_path.stem}.srt"
        if not srt_path.exists():
            raise FileNotFoundError(f"Matching SRT not found: {srt_path}")

    out_dir = Path(args.out_dir)

    out_stem = sanitize_filename_stem(args.out_name.strip() or audio_path.stem)
    modes = ["long", "short"] if args.mode == "both" else [args.mode]
    for mode_idx, m in enumerate(modes):
        if mode_idx > 0:
            photo_paths = order_photos_for_video(base_photo_paths, previous_order=prev_photo_order)
            photo_path = photo_paths[0]
        prev_photo_order = [str(p) for p in photo_paths]
        aspect = {"long": "16x9", "short": "1x1", "vertical": "9x16"}[m]
        out_path = unique_output_path(out_dir / f"{out_stem}{args.suffix}_{aspect}.mp4")
        generate_video(
            audio_path=audio_path,
            photo_path=photo_path,
            srt_path=srt_path,
            output_path=out_path,
            mode=m,
            theme_name=args.theme,
            font_path=font_path,
            font_size=args.font_size,
            layout=args.layout,
            title=args.title,
            speaker=args.speaker,
            fps=args.fps,
            cycle_secs=args.cycle_secs,
            encoder=args.encoder,
            active_color=args.active_color,
            active_opacity=args.active_opacity,
            inactive_color=args.inactive_color,
            inactive_opacity=args.inactive_opacity,
            portrait_opacity=args.portrait_opacity,
            intro_card=args.intro_card,
            intro_cue=args.intro_cue,
            intro_cover_mode=args.intro_cover_mode,
            intro_title_pos=args.intro_title_pos,
            intro_scrim=not args.no_intro_scrim,
            intro_hide_title=args.intro_hide_title,
            intro_title_size=args.intro_title_size,
            intro_speaker_size=args.intro_speaker_size,
            intro_photo_path=intro_photo_path,
            photo_paths=photo_paths,
            subtitle_mode=args.subtitle_mode,
            text_align=args.text_align,
            lyrics_block_backdrop=args.lyrics_block_backdrop,
        )


if __name__ == "__main__":
    main()
