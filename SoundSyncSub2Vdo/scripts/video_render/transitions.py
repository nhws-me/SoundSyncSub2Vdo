"""Layout geometry, rounded card builder, and CPU/GPU layout transitions."""

from pathlib import Path
from typing import Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .runtime import F, torch
from .themes import transition_motion_shift


def is_full_bg_layout(layout: str) -> bool:
    return layout in ("full-bg", "full-bg-blur")


def make_rounded_card(photo_path: Path, size: int, radius: int = 24) -> Image.Image:
    """Crop/resize photo to a square rounded-corner card, preserving PNG alpha if present."""
    img = Image.open(photo_path).convert("RGBA")
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 4 if h > w else (h - side) // 2  # favor portrait face
    img = img.crop((left, top, left + side, top + side)).resize((size, size), Image.Resampling.LANCZOS)

    orig_alpha = img.getchannel("A")
    has_transparency = orig_alpha.getextrema()[0] < 250

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle((0, 0, size, size), radius=radius, fill=255)
    # Combine original PNG alpha with rounded-corner mask so transparent PNGs stay transparent
    combined_alpha = Image.fromarray(
        ((np.asarray(orig_alpha, dtype=np.float32) * np.asarray(mask, dtype=np.float32)) / 255.0).astype(np.uint8),
        mode="L",
    )
    img.putalpha(combined_alpha)

    # Subtle drop shadow: follow PNG silhouette when transparent, rounded rect when opaque
    pad = 24
    shadow = Image.new("RGBA", (size + pad * 2, size + pad * 2), (0, 0, 0, 0))
    if has_transparency:
        sil_alpha = combined_alpha.point(lambda a: int(a * 0.42))
        sil = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        sil.putalpha(sil_alpha)
        shadow.alpha_composite(sil, dest=(pad, pad + 6))
    else:
        sdraw = ImageDraw.Draw(shadow)
        sdraw.rounded_rectangle((pad, pad + 6, pad + size, pad + 6 + size), radius=radius, fill=(0, 0, 0, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=14))
    shadow.alpha_composite(img, dest=(pad, pad))
    return shadow


def layout_geometry(mode: str, eff_layout: str) -> Tuple[int, int, int, int, int, int, float]:
    if mode == "long":
        width, height = 1920, 1080
        if eff_layout == "card-right":
            pane_x, pane_y = int(width * 0.04), int(height * 0.05)
            pane_w, pane_h = int(width * 0.52), int(height * 0.90)
            focus_y = 0.42
        elif eff_layout == "card-left":
            pane_x, pane_y = int(width * 0.43), int(height * 0.05)
            pane_w, pane_h = int(width * 0.52), int(height * 0.90)
            focus_y = 0.42
        elif eff_layout == "mini-top":
            pane_x, pane_y = int(width * 0.06), int(height * 0.21)
            pane_w, pane_h = int(width * 0.88), int(height * 0.75)
            focus_y = 0.22
        elif eff_layout == "card-top":
            pane_x, pane_y = int(width * 0.06), int(height * 0.42)
            pane_w, pane_h = int(width * 0.88), int(height * 0.54)
            focus_y = 0.30
        elif is_full_bg_layout(eff_layout):
            pane_x, pane_y = int(width * 0.08), int(height * 0.12)
            pane_w, pane_h = int(width * 0.84), int(height * 0.76)
            focus_y = 0.45
        else:  # blend
            pane_x, pane_y = int(width * 0.45), int(height * 0.05)
            pane_w, pane_h = int(width * 0.52), int(height * 0.90)
            focus_y = 0.42
        return width, height, pane_x, pane_y, pane_w, pane_h, focus_y
    elif mode == "vertical":
        width, height = 1080, 1920
        if eff_layout == "mini-top":
            pane_x, pane_y = int(width * 0.05), int(height * 0.16)
            pane_w, pane_h = int(width * 0.90), int(height * 0.78)
            focus_y = 0.24
        elif eff_layout == "card-top":
            pane_x, pane_y = int(width * 0.05), int(height * 0.36)
            pane_w, pane_h = int(width * 0.90), int(height * 0.58)
            focus_y = 0.26
        elif is_full_bg_layout(eff_layout):
            pane_x, pane_y = int(width * 0.07), int(height * 0.14)
            pane_w, pane_h = int(width * 0.86), int(height * 0.64)
            focus_y = 0.36
        else:  # blend
            pane_x, pane_y = int(width * 0.05), int(height * 0.34)
            pane_w, pane_h = int(width * 0.90), int(height * 0.60)
            focus_y = 0.28
        return width, height, pane_x, pane_y, pane_w, pane_h, focus_y
    else:
        width, height = 1080, 1080
        if eff_layout == "mini-top":
            pane_x, pane_y = int(width * 0.04), int(height * 0.20)
            pane_w, pane_h = int(width * 0.92), int(height * 0.77)
            focus_y = 0.25
        elif eff_layout == "card-top":
            pane_x, pane_y = int(width * 0.04), int(height * 0.46)
            pane_w, pane_h = int(width * 0.92), int(height * 0.52)
            focus_y = 0.28
        elif is_full_bg_layout(eff_layout):
            pane_x, pane_y = int(width * 0.06), int(height * 0.12)
            pane_w, pane_h = int(width * 0.88), int(height * 0.76)
            focus_y = 0.45
        else:  # blend
            pane_x, pane_y = int(width * 0.04), int(height * 0.25)
            pane_w, pane_h = int(width * 0.92), int(height * 0.72)
            focus_y = 0.34
        return width, height, pane_x, pane_y, pane_w, pane_h, focus_y


