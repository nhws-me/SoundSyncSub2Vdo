"""Lyrics timeline interpolation, karaoke sweep, and CPU/GPU compositors."""

import random
from typing import List, Tuple

import numpy as np
from PIL import Image

from .lyrics_block import (
    LyricsBlockPage,
    LyricsBlockRenderer,
    group_cues_into_blocks,
)
from .lyrics_layout import (
    RenderedCueLayout,
    _get_cpu_layout_assets,
    _get_gpu_layout_assets,
)
from .runtime import torch


def ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def compute_timeline_state(
    t: float,
    layouts: List[RenderedCueLayout],
    scroll_duration: float = 0.42,
) -> Tuple[int, int, float, float]:
    if not layouts:
        return -1, 0, 0.0, 0.0

    active_idx = -1
    for i, lay in enumerate(layouts):
        if lay.cue.start <= t <= lay.cue.end:
            active_idx = i
            break

    if active_idx >= 0:
        focus_idx = active_idx
        prev_idx = max(0, active_idx - 1)
        elapsed = t - layouts[active_idx].cue.start
        if active_idx == 0 and elapsed < scroll_duration:
            scroll_y = layouts[0].y_center
        elif elapsed < scroll_duration:
            prog = ease_out_cubic(elapsed / scroll_duration)
            scroll_y = layouts[prev_idx].y_center * (1.0 - prog) + layouts[active_idx].y_center * prog
        else:
            scroll_y = layouts[active_idx].y_center

        dur = max(0.5, layouts[active_idx].cue.end - layouts[active_idx].cue.start)
        sweep_pct = max(0.0, min(1.0, elapsed / dur))
        return active_idx, focus_idx, scroll_y, sweep_pct
    else:
        if t < layouts[0].cue.start:
            focus_idx = 0
            scroll_y = layouts[0].y_center
        else:
            last_idx = 0
            for i, lay in enumerate(layouts):
                if lay.cue.end < t:
                    last_idx = i
            focus_idx = last_idx
            scroll_y = layouts[last_idx].y_center
        return -1, focus_idx, scroll_y, 0.0


