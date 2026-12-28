"""Lyrics cue layout builder and lazy CPU/GPU sprite LRU caches."""

from collections import OrderedDict
from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image, ImageFilter, ImageFont

from .runtime import HAS_CUDA_TORCH, _gpu_gaussian_blur_nchw, torch
from .text import Cue, batch_tokenize_thai, draw_lines_rgba, make_qt_font, wrap_text


@dataclass
class RenderedCueLayout:
    cue: Cue
    lines: List[str]
    y_center: float
    height: int
    sprite_np: dict
    active_rgb: np.ndarray
    active_alpha: np.ndarray
    active_x_min: int
    active_x_max: int
    sprite_gpu: Optional[dict] = None
    active_rgb_t: object = None
    active_alpha_t: object = None
    line_bands: Optional[List[Tuple[int, int, int, int, float, float]]] = None
    sprite_height: int = 0
    active_height: int = 0
    font_path: str = ""
    font_size: int = 0
    pane_width: int = 0
    line_spacing: int = 0
    active_opacity: float = 0.72
    active_color: Tuple[int, int, int] = (255, 255, 255)
    inactive_color: Tuple[int, int, int] = (96, 94, 96)
    lazy_cpu: bool = False
    text_align: str = "left"
    crisp_active: bool = False


_CPU_LAYOUT_ASSET_CACHE = OrderedDict()
_CPU_LAYOUT_ASSET_CACHE_BYTES = 0
_CPU_LAYOUT_ASSET_CACHE_LIMIT = 128 * 1024 * 1024
_GPU_LAYOUT_ASSET_CACHE = OrderedDict()
_GPU_LAYOUT_ASSET_CACHE_BYTES = 0
_GPU_LAYOUT_ASSET_CACHE_LIMIT = 512 * 1024 * 1024


def set_gpu_layout_cache_limit(limit_bytes: int) -> None:
    global _GPU_LAYOUT_ASSET_CACHE_LIMIT
    _GPU_LAYOUT_ASSET_CACHE_LIMIT = limit_bytes


def get_gpu_layout_cache_limit() -> int:
    return _GPU_LAYOUT_ASSET_CACHE_LIMIT