def _composite_rgba_onto_rgb(
    bg_arr: np.ndarray,
    rgba_img: Image.Image,
    dest_x: int,
    dest_y: int,
    weight: float,
) -> None:
    """Alpha-composite an RGBA PIL image onto RGB float32/uint8 array with bounds clipping."""
    if weight <= 0.001:
        return
    fh, fw = bg_arr.shape[:2]
    iw, ih = rgba_img.size
    x1 = max(0, dest_x)
    y1 = max(0, dest_y)
    x2 = min(fw, dest_x + iw)
    y2 = min(fh, dest_y + ih)
    if x2 <= x1 or y2 <= y1:
        return
    sx1, sy1 = x1 - dest_x, y1 - dest_y
    sx2, sy2 = sx1 + (x2 - x1), sy1 + (y2 - y1)
    src = np.asarray(rgba_img, dtype=np.float32)[sy1:sy2, sx1:sx2]
    a = (src[..., 3:4] / 255.0) * weight
    patch = bg_arr[y1:y2, x1:x2]
    bg_arr[y1:y2, x1:x2] = patch * (1.0 - a) + src[..., :3] * a


def _composite_blend_portrait(
    bg_arr: np.ndarray,
    bd: "AnimatedBackdrop",
    dest_x: int,
    dest_y: int,
    dest_w: int,
    dest_h: int,
    weight: float,
) -> None:
    """Resize and luminosity-blend portrait onto RGB float32 array at arbitrary rect."""
    if weight <= 0.001 or dest_w <= 0 or dest_h <= 0:
        return
    fh, fw = bg_arr.shape[:2]
    x1 = max(0, dest_x)
    y1 = max(0, dest_y)
    x2 = min(fw, dest_x + dest_w)
    y2 = min(fh, dest_y + dest_h)
    if x2 <= x1 or y2 <= y1:
        return
    luma_img = Image.fromarray(bd.p_luma[..., 0], mode="F").resize((dest_w, dest_h), Image.Resampling.BILINEAR)
    alpha_img = Image.fromarray(bd.p_alpha[..., 0], mode="F").resize((dest_w, dest_h), Image.Resampling.BILINEAR)
    sx1, sy1 = x1 - dest_x, y1 - dest_y
    sx2, sy2 = sx1 + (x2 - x1), sy1 + (y2 - y1)
    luma = np.asarray(luma_img, dtype=np.float32)[sy1:sy2, sx1:sx2, None]
    a = np.asarray(alpha_img, dtype=np.float32)[sy1:sy2, sx1:sx2, None] * weight
    patch = bg_arr[y1:y2, x1:x2]
    bg_luma = (0.299 * patch[..., 0:1] + 0.587 * patch[..., 1:2] + 0.114 * patch[..., 2:3])
    lum_patch = np.clip(patch + (luma - bg_luma), 0.0, 255.0)
    bg_arr[y1:y2, x1:x2] = np.clip(patch * (1.0 - a) + lum_patch * a, 0.0, 255.0)


def _ensure_gpu_transition_assets(bd: "AnimatedBackdrop") -> None:
    if getattr(bd, "_gpu_trans_ready", False):
        return
    dev = torch.device("cuda")
    if bd.card_img is not None:
        arr = np.asarray(bd.card_img, dtype=np.float32)
        bd._card_img_t = torch.from_numpy(arr).to(dev)
    else:
        bd._card_img_t = None
    if bd.text_overlay is not None:
        arr = np.asarray(bd.text_overlay, dtype=np.float32)
        bd._text_ov_t = torch.from_numpy(arr).to(dev)
    else:
        bd._text_ov_t = None
    bd._gpu_trans_ready = True


