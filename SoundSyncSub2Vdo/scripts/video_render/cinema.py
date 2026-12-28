"""YouTube / Netflix cinema-style bottom subtitle renderer (static & wave)."""

from collections import OrderedDict
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image, ImageFilter, ImageFont

from .runtime import torch
from .text import Cue, batch_tokenize_thai, draw_lines_rgba, make_qt_font, wrap_text


class CinemaSubtitleRenderer:
    """
    YouTube / Netflix cinema-style subtitle renderer:
    - Subtle dark cinema gradient band along the bottom edge of the frame
    - Centered 1-2 line auto-wrapped text using --active-color (and --active-opacity in wave mode)
    - Static mode: crisp text with drop shadow
    - Wave mode: dreamy glow + karaoke horizontal sweep + vertical wave lift (CPU & CUDA GPU)
    - Fast LRU sprite caching for both PyTorch CUDA and NumPy CPU pipelines
    """

    def __init__(
        self,
        width: int,
        height: int,
        mode: str,
        cues: List[Cue],
        font_path: str,
        font_size: Optional[int] = None,
        active_rgb: Tuple[int, int, int] = (255, 255, 255),
        active_opacity: float = 0.72,
        wave: bool = False,
        text_align: str = "center",
    ):
        self.width = width
        self.height = height
        self.mode = mode
        self.cues = cues
        self.font_path = font_path
        self.active_rgb = active_rgb
        self.active_opacity = max(0.1, min(1.0, active_opacity))
        self.wave = wave
        self.text_align = text_align if text_align in ("left", "center", "right") else "center"
        self._last_cue_idx = 0

        if font_size is not None and font_size > 0:
            self.base_px = max(32, min(96, int(font_size)))
        elif mode == "long":
            self.base_px = 56
        elif mode == "vertical":
            self.base_px = 50
        else:  # short 1:1
            self.base_px = 56

        self.min_px = max(28, int(round(self.base_px * 0.78)))
        self.max_text_w = int(width * (0.84 if mode == "long" else 0.88))
        self.bottom_margin = int(height * (0.095 if mode == "vertical" else 0.062))
        self.grad_h = int(height * (0.24 if mode == "vertical" else 0.28))
        self.grad_y0 = max(0, height - self.grad_h)

        # Pre-compute smooth bottom cinema gradient multiplier (transparent -> 68% black)
        ys = np.linspace(0.0, 1.0, self.grad_h, dtype=np.float32)
        grad_alpha = (ys ** 1.45) * 0.68
        self._grad_mul_cpu = (1.0 - grad_alpha)[:, None, None].astype(np.float32)
        self._grad_mul_gpu = None

        self._cpu_cache: OrderedDict[
            int, Tuple[np.ndarray, np.ndarray, int, int, List[Tuple[int, int, int, int, float, float]]]
        ] = OrderedDict()
        self._gpu_cache: OrderedDict[
            int, Tuple[object, object, int, int, List[Tuple[int, int, int, int, float, float]]]
        ] = OrderedDict()
        self._cache_limit = 64

        batch_tokenize_thai([p for c in cues for p in c.text.split("\n") if p])

    def _find_active_cue(self, t: float) -> Tuple[int, float, float]:
        if not self.cues:
            return -1, 0.0, 0.0
        n = len(self.cues)
        start_i = self._last_cue_idx
        if 0 <= start_i < n:
            c = self.cues[start_i]
            if c.start <= t <= c.end:
                return start_i, self._cue_fade(t, c), self._cue_sweep(t, c)
            if start_i + 1 < n:
                c_next = self.cues[start_i + 1]
                if c_next.start <= t <= c_next.end:
                    self._last_cue_idx = start_i + 1
                    return start_i + 1, self._cue_fade(t, c_next), self._cue_sweep(t, c_next)
        for i, c in enumerate(self.cues):
            if c.start <= t <= c.end:
                self._last_cue_idx = i
                return i, self._cue_fade(t, c), self._cue_sweep(t, c)
        return -1, 0.0, 0.0

    @staticmethod
    def _cue_fade(t: float, cue: Cue) -> float:
        dur = max(0.05, cue.end - cue.start)
        fade_in = min(0.08, dur * 0.25)
        fade_out = min(0.06, dur * 0.25)
        alpha = 1.0
        if fade_in > 0.0 and (t - cue.start) < fade_in:
            alpha = min(alpha, max(0.0, (t - cue.start) / fade_in))
        if fade_out > 0.0 and (cue.end - t) < fade_out:
            alpha = min(alpha, max(0.0, (cue.end - t) / fade_out))
        return alpha

    @staticmethod
    def _cue_sweep(t: float, cue: Cue) -> float:
        dur = max(0.25, cue.end - cue.start)
        return max(0.0, min(1.0, (t - cue.start) / dur))

    def _render_cue_rgba(
        self, cue: Cue
    ) -> Tuple[Image.Image, int, List[Tuple[int, int, int, int, float, float]]]:
        chosen_px = self.base_px
        chosen_lines = [cue.text]
        while chosen_px >= self.min_px:
            pil_font = ImageFont.truetype(self.font_path, chosen_px)
            qfont = make_qt_font(self.font_path, chosen_px)
            lines = wrap_text(cue.text, pil_font, self.max_text_w, qfont=qfont)
            chosen_lines = lines
            if len(lines) <= 2:
                break
            chosen_px -= 4

        line_step = int(round(chosen_px * 1.36))
        block_h = len(chosen_lines) * line_step
        pad_y = 28 if self.wave else 18
        spr_h = block_h + pad_y * 2
        side_margin = max(24, (self.width - self.max_text_w) // 2)
        if self.text_align == "center":
            draw_x = 0
            align_kwargs = {"center_x": self.width // 2}
        elif self.text_align == "right":
            draw_x = side_margin
            align_kwargs = {"align": "right", "right_x": self.width - side_margin}
        else:
            draw_x = side_margin
            align_kwargs = {"align": "left"}

        if self.wave:
            raw_active = draw_lines_rgba(
                self.width,
                spr_h,
                chosen_lines,
                draw_x,
                pad_y,
                line_step,
                self.font_path,
                chosen_px,
                (*self.active_rgb, 255),
                **align_kwargs,
            )
            glow_layer = raw_active.filter(ImageFilter.GaussianBlur(radius=10.0))
            glow_layer.putalpha(
                glow_layer.getchannel("A").point(lambda v: int(v * 0.38))
            )
            soft_text = raw_active.filter(ImageFilter.GaussianBlur(radius=1.3))
            soft_text.putalpha(
                soft_text.getchannel("A").point(lambda v: int(v * self.active_opacity))
            )
            combined = Image.alpha_composite(glow_layer, soft_text)

            raw_arr = np.asarray(raw_active, dtype=np.uint8)
            col_has_text = np.where(raw_arr[..., 3].max(axis=0) > 10)[0]
            x_min = int(col_has_text[0]) if len(col_has_text) > 0 else 0
            x_max = int(col_has_text[-1]) if len(col_has_text) > 0 else 0

            line_weights = [max(1, len(ln.strip())) for ln in chosen_lines]
            total_w = float(sum(line_weights)) or 1.0
            line_bands: List[Tuple[int, int, int, int, float, float]] = []
            acc_w = 0.0
            for li, lw_val in enumerate(line_weights):
                ry0 = 0 if li == 0 else max(0, pad_y + li * line_step - 4)
                ry1 = (
                    spr_h
                    if li == len(chosen_lines) - 1
                    else min(spr_h, pad_y + (li + 1) * line_step - 4)
                )
                band_cols = np.where(raw_arr[ry0:ry1, :, 3].max(axis=0) > 10)[0]
                bx0 = int(band_cols[0]) if len(band_cols) > 0 else x_min
                bx1 = int(band_cols[-1]) if len(band_cols) > 0 else x_max
                ws = acc_w / total_w
                acc_w += lw_val
                we = acc_w / total_w
                line_bands.append((ry0, ry1, bx0, bx1, ws, we))
        else:
            shadow_img = draw_lines_rgba(
                self.width,
                spr_h,
                chosen_lines,
                draw_x,
                pad_y + 2,
                line_step,
                self.font_path,
                chosen_px,
                (0, 0, 0, 200),
                **align_kwargs,
            ).filter(ImageFilter.GaussianBlur(radius=2.5))

            text_img = draw_lines_rgba(
                self.width,
                spr_h,
                chosen_lines,
                draw_x,
                pad_y,
                line_step,
                self.font_path,
                chosen_px,
                (*self.active_rgb, 255),
                **align_kwargs,
            )
            combined = Image.alpha_composite(shadow_img, text_img)
            line_bands = []

        y_top = max(0, self.height - self.bottom_margin - block_h - pad_y)
        return combined, y_top, line_bands

    def _get_cpu_sprite(
        self, cue_idx: int
    ) -> Tuple[np.ndarray, np.ndarray, int, int, List[Tuple[int, int, int, int, float, float]]]:
        cached = self._cpu_cache.get(cue_idx)
        if cached is not None:
            self._cpu_cache.move_to_end(cue_idx)
            return cached
        img, y_top, line_bands = self._render_cue_rgba(self.cues[cue_idx])
        arr = np.asarray(img, dtype=np.float32)
        rgb = arr[..., :3].copy()
        alp = (arr[..., 3:4] / 255.0).copy()
        entry = (rgb, alp, y_top, img.height, line_bands)
        self._cpu_cache[cue_idx] = entry
        while len(self._cpu_cache) > self._cache_limit:
            self._cpu_cache.popitem(last=False)
        return entry

    def _get_gpu_sprite(self, cue_idx: int, dev):
        cached = self._gpu_cache.get(cue_idx)
        if cached is not None:
            self._gpu_cache.move_to_end(cue_idx)
            return cached
        img, y_top, line_bands = self._render_cue_rgba(self.cues[cue_idx])
        arr = np.asarray(img, dtype=np.float32)
        rgb_t = torch.from_numpy(arr[..., :3].copy()).to(dev)
        alp_t = torch.from_numpy((arr[..., 3:4] / 255.0).copy()).to(dev)
        entry = (rgb_t, alp_t, y_top, img.height, line_bands)
        self._gpu_cache[cue_idx] = entry
        while len(self._gpu_cache) > self._cache_limit:
            self._gpu_cache.popitem(last=False)
        return entry

    def composite_arr(self, bg_arr: np.ndarray, t: float) -> np.ndarray:
        if self.grad_h > 0:
            bot = bg_arr[self.grad_y0 : self.height].astype(np.float32)
            bg_arr[self.grad_y0 : self.height] = np.clip(
                bot * self._grad_mul_cpu, 0, 255
            ).astype(np.uint8)

        cue_idx, cue_alpha, sweep_pct = self._find_active_cue(t)
        if cue_idx < 0 or cue_alpha <= 0.01:
            return bg_arr

        rgb, alp, y_top, spr_h, bands = self._get_cpu_sprite(cue_idx)
        if self.wave and bands:
            rgb = rgb.copy()
            alp = alp.copy()
            xs = np.arange(rgb.shape[1], dtype=np.float32)
            cue_taper = 1.0 if sweep_pct <= 0.62 else max(0.0, (1.0 - sweep_pct) / 0.38)
            cue_taper = (cue_taper * cue_taper * (3.0 - 2.0 * cue_taper)) ** 1.4
            for ry0, ry1, bx0, bx1, ws, we in bands:
                if bx1 <= bx0 or ry1 <= ry0:
                    continue
                lsweep = max(0.0, min(1.0, (sweep_pct - ws) / max(1e-4, we - ws)))
                if lsweep <= 0.0:
                    alp[ry0:ry1, :, :] *= 0.42
                    continue
                span = max(1, bx1 - bx0)
                pos = (xs - bx0) / span
                s0 = lsweep
                s1 = lsweep + 0.12
                mul = np.where(
                    pos <= s0,
                    1.0,
                    np.where(pos >= s1, 0.42, 1.0 - 0.58 * (pos - s0) / 0.12),
                )
                if lsweep >= 1.0:
                    alp[ry0:ry1, :, :] = np.clip(alp[ry0:ry1, :, :] * mul[None, :, None], 0.0, 1.0)
                    continue
                taper = 1.0 if lsweep <= 0.72 else max(0.0, (1.0 - lsweep) / 0.28)
                taper = taper * taper * (3.0 - 2.0 * taper) * cue_taper
                wave_env = np.exp(-((pos - lsweep) / 0.11) ** 2) * taper
                mul = mul * (1.0 + 0.24 * wave_env)
                alp[ry0:ry1, :, :] = np.clip(alp[ry0:ry1, :, :] * mul[None, :, None], 0.0, 1.0)
                shift_f = wave_env * 4.5
                if float(shift_f.max()) > 0.05:
                    band_h = ry1 - ry0
                    s_lo = np.floor(shift_f).astype(np.int32)
                    frac = (shift_f - s_lo)[None, :, None]
                    ys = np.arange(band_h, dtype=np.int32)[:, None]
                    y_lo = np.clip(ys + s_lo[None, :], 0, band_h - 1)
                    y_hi = np.clip(y_lo + 1, 0, band_h - 1)
                    col_idx = np.arange(rgb.shape[1], dtype=np.int32)[None, :]
                    r_band = rgb[ry0:ry1]
                    a_band = alp[ry0:ry1]
                    rgb[ry0:ry1] = r_band[y_lo, col_idx] * (1.0 - frac) + r_band[y_hi, col_idx] * frac
                    alp[ry0:ry1] = a_band[y_lo, col_idx] * (1.0 - frac) + a_band[y_hi, col_idx] * frac

        y1 = max(0, y_top)
        y2 = min(self.height, y_top + spr_h)
        if y2 <= y1:
            return bg_arr
        sy1 = y1 - y_top
        sy2 = sy1 + (y2 - y1)
        a_slice = alp[sy1:sy2] * cue_alpha
        r_slice = rgb[sy1:sy2]
        dst = bg_arr[y1:y2].astype(np.float32)
        bg_arr[y1:y2] = np.clip(dst * (1.0 - a_slice) + r_slice * a_slice, 0, 255).astype(np.uint8)
        return bg_arr

    def composite_gpu(self, bg_t, t: float):
        dev = bg_t.device
        if self.grad_h > 0:
            if self._grad_mul_gpu is None:
                self._grad_mul_gpu = torch.from_numpy(self._grad_mul_cpu).to(dev)
            bg_t[self.grad_y0 : self.height] = (
                bg_t[self.grad_y0 : self.height] * self._grad_mul_gpu
            ).clamp(0.0, 255.0)

        cue_idx, cue_alpha, sweep_pct = self._find_active_cue(t)
        if cue_idx < 0 or cue_alpha <= 0.01:
            return bg_t

        rgb_t, alp_t, y_top, spr_h, bands = self._get_gpu_sprite(cue_idx, dev)
        if self.wave and bands:
            rgb_t = rgb_t.clone()
            alp_t = alp_t.clone()
            xs = torch.arange(rgb_t.shape[1], device=dev, dtype=torch.float32)
            cue_taper = 1.0 if sweep_pct <= 0.62 else max(0.0, (1.0 - sweep_pct) / 0.38)
            cue_taper = (cue_taper * cue_taper * (3.0 - 2.0 * cue_taper)) ** 1.4
            for ry0, ry1, bx0, bx1, ws, we in bands:
                if bx1 <= bx0 or ry1 <= ry0:
                    continue
                lsweep = max(0.0, min(1.0, (sweep_pct - ws) / max(1e-4, we - ws)))
                if lsweep <= 0.0:
                    alp_t[ry0:ry1, :, :] *= 0.42
                    continue
                span = max(1, bx1 - bx0)
                pos = (xs - bx0) / span
                s0 = lsweep
                s1 = lsweep + 0.12
                mul = torch.where(
                    pos <= s0,
                    1.0,
                    torch.where(pos >= s1, 0.42, 1.0 - 0.58 * (pos - s0) / 0.12),
                )
                if lsweep >= 1.0:
                    alp_t[ry0:ry1, :, :] = (alp_t[ry0:ry1, :, :] * mul.view(1, -1, 1)).clamp(0.0, 1.0)
                    continue
                taper = 1.0 if lsweep <= 0.72 else max(0.0, (1.0 - lsweep) / 0.28)
                taper = taper * taper * (3.0 - 2.0 * taper) * cue_taper
                wave_env = torch.exp(-((pos - lsweep) / 0.11) ** 2) * taper
                mul = mul * (1.0 + 0.24 * wave_env)
                alp_t[ry0:ry1, :, :] = (alp_t[ry0:ry1, :, :] * mul.view(1, -1, 1)).clamp(0.0, 1.0)
                shift_f = wave_env * 4.5
                if float(shift_f.max().item()) > 0.05:
                    band_h = ry1 - ry0
                    s_lo = torch.floor(shift_f).to(torch.long)
                    frac = (shift_f - s_lo.float()).view(1, -1, 1)
                    ys = torch.arange(band_h, device=dev, dtype=torch.long).view(-1, 1)
                    y_lo = (ys + s_lo.view(1, -1)).clamp(0, band_h - 1)
                    y_hi = (y_lo + 1).clamp(0, band_h - 1)
                    col_idx = torch.arange(rgb_t.shape[1], device=dev, dtype=torch.long).view(1, -1)
                    r_band = rgb_t[ry0:ry1]
                    a_band = alp_t[ry0:ry1]
                    rgb_t[ry0:ry1] = r_band[y_lo, col_idx] * (1.0 - frac) + r_band[y_hi, col_idx] * frac
                    alp_t[ry0:ry1] = a_band[y_lo, col_idx] * (1.0 - frac) + a_band[y_hi, col_idx] * frac

        y1 = max(0, y_top)
        y2 = min(self.height, y_top + spr_h)
        if y2 <= y1:
            return bg_t
        sy1 = y1 - y_top
        sy2 = sy1 + (y2 - y1)
        a_slice = alp_t[sy1:sy2] * cue_alpha
        r_slice = rgb_t[sy1:sy2]
        dst = bg_t[y1:y2]
        bg_t[y1:y2] = (dst * (1.0 - a_slice) + r_slice * a_slice).clamp(0.0, 255.0)
        return bg_t