def apply_karaoke_sweep(sprite: Image.Image, sweep_pct: float, wave: bool = True) -> Image.Image:
    """
    Replicates Spicy Lyrics / dhamma-player's horizontal karaoke sweep:
    #ffffff up to sweep_pct, fading to rgba(255,255,255,0.42) beyond sweep_pct+8%,
    plus an optional smooth vertical wave lift (-5px) & glow boost at the wavefront.
    """
    arr = np.asarray(sprite, dtype=np.float32).copy()
    h, w = arr.shape[0], arr.shape[1]
    col_has_text = np.where(arr[..., 3].max(axis=0) > 10)[0]
    if len(col_has_text) == 0:
        return sprite
    x_min, x_max = int(col_has_text[0]), int(col_has_text[-1])
    span = max(1, x_max - x_min)
    xs = np.arange(w, dtype=np.float32)
    pos = (xs - x_min) / span

    s0 = sweep_pct
    s1 = sweep_pct + 0.08
    mul = np.where(
        pos <= s0,
        1.0,
        np.where(pos >= s1, 0.42, 1.0 - 0.58 * (pos - s0) / 0.08),
    )

    if wave:
        taper = 1.0 if sweep_pct <= 0.78 else max(0.0, (1.0 - sweep_pct) / 0.22)
        taper = taper * taper * (3.0 - 2.0 * taper)
        wave_env = np.exp(-((pos - sweep_pct) / 0.085) ** 2) * taper
        mul = mul * (1.0 + 0.28 * wave_env)
        arr[..., 3] = np.clip(arr[..., 3] * mul[None, :], 0.0, 255.0)
        shifts = np.round(wave_env * 5.0).astype(np.int32)
        for s_val in np.unique(shifts):
            if s_val <= 0:
                continue
            cols = np.where(shifts == s_val)[0]
            arr[: h - s_val, cols, :] = arr[s_val:h, cols, :]
            arr[h - s_val :, cols, :] = 0.0
    else:
        arr[..., 3] *= mul[None, :]

    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def composite_lyrics_gpu(
    bg_t,
    layouts: List[RenderedCueLayout],
    t: float,
    pane_x: int,
    pane_y: int,
    pane_w: int,
    pane_h: int,
    focus_y_offset: float,
    inactive_base_alpha: float = 0.78,
    karaoke: bool = True,
):
    dev = bg_t.device
    active_idx, focus_idx, scroll_y, sweep_pct = compute_timeline_state(t, layouts)
    target_screen_y = pane_h * focus_y_offset
    if layouts and 0 <= focus_idx < len(layouts):
        f_h = layouts[focus_idx].active_height
        min_center_y = min(pane_h * 0.5, f_h / 2.0 + 4.0)
        if target_screen_y < min_center_y:
            target_screen_y = min_center_y

    for i, lay in enumerate(layouts):
        if i == active_idx:
            spr_h = lay.active_height
            sprite_top = int(round(target_screen_y + (lay.y_center - scroll_y) - spr_h / 2.0))
            if sprite_top + spr_h <= 0 or sprite_top >= pane_h:
                continue

            _, rgb, alp = _get_gpu_layout_assets(lay)
            bands = lay.line_bands or [(0, spr_h, lay.active_x_min, lay.active_x_max, 0.0, 1.0)]
            if karaoke and lay.active_x_max > lay.active_x_min:
                rgb = rgb.clone()
                alp = alp.clone()
                xs = torch.arange(rgb.shape[1], device=dev, dtype=torch.float32)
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
                    mul = torch.where(
                        pos <= s0,
                        1.0,
                        torch.where(pos >= s1, 0.42, 1.0 - 0.58 * (pos - s0) / 0.12),
                    )
                    if lsweep >= 1.0:
                        alp[ry0:ry1, :, :] = (alp[ry0:ry1, :, :] * mul.view(1, -1, 1)).clamp(0.0, 1.0)
                        continue
                    taper = 1.0 if lsweep <= 0.72 else max(0.0, (1.0 - lsweep) / 0.28)
                    taper = taper * taper * (3.0 - 2.0 * taper) * cue_taper
                    wave_env = torch.exp(-((pos - lsweep) / 0.11) ** 2) * taper
                    mul = mul * (1.0 + 0.24 * wave_env)
                    alp[ry0:ry1, :, :] = (alp[ry0:ry1, :, :] * mul.view(1, -1, 1)).clamp(0.0, 1.0)
                    shift_f = wave_env * 4.5
                    if float(shift_f.max().item()) > 0.05:
                        band_h = ry1 - ry0
                        s_lo = torch.floor(shift_f).to(torch.long)
                        frac = (shift_f - s_lo.float()).view(1, -1, 1)
                        ys = torch.arange(band_h, device=dev, dtype=torch.long).view(-1, 1)
                        y_lo = (ys + s_lo.view(1, -1)).clamp(0, band_h - 1)
                        y_hi = (y_lo + 1).clamp(0, band_h - 1)
                        col_idx = torch.arange(rgb.shape[1], device=dev, dtype=torch.long).view(1, -1)
                        r_band = rgb[ry0:ry1]
                        a_band = alp[ry0:ry1]
                        rgb[ry0:ry1] = r_band[y_lo, col_idx] * (1.0 - frac) + r_band[y_hi, col_idx] * frac
                        alp[ry0:ry1] = a_band[y_lo, col_idx] * (1.0 - frac) + a_band[y_hi, col_idx] * frac
            eff_alpha = 1.0
        else:
            dist = abs(i - focus_idx)
            alpha = max(inactive_base_alpha * 0.48, inactive_base_alpha - dist * 0.08)
            blur = 1.3 if dist == 0 else (1.7 if dist == 1 else (2.2 if dist == 2 else (2.7 if dist == 3 else 3.2)))
            spr_h = lay.sprite_height
            sprite_top = int(round(target_screen_y + (lay.y_center - scroll_y) - spr_h / 2.0))
            if sprite_top + spr_h <= 0 or sprite_top >= pane_h:
                continue

            sprite_gpu, _, _ = _get_gpu_layout_assets(lay)
            rgb, alp = sprite_gpu[blur]
            center_y = sprite_top + spr_h / 2.0
            if center_y < pane_h * 0.18:
                alpha *= max(0.0, center_y / (pane_h * 0.18))
            elif center_y > pane_h * 0.82:
                alpha *= max(0.0, (pane_h - center_y) / (pane_h * 0.18))
            if alpha <= 0.02:
                continue
            eff_alpha = alpha

        src_y0 = max(0, -sprite_top)
        src_y1 = min(spr_h, pane_h - sprite_top)
        if src_y1 <= src_y0:
            continue
        dst_y0 = pane_y + sprite_top + src_y0
        dst_y1 = pane_y + sprite_top + src_y1
        dst_x0 = pane_x
        dst_x1 = pane_x + min(pane_w, rgb.shape[1])
        src_w = dst_x1 - dst_x0

        a_slice = alp[src_y0:src_y1, :src_w, :] * eff_alpha
        r_slice = rgb[src_y0:src_y1, :src_w, :]
        dst_patch = bg_t[dst_y0:dst_y1, dst_x0:dst_x1]
        bg_t[dst_y0:dst_y1, dst_x0:dst_x1] = (
            dst_patch * (1.0 - a_slice) + r_slice * a_slice
        ).clamp(0.0, 255.0)

    return bg_t