def _gpu_composite_rgba(bg_t, rgba_t, dest_x: int, dest_y: int, weight: float) -> None:
    if weight <= 0.001 or rgba_t is None:
        return
    fh, fw = bg_t.shape[0], bg_t.shape[1]
    ih, iw = rgba_t.shape[0], rgba_t.shape[1]
    x1 = max(0, dest_x)
    y1 = max(0, dest_y)
    x2 = min(fw, dest_x + iw)
    y2 = min(fh, dest_y + ih)
    if x2 <= x1 or y2 <= y1:
        return
    sx1, sy1 = x1 - dest_x, y1 - dest_y
    sx2, sy2 = sx1 + (x2 - x1), sy1 + (y2 - y1)
    src = rgba_t[sy1:sy2, sx1:sx2]
    a = (src[..., 3:4] / 255.0) * weight
    patch = bg_t[y1:y2, x1:x2]
    bg_t[y1:y2, x1:x2] = (patch * (1.0 - a) + src[..., :3] * a).clamp(0.0, 255.0)


def _gpu_composite_blend_portrait(
    bg_t,
    bd: "AnimatedBackdrop",
    dest_x: int,
    dest_y: int,
    dest_w: int,
    dest_h: int,
    weight: float,
) -> None:
    if weight <= 0.001 or dest_w <= 0 or dest_h <= 0:
        return
    fh, fw = bg_t.shape[0], bg_t.shape[1]
    x1 = max(0, dest_x)
    y1 = max(0, dest_y)
    x2 = min(fw, dest_x + dest_w)
    y2 = min(fh, dest_y + dest_h)
    if x2 <= x1 or y2 <= y1:
        return
    luma_nchw = bd.p_luma_t.permute(2, 0, 1).unsqueeze(0)
    alp_nchw = bd.p_alpha_t.permute(2, 0, 1).unsqueeze(0)
    luma_rs = F.interpolate(luma_nchw, size=(dest_h, dest_w), mode="bilinear", align_corners=False).squeeze(0).permute(1, 2, 0)
    alp_rs = F.interpolate(alp_nchw, size=(dest_h, dest_w), mode="bilinear", align_corners=False).squeeze(0).permute(1, 2, 0)
    sx1, sy1 = x1 - dest_x, y1 - dest_y
    sx2, sy2 = sx1 + (x2 - x1), sy1 + (y2 - y1)
    luma = luma_rs[sy1:sy2, sx1:sx2]
    a = alp_rs[sy1:sy2, sx1:sx2] * weight
    patch = bg_t[y1:y2, x1:x2]
    bg_luma = 0.299 * patch[..., 0:1] + 0.587 * patch[..., 1:2] + 0.114 * patch[..., 2:3]
    lum_patch = (patch + (luma - bg_luma)).clamp(0.0, 255.0)
    bg_t[y1:y2, x1:x2] = (patch * (1.0 - a) + lum_patch * a).clamp(0.0, 255.0)


