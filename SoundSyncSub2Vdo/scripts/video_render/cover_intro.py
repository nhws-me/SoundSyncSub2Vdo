"""Full-frame Cover Intro mode resolution, rendering, and body photo selection."""

from pathlib import Path
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageFilter, ImageFont, ImageOps

from .text import draw_lines_rgba, make_qt_font, wrap_text

COVER_ASPECT_TOLERANCE = 0.05
VALID_COVER_MODES = ("auto", "card", "full")
VALID_TITLE_POSITIONS = ("top", "center", "bottom")


def normalize_cover_mode(mode: str) -> str:
    m = (mode or "auto").strip().lower()
    return m if m in VALID_COVER_MODES else "auto"


def normalize_title_pos(pos: str) -> str:
    p = (pos or "bottom").strip().lower()
    return p if p in VALID_TITLE_POSITIONS else "bottom"


def does_photo_match_aspect(
    photo_w: int,
    photo_h: int,
    target_w: int,
    target_h: int,
    tolerance: float = COVER_ASPECT_TOLERANCE,
) -> bool:
    """Return True when photo aspect ratio matches target video aspect ratio within ±tolerance."""
    if photo_w <= 0 or photo_h <= 0 or target_w <= 0 or target_h <= 0:
        return False
    photo_ratio = photo_w / photo_h
    target_ratio = target_w / target_h
    return abs(photo_ratio - target_ratio) / target_ratio <= tolerance


def get_photo_dimensions(photo_path: Path) -> Tuple[int, int]:
    """Read visual (width, height) of an image, accounting for EXIF orientation."""
    with Image.open(photo_path) as raw:
        oriented = ImageOps.exif_transpose(raw)
        return oriented.size


def resolve_intro_layout(
    cover_mode: str,
    photo_path: Path,
    target_w: int,
    target_h: int,
    tolerance: float = COVER_ASPECT_TOLERANCE,
) -> str:
    """Resolve whether the intro should render as 'intro-full' or classic 'intro-card'."""
    mode = normalize_cover_mode(cover_mode)
    if mode == "full":
        return "intro-full"
    if mode == "card":
        return "intro-card"
    try:
        pw, ph = get_photo_dimensions(photo_path)
    except Exception:
        return "intro-card"
    if does_photo_match_aspect(pw, ph, target_w, target_h, tolerance=tolerance):
        return "intro-full"
    return "intro-card"


def select_body_photos(
    photos_list: List[Path],
    intro_card: bool,
    is_full_cover_intro: bool,
    has_full_bg: bool,
) -> Tuple[List[Path], List[Path]]:
    """
    Choose (body_photos, bg_photos) for post-intro body slots.

    - When intro uses full-frame cover and len(photos) > 1, keep photos[0] intro-only
      across all body layouts (full-bg, card, blend).
    - When only 1 photo is selected, reuse it for the body.
    - Otherwise preserve classic behavior (exclude cover only on full-bg layouts).
    """
    if is_full_cover_intro and len(photos_list) > 1:
        rest = photos_list[1:]
        return rest, rest
    bg_photos = (
        photos_list[1:]
        if (intro_card and len(photos_list) > 1 and has_full_bg)
        else photos_list
    )
    return photos_list, bg_photos


def _build_gradient_scrim(
    width: int,
    height: int,
    pos: str,
    text_top: int,
    text_bottom: int,
) -> Image.Image:
    """Build a smooth black gradient scrim RGBA image behind the cover text."""
    y = np.arange(height, dtype=np.float32)
    alpha = np.zeros(height, dtype=np.float32)

    if pos == "top":
        fade_end = min(float(height), float(text_bottom) + height * 0.16)
        if fade_end > 0:
            t = np.clip(1.0 - y / fade_end, 0.0, 1.0)
            alpha = (t * t * (3.0 - 2.0 * t)) * 0.78
    elif pos == "center":
        center_y = (text_top + text_bottom) * 0.5
        half_band = max(height * 0.14, (text_bottom - text_top) * 0.5 + height * 0.12)
        dist = np.abs(y - center_y) / max(1.0, half_band)
        t = np.clip(1.0 - dist, 0.0, 1.0)
        alpha = (t * t * (3.0 - 2.0 * t)) * 0.65
    else:  # bottom
        fade_start = max(0.0, float(text_top) - height * 0.16)
        span = max(1.0, float(height) - fade_start)
        t = np.clip((y - fade_start) / span, 0.0, 1.0)
        alpha = (t * t * (3.0 - 2.0 * t)) * 0.78

    scrim_arr = np.zeros((height, width, 4), dtype=np.uint8)
    scrim_arr[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)[:, None]
    return Image.fromarray(scrim_arr, mode="RGBA")