def composite_lyrics_arr(
    bg_arr: np.ndarray,
    layouts: List[RenderedCueLayout],
    t: float,
    pane_x: int,
    pane_y: int,
    pane_w: int,
    pane_h: int,
    focus_y_offset: float,
    inactive_base_alpha: float = 0.78,
    karaoke: bool = True,
) -> np.ndarray:
    active_idx, focus_idx, scroll_y, sweep_pct = compute_timeline_state(t, layouts)
    target_screen_y = pane_h * focus_y_offset
    if layouts and 0 <= focus_idx < len(layouts):
        focus_layout = layouts[focus_idx]
        f_h = focus_layout.active_height if focus_layout.lazy_cpu else focus_layout.active_rgb.shape[0]
        min_center_y = min(pane_h * 0.5, f_h / 2.0 + 4.0)
        if target_screen_y < min_center_y:
            target_screen_y = min_center_y

    for i, lay in enumerate(layouts):
        if i == active_idx:
            spr_h = lay.active_height if lay.lazy_cpu else lay.active_rgb.shape[0]
            sprite_top = int(round(target_screen_y + (lay.y_center - scroll_y) - spr_h / 2.0))
            if sprite_top + spr_h <= 0 or sprite_top >= pane_h:
                continue

            if lay.lazy_cpu:
                _, active_rgb, active_alpha = _get_cpu_layout_assets(lay)
            else:
                active_rgb, active_alpha = lay.active_rgb, lay.active_alpha
            rgb = active_rgb.astype(np.float32)
            alp = active_alpha.astype(np.float32)
            if active_alpha.dtype == np.uint8:
                alp /= 255.0
            bands = lay.line_bands or [(0, spr_h, lay.active_x_min, lay.active_x_max, 0.0, 1.0)]
            if karaoke and lay.active_x_max > lay.active_x_min:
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
            eff_alpha = 1.0
        else:
            dist = abs(i - focus_idx)
            alpha = max(inactive_base_alpha * 0.48, inactive_base_alpha - dist * 0.08)
            blur = 1.3 if dist == 0 else (1.7 if dist == 1 else (2.2 if dist == 2 else (2.7 if dist == 3 else 3.2)))
            spr_h = lay.sprite_height if lay.lazy_cpu else lay.sprite_np[blur][0].shape[0]
            sprite_top = int(round(target_screen_y + (lay.y_center - scroll_y) - spr_h / 2.0))
            if sprite_top + spr_h <= 0 or sprite_top >= pane_h:
                continue

            if lay.lazy_cpu:
                sprite_np, _, _ = _get_cpu_layout_assets(lay)
            else:
                sprite_np = lay.sprite_np
            rgb_u8, alp_u8 = sprite_np[blur]
            rgb = rgb_u8.astype(np.float32)
            alp = alp_u8.astype(np.float32) / 255.0
            center_y = sprite_top + spr_h / 2.0
            if center_y < pane_h * 0.18:
                alpha *= max(0.0, center_y / (pane_h * 0.18))
            elif center_y > pane_h * 0.82:
                alpha *= max(0.0, (pane_h - center_y) / (pane_h * 0.18))
            if alpha <= 0.02:
                continue
            eff_alpha = alpha

        src_y0 = max(0, -sprite_top)
        src_y1 = min(spr_h, pane_h - sprite_top)
        if src_y1 <= src_y0:
            continue
        dst_y0 = pane_y + sprite_top + src_y0
        dst_y1 = pane_y + sprite_top + src_y1
        dst_x0 = pane_x
        dst_x1 = pane_x + min(pane_w, rgb.shape[1])
        src_w = dst_x1 - dst_x0

        a_slice = alp[src_y0:src_y1, :src_w, :] * eff_alpha
        r_slice = rgb[src_y0:src_y1, :src_w, :]
        dst_patch = bg_arr[dst_y0:dst_y1, dst_x0:dst_x1].astype(np.float32)
        bg_arr[dst_y0:dst_y1, dst_x0:dst_x1] = np.clip(
            dst_patch * (1.0 - a_slice) + r_slice * a_slice,
            0,
            255,
        ).astype(np.uint8)

    return bg_arr


def composite_lyrics(
    bg_rgb: Image.Image,
    layouts: List[RenderedCueLayout],
    t: float,
    pane_x: int,
    pane_y: int,
    pane_w: int,
    pane_h: int,
    focus_y_offset: float,
    inactive_base_alpha: float = 0.78,
    karaoke: bool = True,
) -> Image.Image:
    arr = np.asarray(bg_rgb, dtype=np.uint8).copy()
    composite_lyrics_arr(
        arr,
        layouts,
        t,
        pane_x,
        pane_y,
        pane_w,
        pane_h,
        focus_y_offset,
        inactive_base_alpha,
        karaoke=karaoke,
    )
    return Image.fromarray(arr, mode="RGB")


def resolve_subtitle_mode(raw: str) -> str:
    parts = [p.strip().lower() for p in (raw or "").split(",") if p.strip()]
    valid: List[str] = []
    for p in parts:
        if p == "subtitle":
            valid.append("subtitle-static")
        elif p == "lyrics-wave":
            valid.append("lyrics")
        elif p in (
            "lyrics",
            "lyrics-line",
            "lyrics-block",
            "subtitle-static",
            "subtitle-wave",
        ):
            valid.append(p)
    if not valid:
        return "lyrics"
    if len(valid) == 1:
        return valid[0]
    return random.choice(valid)


def resolve_text_align(raw: str, mode: str, subtitle_mode: str = "lyrics") -> str:
    val = (raw or "").strip().lower()
    if val in ("left", "center", "right"):
        return val
    if subtitle_mode in ("subtitle-static", "subtitle-wave"):
        return "center"
    return "left" if mode == "long" else "center"
