"""Full-frame Cover Intro mode resolution, rendering, and body photo selection."""

import io
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image, ImageFilter, ImageFont, ImageOps

from .text import draw_lines_rgba, make_qt_font, measure_text_width, wrap_text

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
    has_dedicated_cover: bool = False,
) -> Tuple[List[Path], List[Path]]:
    """
    Choose (body_photos, bg_photos) for post-intro body slots.

    - When a dedicated cover photo was explicitly picked (`has_dedicated_cover=True`),
      `photos_list` contains pure body photos so all of them remain in the body pool.
    - When intro uses full-frame cover (from shared pool) and len(photos) > 1, keep
      photos[0] intro-only across all body layouts (full-bg, card, blend).
    - When only 1 photo is selected, reuse it for the body.
    - Otherwise preserve classic behavior (exclude cover only on full-bg layouts).
    """
    if has_dedicated_cover:
        return photos_list, photos_list
    if is_full_cover_intro and len(photos_list) > 1:
        rest = photos_list[1:]
        return rest, rest
    bg_photos = (
        photos_list[1:]
        if (intro_card and len(photos_list) > 1 and has_full_bg)
        else photos_list
    )
    return photos_list, bg_photos


def fit_title_lines(
    title: str,
    font_path: str,
    max_w: int,
    avail_h: int,
    start_px: int,
    min_px: int,
    line_height_mult: float = 1.35,
    max_auto_lines: int = 3,
    min_manual_px: int = 28,
    fixed_px: Optional[int] = None,
) -> Tuple[List[str], int, int]:
    """
    Fit title text into (max_w, avail_h) returning (lines, chosen_px, line_step).

    - When `fixed_px` is explicitly provided, force that exact font size (40–180 px)
      and wrap overflowing lines instead of shrinking, while preserving manual `\\n` breaks.
    - When `fixed_px` is None and the user explicitly entered line breaks (`\\n`), first
      shrink the font size down to `min_manual_px` so every manual line fits without
      unexpected mid-line wrapping (supporting >3 lines). Only fall back to `wrap_text`
      if a manual line still overflows `max_w` or total height at `min_manual_px`.
    - When `fixed_px` is None and the title has no manual line breaks, preserve the
      classic auto-wrap fitting loop (shrinking until lines <= max_auto_lines and height <= avail_h).
    """
    clean = (title or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not clean:
        base_px = max(40, min(180, int(fixed_px))) if (fixed_px is not None and fixed_px > 0) else start_px
        step = int(round(base_px * line_height_mult))
        return [], base_px, step

    raw_lines = [ln.strip() for ln in clean.split("\n")]
    # Drop leading/trailing blank lines while preserving intentional inner lines
    while raw_lines and not raw_lines[0]:
        raw_lines.pop(0)
    while raw_lines and not raw_lines[-1]:
        raw_lines.pop()

    if fixed_px is not None and fixed_px > 0:
        px = max(40, min(180, int(fixed_px)))
        pil_font = ImageFont.truetype(font_path, px)
        qfont = make_qt_font(font_path, px)
        wrapped = wrap_text("\n".join(raw_lines), pil_font, max_w, qfont=qfont)
        step = int(round(px * line_height_mult))
        return wrapped, px, step

    has_manual_breaks = len(raw_lines) > 1
    if has_manual_breaks:
        floor_px = min(min_px, min_manual_px)
        px = start_px
        while px >= floor_px:
            pil_font = ImageFont.truetype(font_path, px)
            qfont = make_qt_font(font_path, px)
            step = int(round(px * line_height_mult))
            all_fit_w = all(
                measure_text_width(ln, pil_font, qfont) <= max_w
                for ln in raw_lines
                if ln
            )
            if all_fit_w and len(raw_lines) * step <= avail_h:
                return raw_lines, px, step
            px -= 4

        # Fallback: wrap overly long manual lines while still allowing >3 lines
        px = min_px
        last_lines = raw_lines
        last_px = floor_px
        last_step = int(round(floor_px * line_height_mult))
        while px >= floor_px:
            pil_font = ImageFont.truetype(font_path, px)
            qfont = make_qt_font(font_path, px)
            wrapped = wrap_text("\n".join(raw_lines), pil_font, max_w, qfont=qfont)
            step = int(round(px * line_height_mult))
            last_lines, last_px, last_step = wrapped, px, step
            if len(wrapped) * step <= avail_h:
                return wrapped, px, step
            px -= 4
        return last_lines, last_px, last_step

    # Single-line input: auto-wrap with classic max_auto_lines cap
    px = start_px
    fallback_lines = [clean]
    fallback_px = min_px
    fallback_step = int(round(min_px * line_height_mult))
    while px >= min_px:
        pil_font = ImageFont.truetype(font_path, px)
        qfont = make_qt_font(font_path, px)
        lines = wrap_text(clean, pil_font, max_w, qfont=qfont)
        step = int(round(px * line_height_mult))
        fallback_lines, fallback_px, fallback_step = lines, px, step
        if len(lines) * step <= avail_h and len(lines) <= max_auto_lines:
            return lines, px, step
        px -= 6
    return fallback_lines, fallback_px, fallback_step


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
    title_font_size: Optional[int] = None,
    speaker_font_size: Optional[int] = None,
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

    chosen_px = (
        max(40, min(180, int(title_font_size)))
        if (title_font_size is not None and title_font_size > 0)
        else intro_t_px
    )
    t_lines: List[str] = []
    t_step = int(round(chosen_px * 1.35))
    if clean_title:
        t_lines, chosen_px, t_step = fit_title_lines(
            clean_title,
            font_path,
            max_w,
            avail_h,
            start_px=intro_t_px,
            min_px=min_t_px,
            line_height_mult=1.35,
            max_auto_lines=3,
            fixed_px=title_font_size,
        )

    s_px = (
        max(20, min(110, int(speaker_font_size)))
        if (speaker_font_size is not None and speaker_font_size > 0)
        else max(24, int(round(chosen_px * 0.58)))
    )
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


def save_cover_image(
    img: Image.Image,
    out_path: Path,
    max_bytes: int = 2 * 1024 * 1024,
    start_quality: int = 92,
    min_quality: int = 60,
) -> Path:
    """
    Save a rendered cover/preview frame to disk.

    - For `.jpg` / `.jpeg`, encodes high-quality JPEG starting at `start_quality` (92)
      and steps quality down automatically if needed to stay within `max_bytes` (2 MB).
    - For other extensions (e.g. `.png`), saves lossless PNG.
    """
    out_path.parent.mkdir(parents=True, exist_ok=True)
    suffix = out_path.suffix.lower()
    if suffix in {".jpg", ".jpeg"}:
        rgb = img.convert("RGB") if img.mode != "RGB" else img
        quality = max(min_quality, min(95, int(start_quality)))
        data = b""
        while True:
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=quality, optimize=True, progressive=True)
            data = buf.getvalue()
            if len(data) <= max_bytes or quality <= min_quality:
                break
            quality = max(min_quality, quality - 4)
        out_path.write_bytes(data)
        return out_path
    img.save(out_path, format="PNG")
    return out_path