def build_full_cover_frame(
    width: int,
    height: int,
    photo_path: Path,
    mode: str,
    title: str = "",
    speaker: str = "",
    font_path: str = "",
    title_pos: str = "bottom",
    scrim: bool = True,
    hide_title: bool = False,
) -> np.ndarray:
    """Render a full-frame cover intro image (RGB float32 array)."""
    with Image.open(photo_path) as raw:
        oriented = ImageOps.exif_transpose(raw).convert("RGB")
    bg_img = ImageOps.fit(
        oriented,
        (width, height),
        method=Image.Resampling.LANCZOS,
        centering=(0.5, 0.5),
    )

    clean_title = (title or "").strip()
    clean_speaker = (speaker or "").strip()
    if hide_title or (not clean_title and not clean_speaker) or not font_path:
        return np.asarray(bg_img, dtype=np.float32)

    pos = normalize_title_pos(title_pos)
    canvas = bg_img.convert("RGBA")

    if mode == "long":
        max_w = int(width * 0.86)
        intro_t_px, min_t_px = 108, 52
        avail_h = int(height * 0.42)
    elif mode == "vertical":
        max_w = int(width * 0.88)
        intro_t_px, min_t_px = 96, 48
        avail_h = int(height * 0.34)
    else:  # short (1:1)
        max_w = int(width * 0.88)
        intro_t_px, min_t_px = 88, 46
        avail_h = int(height * 0.42)

    chosen_px = intro_t_px
    t_lines: List[str] = []
    t_step = int(round(chosen_px * 1.35))
    if clean_title:
        t_lines = [clean_title]
        while chosen_px >= min_t_px:
            it_font = ImageFont.truetype(font_path, chosen_px)
            it_qfont = make_qt_font(font_path, chosen_px)
            lines = wrap_text(clean_title, it_font, max_w, qfont=it_qfont)
            step = int(round(chosen_px * 1.35))
            if len(lines) * step <= avail_h and len(lines) <= 3:
                t_lines = lines
                t_step = step
                break
            chosen_px -= 6
        else:
            t_step = int(round(chosen_px * 1.35))

    s_px = max(24, int(round(chosen_px * 0.58)))
    s_step = int(round(s_px * 1.35))
    s_lines: List[str] = []
    if clean_speaker:
        is_font = ImageFont.truetype(font_path, s_px)
        is_qfont = make_qt_font(font_path, s_px)
        s_lines = wrap_text(clean_speaker, is_font, max_w, qfont=is_qfont)

    title_h = len(t_lines) * t_step if t_lines else 0
    speaker_h = len(s_lines) * s_step if s_lines else 0
    gap = 18 if (t_lines and s_lines) else 0
    total_text_h = title_h + gap + speaker_h

    if pos == "top":
        start_y = int(height * 0.08)
    elif pos == "center":
        start_y = max(int(height * 0.08), (height - total_text_h) // 2)
    else:  # bottom
        start_y = max(int(height * 0.08), height - int(height * 0.09) - total_text_h)

    if scrim:
        scrim_img = _build_gradient_scrim(
            width, height, pos, start_y, start_y + total_text_h
        )
        canvas.alpha_composite(scrim_img)

    text_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    center_x = width // 2
    cur_y = start_y
    if t_lines:
        t_img = draw_lines_rgba(
            width, height, t_lines, (width - max_w) // 2, cur_y, t_step,
            font_path, chosen_px, (255, 255, 255, 252), center_x=center_x,
        )
        text_layer.alpha_composite(t_img)
        cur_y += title_h + gap
    if s_lines:
        s_img = draw_lines_rgba(
            width, height, s_lines, (width - max_w) // 2, cur_y, s_step,
            font_path, s_px, (255, 255, 255, 220), center_x=center_x,
        )
        text_layer.alpha_composite(s_img)

    # Always keep a subtle drop shadow behind cover text for readability
    shadow_alpha = text_layer.getchannel("A").point(lambda a: int(a * 0.68))
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    shadow_fill = Image.new("RGBA", (width, height), (0, 0, 0, 255))
    shadow_fill.putalpha(shadow_alpha)
    shadow.alpha_composite(shadow_fill, dest=(0, 4))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=9))

    canvas.alpha_composite(shadow)
    canvas.alpha_composite(text_layer)
    return np.asarray(canvas.convert("RGB"), dtype=np.float32)
