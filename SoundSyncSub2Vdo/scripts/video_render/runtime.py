"""Runtime capability detection, shared caches, and rollback-flag lookup."""

import math
import subprocess
import sys
from pathlib import Path
from typing import Dict, Tuple

import numpy as np

# Points to SoundSyncSub2Vdo/scripts/ (same as make_video.py's parent).
SCRIPT_DIR = Path(__file__).resolve().parent.parent

try:
    from PyQt6.QtCore import Qt
    from PyQt6.QtGui import (
        QColor,
        QFont,
        QFontDatabase,
        QFontMetrics,
        QGuiApplication,
        QImage,
        QPainter,
    )

    HAS_PYQT6 = True
except Exception:
    Qt = None
    QColor = None
    QFont = None
    QFontDatabase = None
    QFontMetrics = None
    QGuiApplication = None
    QImage = None
    QPainter = None
    HAS_PYQT6 = False

try:
    import torch
    import torch.nn.functional as F

    if torch.cuda.is_available():
        # Smoke-test kernel execution (e.g. RTX 5070/5080 Blackwell requires cu128+).
        _ = (torch.zeros(1, device="cuda") + 1).item()
        HAS_CUDA_TORCH = True
    else:
        HAS_CUDA_TORCH = False
except Exception:
    torch = None
    F = None
    HAS_CUDA_TORCH = False


def get_rollback_flag(name: str, default):
    """Read a rollback constant from make_video (or __main__ when run as CLI)."""
    for mod_name in ("make_video", "__main__"):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, name):
            return getattr(mod, name)
    return default


_SHARED_GRID_CACHE: Dict[
    Tuple[int, int, int, int],
    Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray],
] = {}
_SHARED_GPU_GRID_CACHE: Dict[Tuple[int, int, int, int], Tuple] = {}
_GAUSSIAN_KERNEL_CACHE: Dict[float, Tuple] = {}


def _get_shared_grids(width: int, height: int, lw: int, lh: int):
    key = (width, height, lw, lh)
    cached = _SHARED_GRID_CACHE.get(key)
    if cached is not None:
        return cached
    yy, xx = np.mgrid[0:lh, 0:lw].astype(np.float32)
    dist = np.sqrt(
        ((xx - lw * 0.5) / (lw * 0.5)) ** 2
        + ((yy - lh * 0.45) / (lh * 0.5)) ** 2
    )
    vig_alpha = np.clip(0.04 + 0.48 * np.clip(dist, 0.0, 1.0), 0.04, 0.52)
    vig_mul = (1.0 - vig_alpha)[..., None].astype(np.float32)
    rng = np.random.default_rng(42)
    grain = rng.normal(0.0, 4.0, size=(height, width, 1)).astype(np.int16)
    _SHARED_GRID_CACHE[key] = (yy, xx, vig_mul, grain)
    return _SHARED_GRID_CACHE[key]


def _get_shared_gpu_grids(width: int, height: int, lw: int, lh: int):
    key = (width, height, lw, lh)
    cached = _SHARED_GPU_GRID_CACHE.get(key)
    if cached is not None:
        return cached
    yy, xx, vig_mul, grain = _get_shared_grids(width, height, lw, lh)
    dev = torch.device("cuda")
    res = (
        torch.from_numpy(xx).to(dev),
        torch.from_numpy(yy).to(dev),
        torch.from_numpy(vig_mul).to(dev),
        torch.from_numpy(grain.astype(np.float32)).to(dev),
    )
    _SHARED_GPU_GRID_CACHE[key] = res
    return res


def _gpu_gaussian_blur_nchw(nchw, radius: float):
    """Separable 2D Gaussian blur on CUDA NCHW (1, 4, H, W) tensor matching Pillow sigma=radius."""
    if radius <= 0.05:
        return nchw
    dev = nchw.device
    key = round(float(radius), 3)
    cached = _GAUSSIAN_KERNEL_CACHE.get(key)
    if cached is None:
        sigma = float(radius)
        k_rad = max(1, int(math.ceil(sigma * 3.0)))
        xs = torch.arange(-k_rad, k_rad + 1, device=dev, dtype=torch.float32)
        k1d = torch.exp(-0.5 * (xs / sigma) ** 2)
        k1d = k1d / k1d.sum()
        kh = k1d.view(1, 1, 1, -1).expand(4, 1, 1, -1).contiguous()
        kv = k1d.view(1, 1, -1, 1).expand(4, 1, -1, 1).contiguous()
        cached = (kh, kv, k_rad)
        _GAUSSIAN_KERNEL_CACHE[key] = cached
    kh, kv, k_rad = cached
    x = F.conv2d(nchw, kh, padding=(0, k_rad), groups=4)
    return F.conv2d(x, kv, padding=(k_rad, 0), groups=4)


def clear_gpu_grid_caches() -> None:
    _SHARED_GPU_GRID_CACHE.clear()
    _GAUSSIAN_KERNEL_CACHE.clear()


def has_nvenc() -> bool:
    try:
        out = subprocess.check_output(
            ["ffmpeg", "-hide_banner", "-encoders"],
            text=True,
            encoding="utf-8",
            errors="replace",
            stderr=subprocess.DEVNULL,
        )
        return "h264_nvenc" in out
    except Exception:
        return False


def gpu_rgb_to_yuv420p_bytes(frame) -> bytes:
    if torch is None or F is None or not frame.is_cuda:
        raise RuntimeError("GPU RGB-to-YUV conversion requires a CUDA frame")
    height, width, channels = frame.shape
    if channels != 3 or width % 2 or height % 2:
        raise ValueError(f"YUV420p requires an even-sized RGB frame, got {width}x{height}")

    rgb = frame.to(dtype=torch.float32).clamp(0.0, 255.0)
    red, green, blue = rgb.unbind(dim=2)
    y = 16.0 + 0.182586 * red + 0.614231 * green + 0.062007 * blue
    u = 128.0 - 0.100644 * red - 0.338572 * green + 0.439216 * blue
    v = 128.0 + 0.439216 * red - 0.398942 * green - 0.040274 * blue
    u = F.avg_pool2d(u[None, None], kernel_size=2, stride=2).squeeze(0).squeeze(0)
    v = F.avg_pool2d(v[None, None], kernel_size=2, stride=2).squeeze(0).squeeze(0)
    planes = torch.cat(
        (
            y.round().clamp(16, 235).to(torch.uint8).reshape(-1),
            u.round().clamp(16, 240).to(torch.uint8).reshape(-1),
            v.round().clamp(16, 240).to(torch.uint8).reshape(-1),
        )
    )
    return planes.cpu().numpy().tobytes()