def build_cue_layouts(
    cues: List[Cue],
    font_path: str,
    font_size: int,
    pane_width: int,
    line_spacing: int,
    cue_gap: int,
    active_rgb: Tuple[int, int, int] = (255, 255, 255),
    active_opacity: float = 0.72,
    inactive_rgb: Tuple[int, int, int] = (96, 94, 96),
    use_gpu: bool = True,
    lazy_cpu: bool = False,
    text_align: str = "left",
    crisp_active: bool = False,
) -> List[RenderedCueLayout]:
    active_px = int(round(font_size * 1.045))
    active_font = ImageFont.truetype(font_path, active_px)
    active_qfont = make_qt_font(font_path, active_px)
    layouts: List[RenderedCueLayout] = []
    cur_y = 0.0

    blur_levels = [1.3, 1.7, 2.2, 2.7, 3.2]
    pad = 28

    batch_tokenize_thai([p for c in cues for p in c.text.split("\n") if p])

    for cue in cues:
        wrapped = wrap_text(cue.text, active_font, max(120, pane_width - pad * 2 - 28), qfont=active_qfont)
        line_h = int(font_size * 1.32)
        block_h = len(wrapped) * line_h + max(0, len(wrapped) - 1) * line_spacing
        sprite_h = block_h + pad * 2

        base_sprite = draw_lines_rgba(
            pane_width,
            sprite_h,
            wrapped,
            pad,
            pad,
            line_h + line_spacing,
            font_path,
            font_size,
            (inactive_rgb[0], inactive_rgb[1], inactive_rgb[2], 225),
            align=text_align,
            right_x=pane_width - pad,
        )

        a_line_h = int(font_size * 1.045 * 1.32)
        a_block_h = len(wrapped) * a_line_h + max(0, len(wrapped) - 1) * line_spacing
        raw_active = draw_lines_rgba(
            pane_width,
            a_block_h + pad * 2,
            wrapped,
            pad,
            pad,
            a_line_h + line_spacing,
            font_path,
            active_px,
            (active_rgb[0], active_rgb[1], active_rgb[2], 255),
            align=text_align,
            right_x=pane_width - pad,
        )

        sprite_np = {}
        sprite_gpu = None
        act_rgb_t = None
        act_alp_t = None
        if not lazy_cpu and use_gpu and HAS_CUDA_TORCH and torch is not None:
            try:
                dev = torch.device("cuda")
                base_nchw = (
                    torch.from_numpy(np.asarray(base_sprite, dtype=np.float32))
                    .to(dev)
                    .permute(2, 0, 1)
                    .unsqueeze(0)
                )
                sprite_gpu = {}
                for bl in blur_levels:
                    bl_hwc = _gpu_gaussian_blur_nchw(base_nchw, bl).squeeze(0).permute(1, 2, 0)
                    sprite_gpu[bl] = (
                        bl_hwc[..., :3].contiguous(),
                        (bl_hwc[..., 3:4] / 255.0).clamp(0.0, 1.0).contiguous(),
                    )

                if crisp_active:
                    shadow_raw = draw_lines_rgba(
                        pane_width,
                        a_block_h + pad * 2,
                        wrapped,
                        pad,
                        pad + 2,
                        a_line_h + line_spacing,
                        font_path,
                        active_px,
                        (0, 0, 0, 175),
                        align=text_align,
                        right_x=pane_width - pad,
                    ).filter(ImageFilter.GaussianBlur(radius=2.0))
                    crisp_img = Image.alpha_composite(shadow_raw, raw_active)
                    crisp_arr = np.asarray(crisp_img, dtype=np.float32)
                    act_rgb_t = torch.from_numpy(crisp_arr[..., :3].copy()).to(dev).contiguous()
                    act_alp_t = torch.from_numpy((crisp_arr[..., 3:4] / 255.0).copy()).to(dev).clamp(0.0, 1.0).contiguous()
                else:
                    raw_nchw = (
                        torch.from_numpy(np.asarray(raw_active, dtype=np.float32))
                        .to(dev)
                        .permute(2, 0, 1)
                        .unsqueeze(0)
                    )
                    glow_hwc = _gpu_gaussian_blur_nchw(raw_nchw, 10.0).squeeze(0).permute(1, 2, 0)
                    g_rgb = glow_hwc[..., :3]
                    g_alp = (glow_hwc[..., 3:4] / 255.0 * 0.38).clamp(0.0, 1.0)

                    soft_hwc = _gpu_gaussian_blur_nchw(raw_nchw, 1.3).squeeze(0).permute(1, 2, 0)
                    s_rgb = soft_hwc[..., :3]
                    s_alp = (soft_hwc[..., 3:4] / 255.0 * active_opacity).clamp(0.0, 1.0)

                    out_alp = (s_alp + g_alp * (1.0 - s_alp)).clamp(0.0, 1.0)
                    denom = out_alp.clamp(min=1e-6)
                    out_rgb = ((s_rgb * s_alp + g_rgb * g_alp * (1.0 - s_alp)) / denom).clamp(0.0, 255.0)
                    act_rgb_t = out_rgb.contiguous()
                    act_alp_t = out_alp.contiguous()

                nz_cols = torch.where(act_alp_t[..., 0].max(dim=0).values > (10.0 / 255.0))[0]
                x_min = int(nz_cols[0].item()) if nz_cols.numel() > 0 else 0
                x_max = int(nz_cols[-1].item()) if nz_cols.numel() > 0 else 0

                act_rgb = np.empty((0, 0, 3), dtype=np.float32)
                act_alp = np.empty((0, 0, 1), dtype=np.float32)
            except Exception:
                sprite_gpu = None

        if lazy_cpu:
            act_arr = np.asarray(raw_active, dtype=np.uint8)
            col_has_text = np.where(act_arr[..., 3].max(axis=0) > 10)[0]
            x_min = int(col_has_text[0]) if len(col_has_text) > 0 else 0
            x_max = int(col_has_text[-1]) if len(col_has_text) > 0 else 0
            act_rgb = np.empty((0, 0, 3), dtype=np.uint8)
            act_alp = np.empty((0, 0, 1), dtype=np.uint8)
        elif sprite_gpu is None:
            if crisp_active:
                shadow_raw = draw_lines_rgba(
                    pane_width,
                    a_block_h + pad * 2,
                    wrapped,
                    pad,
                    pad + 2,
                    a_line_h + line_spacing,
                    font_path,
                    active_px,
                    (0, 0, 0, 175),
                    align=text_align,
                    right_x=pane_width - pad,
                ).filter(ImageFilter.GaussianBlur(radius=2.0))
                active_sprite = Image.alpha_composite(shadow_raw, raw_active)
            else:
                glow_layer = raw_active.filter(ImageFilter.GaussianBlur(radius=10.0))
                g_arr = np.asarray(glow_layer, dtype=np.float32).copy()
                g_arr[..., 3] *= 0.38
                glow_layer = Image.fromarray(g_arr.astype(np.uint8), mode="RGBA")

                soft_text = raw_active.filter(ImageFilter.GaussianBlur(radius=1.3))
                t_arr = np.asarray(soft_text, dtype=np.float32).copy()
                t_arr[..., 3] *= active_opacity
                soft_text = Image.fromarray(t_arr.astype(np.uint8), mode="RGBA")

                active_sprite = Image.alpha_composite(glow_layer, soft_text)
            for bl in blur_levels:
                bl_img = base_sprite.filter(ImageFilter.GaussianBlur(radius=bl))
                bl_arr = np.asarray(bl_img, dtype=np.uint8).copy()
                sprite_np[bl] = (bl_arr[..., :3], bl_arr[..., 3:4])

            act_arr = np.asarray(active_sprite, dtype=np.uint8)
            col_has_text = np.where(act_arr[..., 3].max(axis=0) > 10)[0]
            x_min = int(col_has_text[0]) if len(col_has_text) > 0 else 0
            x_max = int(col_has_text[-1]) if len(col_has_text) > 0 else 0
            act_rgb = act_arr[..., :3].copy()
            act_alp = act_arr[..., 3:4].copy()

        y_center = cur_y + block_h / 2.0
        spr_total_h = a_block_h + pad * 2
        a_step = a_line_h + line_spacing
        line_weights = [max(1, len(ln.strip())) for ln in wrapped]
        total_w = float(sum(line_weights)) or 1.0
        line_bands: List[Tuple[int, int, int, int, float, float]] = []
        acc_w = 0.0
        for li, lw_val in enumerate(line_weights):
            ry0 = 0 if li == 0 else max(0, pad + li * a_step - line_spacing // 2)
            ry1 = spr_total_h if li == len(wrapped) - 1 else min(spr_total_h, pad + (li + 1) * a_step - line_spacing // 2)
            if act_rgb_t is not None:
                band_cols = torch.where(act_alp_t[ry0:ry1, :, 0].max(dim=0).values > (10.0 / 255.0))[0]
                bx0 = int(band_cols[0].item()) if band_cols.numel() > 0 else x_min
                bx1 = int(band_cols[-1].item()) if band_cols.numel() > 0 else x_max
            else:
                band_cols = np.where(act_arr[ry0:ry1, :, 3].max(axis=0) > 10)[0]
                bx0 = int(band_cols[0]) if len(band_cols) > 0 else x_min
                bx1 = int(band_cols[-1]) if len(band_cols) > 0 else x_max
            ws = acc_w / total_w
            acc_w += lw_val
            we = acc_w / total_w
            line_bands.append((ry0, ry1, bx0, bx1, ws, we))

        layouts.append(
            RenderedCueLayout(
                cue=cue,
                lines=wrapped,
                y_center=y_center,
                height=block_h,
                sprite_np=sprite_np,
                active_rgb=act_rgb,
                active_alpha=act_alp,
                active_x_min=x_min,
                active_x_max=x_max,
                sprite_gpu=sprite_gpu,
                active_rgb_t=act_rgb_t,
                active_alpha_t=act_alp_t,
                line_bands=line_bands,
                sprite_height=sprite_h,
                active_height=spr_total_h,
                font_path=font_path,
                font_size=font_size,
                pane_width=pane_width,
                line_spacing=line_spacing,
                active_opacity=active_opacity,
                active_color=active_rgb,
                inactive_color=inactive_rgb,
                lazy_cpu=lazy_cpu,
                text_align=text_align,
                crisp_active=crisp_active,
            )
        )
        cur_y += block_h + cue_gap

    return layouts


def _clear_cpu_layout_asset_cache() -> None:
    global _CPU_LAYOUT_ASSET_CACHE_BYTES
    _CPU_LAYOUT_ASSET_CACHE.clear()
    _CPU_LAYOUT_ASSET_CACHE_BYTES = 0


def _get_cpu_layout_assets(layout: RenderedCueLayout):
    global _CPU_LAYOUT_ASSET_CACHE_BYTES
    key = id(layout)
    cached = _CPU_LAYOUT_ASSET_CACHE.get(key)
    if cached is not None:
        _CPU_LAYOUT_ASSET_CACHE.move_to_end(key)
        return cached[1]

    pad = 28
    active_px = int(round(layout.font_size * 1.045))
    line_height = int(layout.font_size * 1.32)
    active_line_height = int(layout.font_size * 1.045 * 1.32)
    base_sprite = draw_lines_rgba(
        layout.pane_width,
        layout.sprite_height,
        layout.lines,
        pad,
        pad,
        line_height + layout.line_spacing,
        layout.font_path,
        layout.font_size,
        (*layout.inactive_color, 225),
        align=layout.text_align,
        right_x=layout.pane_width - pad,
    )
    raw_active = draw_lines_rgba(
        layout.pane_width,
        layout.active_height,
        layout.lines,
        pad,
        pad,
        active_line_height + layout.line_spacing,
        layout.font_path,
        active_px,
        (*layout.active_color, 255),
        align=layout.text_align,
        right_x=layout.pane_width - pad,
    )

    if layout.crisp_active:
        shadow_raw = draw_lines_rgba(
            layout.pane_width,
            layout.active_height,
            layout.lines,
            pad,
            pad + 2,
            active_line_height + layout.line_spacing,
            layout.font_path,
            active_px,
            (0, 0, 0, 175),
            align=layout.text_align,
            right_x=layout.pane_width - pad,
        ).filter(ImageFilter.GaussianBlur(radius=2.0))
        active = np.asarray(Image.alpha_composite(shadow_raw, raw_active), dtype=np.uint8).copy()
    else:
        glow = raw_active.filter(ImageFilter.GaussianBlur(radius=10.0))
        glow.putalpha(glow.getchannel("A").point(lambda value: int(value * 0.38)))
        soft = raw_active.filter(ImageFilter.GaussianBlur(radius=1.3))
        soft.putalpha(soft.getchannel("A").point(lambda value: int(value * layout.active_opacity)))
        active = np.asarray(Image.alpha_composite(glow, soft), dtype=np.uint8).copy()

    sprites = {}
    for blur in (1.3, 1.7, 2.2, 2.7, 3.2):
        image = base_sprite.filter(ImageFilter.GaussianBlur(radius=blur))
        rgba = np.asarray(image, dtype=np.uint8).copy()
        sprites[blur] = (rgba[..., :3], rgba[..., 3:4])

    assets = (sprites, active[..., :3], active[..., 3:4])
    size_bytes = sum(array.nbytes for pair in sprites.values() for array in pair)
    size_bytes += assets[1].nbytes + assets[2].nbytes
    _CPU_LAYOUT_ASSET_CACHE[key] = (layout, assets, size_bytes)
    _CPU_LAYOUT_ASSET_CACHE_BYTES += size_bytes
    while (
        _CPU_LAYOUT_ASSET_CACHE_BYTES > _CPU_LAYOUT_ASSET_CACHE_LIMIT
        and len(_CPU_LAYOUT_ASSET_CACHE) > 1
    ):
        _, (_, _, removed_bytes) = _CPU_LAYOUT_ASSET_CACHE.popitem(last=False)
        _CPU_LAYOUT_ASSET_CACHE_BYTES -= removed_bytes
    return assets


def _clear_gpu_layout_asset_cache() -> None:
    global _GPU_LAYOUT_ASSET_CACHE_BYTES
    _GPU_LAYOUT_ASSET_CACHE.clear()
    _GPU_LAYOUT_ASSET_CACHE_BYTES = 0


def _get_gpu_layout_assets(layout: RenderedCueLayout):
    global _GPU_LAYOUT_ASSET_CACHE_BYTES
    key = id(layout)
    cached = _GPU_LAYOUT_ASSET_CACHE.get(key)
    if cached is not None:
        _GPU_LAYOUT_ASSET_CACHE.move_to_end(key)
        return cached[1]

    pad = 28
    active_px = int(round(layout.font_size * 1.045))
    line_height = int(layout.font_size * 1.32)
    active_line_height = int(layout.font_size * 1.045 * 1.32)
    base_sprite = draw_lines_rgba(
        layout.pane_width,
        layout.sprite_height,
        layout.lines,
        pad,
        pad,
        line_height + layout.line_spacing,
        layout.font_path,
        layout.font_size,
        (*layout.inactive_color, 225),
        align=layout.text_align,
        right_x=layout.pane_width - pad,
    )
    raw_active = draw_lines_rgba(
        layout.pane_width,
        layout.active_height,
        layout.lines,
        pad,
        pad,
        active_line_height + layout.line_spacing,
        layout.font_path,
        active_px,
        (*layout.active_color, 255),
        align=layout.text_align,
        right_x=layout.pane_width - pad,
    )
    dev = torch.device("cuda")
    base_nchw = (
        torch.from_numpy(np.asarray(base_sprite, dtype=np.float32))
        .to(dev)
        .permute(2, 0, 1)
        .unsqueeze(0)
    )
    sprites = {}
    for blur in (1.3, 1.7, 2.2, 2.7, 3.2):
        blurred = _gpu_gaussian_blur_nchw(base_nchw, blur).squeeze(0).permute(1, 2, 0)
        sprites[blur] = (
            blurred[..., :3].contiguous(),
            (blurred[..., 3:4] / 255.0).clamp(0.0, 1.0).contiguous(),
        )

    if layout.crisp_active:
        shadow_raw = draw_lines_rgba(
            layout.pane_width,
            layout.active_height,
            layout.lines,
            pad,
            pad + 2,
            active_line_height + layout.line_spacing,
            layout.font_path,
            active_px,
            (0, 0, 0, 175),
            align=layout.text_align,
            right_x=layout.pane_width - pad,
        ).filter(ImageFilter.GaussianBlur(radius=2.0))
        crisp_arr = np.asarray(Image.alpha_composite(shadow_raw, raw_active), dtype=np.float32)
        active_rgb = torch.from_numpy(crisp_arr[..., :3].copy()).to(dev).contiguous()
        active_alpha = torch.from_numpy((crisp_arr[..., 3:4] / 255.0).copy()).to(dev).clamp(0.0, 1.0).contiguous()
    else:
        raw_nchw = (
            torch.from_numpy(np.asarray(raw_active, dtype=np.float32))
            .to(dev)
            .permute(2, 0, 1)
            .unsqueeze(0)
        )
        glow = _gpu_gaussian_blur_nchw(raw_nchw, 10.0).squeeze(0).permute(1, 2, 0)
        glow_rgb = glow[..., :3]
        glow_alpha = (glow[..., 3:4] / 255.0 * 0.38).clamp(0.0, 1.0)
        soft = _gpu_gaussian_blur_nchw(raw_nchw, 1.3).squeeze(0).permute(1, 2, 0)
        soft_rgb = soft[..., :3]
        soft_alpha = (soft[..., 3:4] / 255.0 * layout.active_opacity).clamp(0.0, 1.0)
        active_alpha = (soft_alpha + glow_alpha * (1.0 - soft_alpha)).clamp(0.0, 1.0)
        active_rgb = (
            (soft_rgb * soft_alpha + glow_rgb * glow_alpha * (1.0 - soft_alpha))
            / active_alpha.clamp(min=1e-6)
        ).clamp(0.0, 255.0).contiguous()
        active_alpha = active_alpha.contiguous()
    assets = (sprites, active_rgb, active_alpha)
    size_bytes = sum(
        tensor.numel() * tensor.element_size()
        for pair in sprites.values()
        for tensor in pair
    )
    size_bytes += sum(
        tensor.numel() * tensor.element_size() for tensor in (active_rgb, active_alpha)
    )
    _GPU_LAYOUT_ASSET_CACHE[key] = (layout, assets, size_bytes)
    _GPU_LAYOUT_ASSET_CACHE_BYTES += size_bytes
    while (
        _GPU_LAYOUT_ASSET_CACHE_BYTES > _GPU_LAYOUT_ASSET_CACHE_LIMIT
        and len(_GPU_LAYOUT_ASSET_CACHE) > 1
    ):
        _, (_, _, removed_bytes) = _GPU_LAYOUT_ASSET_CACHE.popitem(last=False)
        _GPU_LAYOUT_ASSET_CACHE_BYTES -= removed_bytes
    return assets