def _render_layout_transition_gpu(
    bg_t,
    bd_a: "AnimatedBackdrop",
    bd_b: "AnimatedBackdrop",
    alpha: float,
    motion_offset: Tuple[float, float] = (0.0, 0.0),
):
    out = bg_t.clone()
    bd_a.ensure_gpu_overlay()
    bd_b.ensure_gpu_overlay()
    _ensure_gpu_transition_assets(bd_a)
    _ensure_gpu_transition_assets(bd_b)
    ax, ay, aw, ah = bd_a.photo_rect
    bx, by, bw, bh = bd_b.photo_rect

    motion_x, motion_y = transition_motion_shift(alpha, motion_offset)
    cur_x = int(round(ax + (bx - ax) * alpha)) + motion_x
    cur_y = int(round(ay + (by - ay) * alpha)) + motion_y
    cur_w = max(16, int(round(aw + (bw - aw) * alpha)))
    cur_h = max(16, int(round(ah + (bh - ah) * alpha)))

    tax, tay = bd_a.text_anchor
    tbx, tby = bd_b.text_anchor
    tdx = tbx - tax
    tdy = tby - tay

    w_a = 1.0 - alpha
    if bd_a.layout == "blend":
        _gpu_composite_blend_portrait(out, bd_a, cur_x, cur_y, cur_w, cur_h, w_a)
    elif bd_a._card_img_t is not None:
        pad_a = int(round(bd_a.card_pad * (cur_w / max(1, aw))))
        c_nchw = bd_a._card_img_t.permute(2, 0, 1).unsqueeze(0)
        card_a = F.interpolate(c_nchw, size=(cur_h + pad_a * 2, cur_w + pad_a * 2), mode="bilinear", align_corners=False).squeeze(0).permute(1, 2, 0)
        _gpu_composite_rgba(out, card_a, cur_x - pad_a, cur_y - pad_a, w_a)
        _gpu_composite_rgba(out, bd_a._text_ov_t, int(round(tdx * alpha)) + motion_x, int(round(tdy * alpha)) + motion_y, w_a)

    w_b = alpha
    if bd_b.layout == "blend":
        _gpu_composite_blend_portrait(out, bd_b, cur_x, cur_y, cur_w, cur_h, w_b)
    elif bd_b._card_img_t is not None:
        pad_b = int(round(bd_b.card_pad * (cur_w / max(1, bw))))
        c_nchw = bd_b._card_img_t.permute(2, 0, 1).unsqueeze(0)
        card_b = F.interpolate(c_nchw, size=(cur_h + pad_b * 2, cur_w + pad_b * 2), mode="bilinear", align_corners=False).squeeze(0).permute(1, 2, 0)
        _gpu_composite_rgba(out, card_b, cur_x - pad_b, cur_y - pad_b, w_b)
        _gpu_composite_rgba(
            out,
            bd_b._text_ov_t,
            int(round(-tdx * (1.0 - alpha))) + motion_x,
            int(round(-tdy * (1.0 - alpha))) + motion_y,
            w_b,
        )

    return out


def _render_layout_transition(
    bg_rgb_arr: np.ndarray,
    bd_a: "AnimatedBackdrop",
    bd_b: "AnimatedBackdrop",
    alpha: float,
    motion_offset: Tuple[float, float] = (0.0, 0.0),
) -> np.ndarray:
    """Morph/transform photo, card, and title/speaker smoothly between any two layouts."""
    out = bg_rgb_arr.astype(np.float32).copy()
    ax, ay, aw, ah = bd_a.photo_rect
    bx, by, bw, bh = bd_b.photo_rect

    # Interpolated shared photo/card rect so every layout morphs & glides smoothly
    motion_x, motion_y = transition_motion_shift(alpha, motion_offset)
    cur_x = int(round(ax + (bx - ax) * alpha)) + motion_x
    cur_y = int(round(ay + (by - ay) * alpha)) + motion_y
    cur_w = max(16, int(round(aw + (bw - aw) * alpha)))
    cur_h = max(16, int(round(ah + (bh - ah) * alpha)))

    tax, tay = bd_a.text_anchor
    tbx, tby = bd_b.text_anchor
    tdx = tbx - tax
    tdy = tby - tay

    # Layer A (fading out while transforming toward B's position/size)
    w_a = 1.0 - alpha
    if bd_a.layout == "blend":
        _composite_blend_portrait(out, bd_a, cur_x, cur_y, cur_w, cur_h, w_a)
    elif bd_a.card_img is not None:
        pad_a = int(round(bd_a.card_pad * (cur_w / max(1, aw))))
        card_a = bd_a.card_img.resize((cur_w + pad_a * 2, cur_h + pad_a * 2), Image.Resampling.BILINEAR)
        _composite_rgba_onto_rgb(out, card_a, cur_x - pad_a, cur_y - pad_a, w_a)
        if bd_a.text_overlay is not None:
            _composite_rgba_onto_rgb(out, bd_a.text_overlay, int(round(tdx * alpha)) + motion_x, int(round(tdy * alpha)) + motion_y, w_a)

    # Layer B (fading in while arriving from A's position/size into B's position/size)
    w_b = alpha
    if bd_b.layout == "blend":
        _composite_blend_portrait(out, bd_b, cur_x, cur_y, cur_w, cur_h, w_b)
    elif bd_b.card_img is not None:
        pad_b = int(round(bd_b.card_pad * (cur_w / max(1, bw))))
        card_b = bd_b.card_img.resize((cur_w + pad_b * 2, cur_h + pad_b * 2), Image.Resampling.BILINEAR)
        _composite_rgba_onto_rgb(out, card_b, cur_x - pad_b, cur_y - pad_b, w_b)
        if bd_b.text_overlay is not None:
            _composite_rgba_onto_rgb(
                out,
                bd_b.text_overlay,
                int(round(-tdx * (1.0 - alpha)) + motion_x),
                int(round(-tdy * (1.0 - alpha)) + motion_y),
                w_b,
            )

    return np.clip(out, 0, 255).astype(np.uint8)
