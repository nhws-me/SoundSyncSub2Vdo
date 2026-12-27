"""Animated 6-orb fluid backdrop and portrait/card overlay renderer."""

import math
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageFont, ImageOps

from .runtime import (
    F,
    HAS_CUDA_TORCH,
    _get_shared_gpu_grids,
    _get_shared_grids,
    torch,
)
from .cover_intro import build_full_cover_frame, fit_title_lines
from .text import draw_lines_rgba, make_qt_font, wrap_text
from .themes import FLUID_ORBS_CONFIG, theme_at_time
from .transitions import is_full_bg_layout, make_rounded_card


class AnimatedBackdrop:
    """
    Renders dhamma-player's moving 6-orb fluid canvas + ambient diffusion + film grain
    + either dissolved-edge luminosity portrait ('blend') or Spicy-Lyrics rounded card.
    """

    def __init__(
        self,
        width: int,
        height: int,
        photo_path: Path,
        mode: str,
        theme: dict,
        layout: str = "blend",
        title: str = "",
        speaker: str = "",
        font_path: str = "",
        portrait_opacity: Optional[float] = None,
        intro_title_pos: str = "bottom",
        intro_scrim: bool = True,
        intro_hide_title: bool = False,
        intro_title_size: Optional[int] = None,
        intro_speaker_size: Optional[int] = None,
    ):
        self.width = width
        self.height = height
        self.theme = theme
        self.layout = layout

        # Low-res grid (1/8 resolution) for ultra-fast smooth fluid orbs (~2ms/frame)
        self.lw = max(120, width // 8)
        self.lh = max(120, height // 8)
        self.max_dim = max(self.lw, self.lh)
        self.yy, self.xx, self.vig_mul, self.grain = _get_shared_grids(
            width, height, self.lw, self.lh
        )

        # Card overlay (for card-left, card-right, mini-top, card-top)
        self.card_overlay: Optional[Image.Image] = None
        self.card_img: Optional[Image.Image] = None
        self.card_pad: int = 24
        self.text_overlay: Optional[Image.Image] = None
        self.text_anchor: Tuple[int, int] = (0, 0)
        self.photo_rect: Tuple[int, int, int, int] = (0, 0, width, height)
        self.card_pos: Tuple[int, int] = (0, 0)
        self.full_bg_arr: Optional[np.ndarray] = None
        self.full_bg_t = None

        if is_full_bg_layout(layout):
            bg_img = ImageOps.fit(
                Image.open(photo_path).convert("RGB"),
                (width, height),
                method=Image.Resampling.LANCZOS,
                centering=(0.5, 0.0),
            )
            if layout == "full-bg-blur":
                blur_radius = max(4.0, min(width, height) * 0.007)
                bg_img = bg_img.filter(ImageFilter.GaussianBlur(radius=blur_radius))
                bg_img = ImageEnhance.Brightness(bg_img).enhance(0.85)
            self.full_bg_arr = np.asarray(bg_img, dtype=np.float32)
            self.card_bbox = None
            self.card_rgb = None
            self.card_alpha = None
        elif layout == "intro-full":
            self.full_bg_arr = build_full_cover_frame(
                width, height, photo_path, mode=mode,
                title=title, speaker=speaker, font_path=font_path,
                title_pos=intro_title_pos, scrim=intro_scrim,
                hide_title=intro_hide_title,
                title_font_size=intro_title_size,
                speaker_font_size=intro_speaker_size,
            )
            self.card_bbox = None
            self.card_rgb = None
            self.card_alpha = None
        elif layout == "blend":
            portrait_rgba = Image.open(photo_path).convert("RGBA")
            portrait = ImageEnhance.Contrast(portrait_rgba.convert("RGB")).enhance(1.10)
            portrait_a = portrait_rgba.getchannel("A")
            if mode == "long":
                target_h = int(height * 0.94)
                scale = target_h / portrait.height
                target_w = int(portrait.width * scale)
                max_w = int(width * 0.48)
                if target_w > max_w:
                    scale = max_w / portrait.width
                    target_w = max_w
                    target_h = int(portrait.height * scale)
                self.px = int(width * 0.24 - target_w / 2)
                self.py = int(height * 0.50 - target_h / 2)
                opacity = portrait_opacity if portrait_opacity is not None else 0.85
            elif mode == "vertical":
                target_h = int(height * 0.42)
                scale = target_h / portrait.height
                target_w = int(portrait.width * scale)
                max_w = int(width * 0.90)
                if target_w > max_w:
                    scale = max_w / portrait.width
                    target_w = max_w
                    target_h = int(portrait.height * scale)
                self.px = int(width * 0.50 - target_w / 2)
                self.py = int(height * 0.03)
                opacity = portrait_opacity if portrait_opacity is not None else 0.82
            else:
                target_h = int(height * 0.56)
                scale = target_h / portrait.height
                target_w = int(portrait.width * scale)
                max_w = int(width * 0.90)
                if target_w > max_w:
                    scale = max_w / portrait.width
                    target_w = max_w
                    target_h = int(portrait.height * scale)
                self.px = int(width * 0.50 - target_w / 2)
                self.py = int(height * 0.01)
                opacity = portrait_opacity if portrait_opacity is not None else 0.82

            portrait = portrait.resize((target_w, target_h), Image.Resampling.LANCZOS)
            portrait_a = portrait_a.resize((target_w, target_h), Image.Resampling.LANCZOS)
            self.pw, self.ph = target_w, target_h
            self.photo_rect = (self.px, self.py, self.pw, self.ph)
            self.text_anchor = (self.px + self.pw // 2, self.py + self.ph // 2)

            pyy, pxx = np.mgrid[0:target_h, 0:target_w].astype(np.float32)
            nx = (pxx - target_w * 0.5) / (target_w * 0.46)
            ny = (pyy - target_h * 0.46) / (target_h * 0.46)
            r = np.sqrt(nx ** 2 + ny ** 2)
            t_edge = np.clip((0.96 - r) / 0.82, 0.0, 1.0)
            alpha = (t_edge * t_edge * (3.0 - 2.0 * t_edge)) ** 1.5
            png_a = np.asarray(portrait_a, dtype=np.float32) / 255.0
            self.p_alpha = (alpha * png_a * opacity)[..., None].astype(np.float32)

            p_arr = np.asarray(portrait, dtype=np.float32)
            self.p_luma = (0.299 * p_arr[..., 0] + 0.587 * p_arr[..., 1] + 0.114 * p_arr[..., 2])[..., None]
        else:
            # Build static RGBA overlay containing rounded photo card + title + speaker
            overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            text_overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            t_px = 34 if mode == "long" else 30
            s_px = max(18, int(round(t_px * 0.70)))
            t_font = ImageFont.truetype(font_path, t_px)
            s_font = ImageFont.truetype(font_path, s_px)
            t_qfont = make_qt_font(font_path, t_px)
            s_qfont = make_qt_font(font_path, s_px)
            t_step = int(round(t_px * 1.38))
            s_step = int(round(s_px * 1.38))

            def _render_meta_text(tx: int, ty: int, max_w: int, center: Optional[int] = None) -> None:
                cur_y = ty
                if title:
                    t_lines = wrap_text(title, t_font, max_w, qfont=t_qfont)
                    t_img = draw_lines_rgba(
                        width, height, t_lines, tx, cur_y, t_step,
                        font_path, t_px, (255, 255, 255, 245), center_x=center,
                    )
                    text_overlay.alpha_composite(t_img)
                    cur_y += len(t_lines) * t_step + 10
                if speaker:
                    s_lines = wrap_text(speaker, s_font, max_w, qfont=s_qfont)
                    s_img = draw_lines_rgba(
                        width, height, s_lines, tx, cur_y, s_step,
                        font_path, s_px, (255, 255, 255, 175), center_x=center,
                    )
                    text_overlay.alpha_composite(s_img)

            if layout == "intro-card":
                if mode == "long":
                    card_size = int(height * 0.52)
                    cx = (width - card_size) // 2
                    cy = int(height * 0.09)
                    max_w = int(width * 0.90)
                    intro_t_px = 120
                    min_t_px = 56
                elif mode == "vertical":
                    card_size = int(width * 0.68)
                    cx = (width - card_size) // 2
                    cy = int(height * 0.16)
                    max_w = int(width * 0.92)
                    intro_t_px = 104
                    min_t_px = 52
                else:  # short (1:1)
                    card_size = int(height * 0.52)
                    cx = (width - card_size) // 2
                    cy = int(height * 0.07)
                    max_w = int(width * 0.92)
                    intro_t_px = 96
                    min_t_px = 48

                card_img = make_rounded_card(photo_path, card_size, radius=26)
                pad = 24
                overlay.alpha_composite(card_img, dest=(cx - pad, cy - pad))

                center_x = width // 2
                ty = cy + card_size + (44 if mode == "long" else 68 if mode == "vertical" else 48)
                self.text_anchor = (center_x, ty)
                avail_h = max(120, height - ty - 36)

                chosen_px = (
                    max(40, min(180, int(intro_title_size)))
                    if (intro_title_size is not None and intro_title_size > 0)
                    else intro_t_px
                )
                if title:
                    chosen_lines, chosen_px, step = fit_title_lines(
                        title,
                        font_path,
                        max_w,
                        avail_h,
                        start_px=intro_t_px,
                        min_px=min_t_px,
                        line_height_mult=1.38,
                        max_auto_lines=3,
                        fixed_px=intro_title_size,
                    )
                    t_img = draw_lines_rgba(
                        width, height, chosen_lines, (width - max_w) // 2, ty, step,
                        font_path, chosen_px, (255, 255, 255, 250), center_x=center_x,
                    )
                    text_overlay.alpha_composite(t_img)
                    ty += len(chosen_lines) * step + 32

                intro_s_px = (
                    max(20, min(110, int(intro_speaker_size)))
                    if (intro_speaker_size is not None and intro_speaker_size > 0)
                    else max(20, int(round(chosen_px * 0.70)))
                )
                intro_s_step = int(round(intro_s_px * 1.38))
                if speaker and ty + intro_s_step < height - 16:
                    is_font = ImageFont.truetype(font_path, intro_s_px)
                    is_qfont = make_qt_font(font_path, intro_s_px)
                    s_lines = wrap_text(speaker, is_font, max_w, qfont=is_qfont)
                    s_img = draw_lines_rgba(
                        width, height, s_lines, (width - max_w) // 2, ty, intro_s_step,
                        font_path, intro_s_px, (255, 255, 255, 185), center_x=center_x,
                    )
                    text_overlay.alpha_composite(s_img)
            elif layout in ("card-left", "card-right"):
                card_size = int(height * 0.52)
                card_img = make_rounded_card(photo_path, card_size, radius=22)
                pad = 24
                cx = int(width * 0.23 - card_size / 2) if layout == "card-left" else int(width * 0.77 - card_size / 2)
                cy = int(height * 0.42 - card_size / 2)
                overlay.alpha_composite(card_img, dest=(cx - pad, cy - pad))

                center_x = cx + card_size // 2
                ty = cy + card_size + 26
                self.text_anchor = (center_x, ty)
                max_w = int(width * 0.38)
                _render_meta_text(center_x - max_w // 2, ty, max_w, center=center_x)
            elif layout == "mini-top":
                card_size = 152 if mode == "long" else 132
                card_img = make_rounded_card(photo_path, card_size, radius=18 if mode == "long" else 16)
                pad = 24
                cx = int(width * 0.06) if mode == "long" else 54
                cy = 52 if mode == "long" else 48
                overlay.alpha_composite(card_img, dest=(cx - pad, cy - pad))
                tx = cx + card_size + (32 if mode == "long" else 28)
                ty = cy + (26 if mode == "long" else 16)
                self.text_anchor = (tx, ty)
                max_w = max(200, (int(width * 0.94) if mode == "long" else width - 48) - tx)
                _render_meta_text(tx, ty, max_w)
            elif layout == "card-top":
                if mode == "vertical":
                    card_size = 520
                    card_img = make_rounded_card(photo_path, card_size, radius=24)
                    pad = 24
                    cx = (width - card_size) // 2
                    cy = int(height * 0.05)
                    overlay.alpha_composite(card_img, dest=(cx - pad, cy - pad))
                    center_x = width // 2
                    ty = cy + card_size + 24
                    self.text_anchor = (center_x, ty)
                    max_w = int(width * 0.88)
                    _render_meta_text(center_x - max_w // 2, ty, max_w, center=center_x)
                else:
                    card_size = 380 if mode == "long" else 420
                    card_img = make_rounded_card(photo_path, card_size, radius=22)
                    pad = 24
                    cx = int(width * 0.06) if mode == "long" else 54
                    cy = 44 if mode == "long" else 48
                    overlay.alpha_composite(card_img, dest=(cx - pad, cy - pad))
                    tx = cx + card_size + (40 if mode == "long" else 36)
                    max_w = max(200, (int(width * 0.94) if mode == "long" else width - 48) - tx)
                    t_lines = wrap_text(title, t_font, max_w, qfont=t_qfont) if title else []
                    s_lines = wrap_text(speaker, s_font, max_w, qfont=s_qfont) if speaker else []
                    total_h = len(t_lines) * t_step + (10 + len(s_lines) * s_step if s_lines else 0)
                    ty = max(cy + 12, cy + card_size - total_h - 12)
                    self.text_anchor = (tx, ty)
                    _render_meta_text(tx, ty, max_w)

            if layout != "none":
                overlay.alpha_composite(text_overlay)
                self.card_img = card_img
                self.card_pad = pad
                self.text_overlay = text_overlay
                self.photo_rect = (cx, cy, card_size, card_size)

            self.card_overlay = overlay
            ov_arr = np.asarray(overlay, dtype=np.float32)
            nz_y, nz_x = np.where(ov_arr[..., 3] > 0.5)
            if len(nz_y) > 0:
                y1, y2 = int(nz_y.min()), int(nz_y.max()) + 1
                x1, x2 = int(nz_x.min()), int(nz_x.max()) + 1
                self.card_bbox: Optional[Tuple[int, int, int, int]] = (x1, y1, x2, y2)
                self.card_rgb = ov_arr[y1:y2, x1:x2, :3].copy()
                self.card_alpha = (ov_arr[y1:y2, x1:x2, 3:4] / 255.0).copy()
            else:
                self.card_bbox = None
                self.card_rgb = None
                self.card_alpha = None

        self.gpu_ready = False
        self._gpu_overlay_loaded = False
        self.p_luma_t = None
        self.p_alpha_t = None
        self.full_bg_t = None
        self.card_rgb_t = None
        self.card_alpha_t = None
        if HAS_CUDA_TORCH and torch is not None:
            try:
                self.xx_t, self.yy_t, self.vig_mul_t, self.grain_t = _get_shared_gpu_grids(
                    width, height, self.lw, self.lh
                )
                self.gpu_ready = True
            except Exception:
                self.gpu_ready = False

    def ensure_gpu_overlay(self) -> None:
        """Lazily upload this slot's portrait/card tensors to GPU only when active."""
        if self._gpu_overlay_loaded or not HAS_CUDA_TORCH or torch is None:
            return
        dev = torch.device("cuda")
        if (is_full_bg_layout(self.layout) or self.layout == "intro-full") and self.full_bg_arr is not None:
            self.full_bg_t = torch.from_numpy(self.full_bg_arr).to(dev)
        elif self.layout == "blend":
            self.p_luma_t = torch.from_numpy(self.p_luma).to(dev)
            self.p_alpha_t = torch.from_numpy(self.p_alpha).to(dev)
        elif self.layout != "none" and self.card_bbox is not None and self.card_rgb is not None and self.card_alpha is not None:
            self.card_rgb_t = torch.from_numpy(self.card_rgb).to(dev)
            self.card_alpha_t = torch.from_numpy(self.card_alpha).to(dev)
        self._gpu_overlay_loaded = True

    def release_gpu_overlay(self) -> None:
        """Free this slot's portrait/card GPU tensors when switching to another slot."""
        self.p_luma_t = None
        self.p_alpha_t = None
        self.full_bg_t = None
        self.card_rgb_t = None
        self.card_alpha_t = None
        for attr in tuple(vars(self)):
            if attr.startswith("_gpu_trans_"):
                setattr(self, attr, None)
        self._gpu_overlay_loaded = False

    def render_bg_gpu(self, t: float, cycle_secs: float = 45.0, apply_overlay: bool = True):
        if (is_full_bg_layout(self.layout) or self.layout == "intro-full") and self.full_bg_arr is not None:
            self.ensure_gpu_overlay()
            return self.full_bg_t.clone()
        dev = torch.device("cuda")
        ft = t * 1.2
        base_np, orb_colors_np = theme_at_time(self.theme, t, cycle_secs)
        base_t = torch.from_numpy(base_np).to(dev)
        canvas = base_t.view(1, 1, 3).expand(self.lh, self.lw, 3).clone()

        for i, orb in enumerate(FLUID_ORBS_CONFIG):
            ox = (orb["cx"] + math.sin(ft * orb["sx"] + orb["phase"]) * orb["rx"]) * self.lw
            oy = (orb["cy"] + math.cos(ft * orb["sy"] + orb["phase"] * 1.3) * orb["ry"]) * self.lh
            breathe = 1.0 + 0.16 * math.sin(ft * 0.75 + orb["phase"])
            radius = max(1.0, orb["size"] * self.max_dim * breathe)

            d = torch.sqrt((self.xx_t - ox) ** 2 + (self.yy_t - oy) ** 2) / radius
            a = torch.where(
                d <= 0.55,
                orb["alpha"] * (1.0 - 0.55 * (d / 0.55)),
                torch.where(d < 1.0, orb["alpha"] * 0.45 * (1.0 - (d - 0.55) / 0.45), 0.0),
            ).unsqueeze(-1)
            orb_col = torch.from_numpy(orb_colors_np[i]).to(dev).view(1, 1, 3)
            if orb["isShadow"]:
                canvas = canvas * (1.0 - a) + orb_col * a
            else:
                src = orb_col * a
                canvas = 255.0 - (255.0 - canvas) * (255.0 - src) / 255.0

        canvas = (canvas * self.vig_mul_t).clamp(0.0, 255.0)
        nchw = canvas.permute(2, 0, 1).unsqueeze(0)
        up = F.interpolate(nchw, size=(self.height, self.width), mode="bilinear", align_corners=False)
        out = (up.squeeze(0).permute(1, 2, 0) + self.grain_t).clamp(0.0, 255.0)

        if apply_overlay:
            self.ensure_gpu_overlay()
            if self.layout == "blend" and self.p_luma_t is not None and self.p_alpha_t is not None:
                y1, y2 = self.py, self.py + self.ph
                x1, x2 = self.px, self.px + self.pw
                bg_patch = out[y1:y2, x1:x2]
                bg_luma = (0.299 * bg_patch[..., 0:1] + 0.587 * bg_patch[..., 1:2] + 0.114 * bg_patch[..., 2:3])
                lum_patch = (bg_patch + (self.p_luma_t - bg_luma)).clamp(0.0, 255.0)
                out[y1:y2, x1:x2] = (bg_patch * (1.0 - self.p_alpha_t) + lum_patch * self.p_alpha_t).clamp(0.0, 255.0)
            elif self.card_bbox is not None and self.card_rgb_t is not None and self.card_alpha_t is not None:
                x1, y1, x2, y2 = self.card_bbox
                patch = out[y1:y2, x1:x2]
                out[y1:y2, x1:x2] = (patch * (1.0 - self.card_alpha_t) + self.card_rgb_t * self.card_alpha_t).clamp(0.0, 255.0)
        return out

    def render_bg_arr(self, t: float, cycle_secs: float = 45.0, apply_overlay: bool = True) -> np.ndarray:
        if (is_full_bg_layout(self.layout) or self.layout == "intro-full") and self.full_bg_arr is not None:
            return np.clip(self.full_bg_arr, 0, 255).astype(np.uint8)
        ft = t * 1.2
        base, orb_colors = theme_at_time(self.theme, t, cycle_secs)
        canvas = np.broadcast_to(base, (self.lh, self.lw, 3)).copy()

        for i, orb in enumerate(FLUID_ORBS_CONFIG):
            ox = (orb["cx"] + math.sin(ft * orb["sx"] + orb["phase"]) * orb["rx"]) * self.lw
            oy = (orb["cy"] + math.cos(ft * orb["sy"] + orb["phase"] * 1.3) * orb["ry"]) * self.lh
            breathe = 1.0 + 0.16 * math.sin(ft * 0.75 + orb["phase"])
            radius = orb["size"] * self.max_dim * breathe

            d = np.sqrt((self.xx - ox) ** 2 + (self.yy - oy) ** 2) / max(1.0, radius)
            a = np.where(
                d <= 0.55,
                orb["alpha"] * (1.0 - 0.55 * (d / 0.55)),
                np.where(d < 1.0, orb["alpha"] * 0.45 * (1.0 - (d - 0.55) / 0.45), 0.0),
            )[..., None].astype(np.float32)

            orb_col = orb_colors[i][None, None, :]
            if orb["isShadow"]:
                canvas = canvas * (1.0 - a) + orb_col * a
            else:
                src = orb_col * a
                canvas = 255.0 - (255.0 - canvas) * (255.0 - src) / 255.0

        canvas = canvas * self.vig_mul
        small_img = Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8), mode="RGB")
        full_img = small_img.resize((self.width, self.height), Image.Resampling.BILINEAR)
        arr = np.asarray(full_img, dtype=np.int16) + self.grain
        np.clip(arr, 0, 255, out=arr)
        out = arr.astype(np.uint8)

        if apply_overlay:
            if self.layout == "blend":
                y1, y2 = self.py, self.py + self.ph
                x1, x2 = self.px, self.px + self.pw
                bg_patch = out[y1:y2, x1:x2].astype(np.float32)
                bg_luma = (0.299 * bg_patch[..., 0] + 0.587 * bg_patch[..., 1] + 0.114 * bg_patch[..., 2])[..., None]
                lum_patch = np.clip(bg_patch + (self.p_luma - bg_luma), 0.0, 255.0)
                out[y1:y2, x1:x2] = np.clip(bg_patch * (1.0 - self.p_alpha) + lum_patch * self.p_alpha, 0, 255).astype(np.uint8)
            elif self.card_bbox is not None and self.card_rgb is not None and self.card_alpha is not None:
                x1, y1, x2, y2 = self.card_bbox
                patch = out[y1:y2, x1:x2].astype(np.float32)
                out[y1:y2, x1:x2] = np.clip(
                    patch * (1.0 - self.card_alpha) + self.card_rgb * self.card_alpha,
                    0,
                    255,
                ).astype(np.uint8)
        return out

    def render_bg(self, t: float, cycle_secs: float = 45.0, apply_overlay: bool = True) -> Image.Image:
        return Image.fromarray(self.render_bg_arr(t, cycle_secs, apply_overlay=apply_overlay), mode="RGB")
