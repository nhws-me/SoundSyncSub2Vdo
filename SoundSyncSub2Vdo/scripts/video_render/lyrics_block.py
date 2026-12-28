"""Block-by-block lyrics page grouper and CPU/GPU compositor (`lyrics-block` mode)."""

from collections import OrderedDict
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from .runtime import torch
from .text import Cue, batch_tokenize_thai, draw_lines_rgba, make_qt_font, wrap_text


@dataclass
class LyricsBlockPage:
    cue_indices: List[int]
    cue_lines: List[List[str]]
    start: float
    end: float
    total_lines: int


def group_cues_into_blocks(
    cues: List[Cue],
    font_path: str,
    font_size: int,
    pane_w: int,
    pane_h: int,
    line_spacing: int = 12,
    max_lines: int = 7,
    silence_split_secs: float = 2.0,
    backdrop: bool = False,
) -> List[LyricsBlockPage]:
    """
    Auto-group consecutive cues into pages (~5-7 lines fitting `pane_h`),
    splitting early when a long silence gap (`>= silence_split_secs`) occurs.
    """
    if not cues:
        return []

    pad_x = 44 if backdrop else 28
    pad_y = 32 if backdrop else 20
    max_text_w = max(120, pane_w - pad_x * 2)
    line_h = int(round(font_size * 1.32))
    line_step = line_h + line_spacing
    cue_gap = max(14, int(round(font_size * 0.34)))
    usable_h = max(line_step * 2, int(pane_h * 0.84) - pad_y * 2)

    pil_font = ImageFont.truetype(font_path, font_size)
    qfont = make_qt_font(font_path, font_size)
    batch_tokenize_thai([p for c in cues for p in c.text.split("\n") if p])

    wrapped_per_cue: List[List[str]] = [
        wrap_text(c.text, pil_font, max_text_w, qfont=qfont) for c in cues
    ]

    pages: List[LyricsBlockPage] = []
    cur_indices: List[int] = []
    cur_cue_lines: List[List[str]] = []
    cur_lines = 0
    cur_h = 0

    def _flush() -> None:
        nonlocal cur_indices, cur_cue_lines, cur_lines, cur_h
        if not cur_indices:
            return
        pages.append(
            LyricsBlockPage(
                cue_indices=cur_indices,
                cue_lines=cur_cue_lines,
                start=cues[cur_indices[0]].start,
                end=cues[cur_indices[-1]].end,
                total_lines=cur_lines,
            )
        )
        cur_indices = []
        cur_cue_lines = []
        cur_lines = 0
        cur_h = 0

    for idx, cue in enumerate(cues):
        lines = wrapped_per_cue[idx]
        n_lines = max(1, len(lines))
        c_h = n_lines * line_h + max(0, n_lines - 1) * line_spacing

        if cur_indices:
            prev_cue = cues[cur_indices[-1]]
            gap_secs = cue.start - prev_cue.end
            next_lines = cur_lines + n_lines
            next_h = cur_h + cue_gap + c_h
            if (
                gap_secs >= silence_split_secs
                or next_lines > max_lines
                or next_h > usable_h
            ):
                _flush()

        cur_indices.append(idx)
        cur_cue_lines.append(lines)
        cur_h = c_h if cur_lines == 0 else cur_h + cue_gap + c_h
        cur_lines += n_lines

    _flush()
    return pages


class LyricsBlockRenderer:
    """
    Page-based block lyrics renderer (`lyrics-block`):
    - Groups consecutive cues into pages (~5-7 lines fitting pane height, splitting on long silence)
    - Renders all lines in the active page at 100% crisp brightness
    - Optional dark translucent rounded backdrop pill behind the text block
    - Clean fade swap between pages, with LRU caching for CPU and CUDA GPU
    """

    def __init__(
        self,
        cues: List[Cue],
        font_path: str,
        font_size: int = 72,
        line_spacing: int = 12,
        active_rgb: Tuple[int, int, int] = (255, 255, 255),
        text_align: str = "left",
        backdrop: bool = False,
        max_lines: int = 7,
        silence_split_secs: float = 2.0,
    ):
        self.cues = cues
        self.font_path = font_path
        self.font_size = max(32, min(96, int(font_size)))
        self.line_spacing = line_spacing
        self.active_rgb = active_rgb
        self.text_align = text_align if text_align in ("left", "center", "right") else "left"
        self.backdrop = bool(backdrop)
        self.max_lines = max(1, int(max_lines))
        self.silence_split_secs = float(silence_split_secs)

        self._pages_by_dim: Dict[Tuple[int, int], List[LyricsBlockPage]] = {}
        self._last_page_idx: Dict[Tuple[int, int], int] = {}
        self._cpu_cache: OrderedDict[Tuple[int, int, int], Tuple[np.ndarray, np.ndarray, int, int]] = OrderedDict()
        self._gpu_cache: OrderedDict[Tuple[int, int, int], Tuple[object, object, int, int]] = OrderedDict()
        self._cache_limit = 32

    def get_pages(self, pane_w: int, pane_h: int) -> List[LyricsBlockPage]:
        key = (pane_w, pane_h)
        pages = self._pages_by_dim.get(key)
        if pages is None:
            pages = group_cues_into_blocks(
                self.cues,
                self.font_path,
                self.font_size,
                pane_w,
                pane_h,
                line_spacing=self.line_spacing,
                max_lines=self.max_lines,
                silence_split_secs=self.silence_split_secs,
                backdrop=self.backdrop,
            )
            self._pages_by_dim[key] = pages
        return pages

    @staticmethod
    def _page_fade(t: float, page: LyricsBlockPage) -> float:
        dur = max(0.08, page.end - page.start)
        fade_in = min(0.16, dur * 0.20)
        fade_out = min(0.14, dur * 0.20)
        alpha = 1.0
        if fade_in > 0.0 and (t - page.start) < fade_in:
            alpha = min(alpha, max(0.0, (t - page.start) / fade_in))
        if fade_out > 0.0 and (page.end - t) < fade_out:
            alpha = min(alpha, max(0.0, (page.end - t) / fade_out))
        return alpha

    def _find_active_page(
        self, t: float, pane_w: int, pane_h: int
    ) -> Tuple[int, float]:
        pages = self.get_pages(pane_w, pane_h)
        if not pages:
            return -1, 0.0
        dim_key = (pane_w, pane_h)
        start_i = self._last_page_idx.get(dim_key, 0)
        n = len(pages)
        if 0 <= start_i < n:
            p = pages[start_i]
            if p.start <= t <= p.end:
                return start_i, self._page_fade(t, p)
            if start_i + 1 < n:
                p_next = pages[start_i + 1]
                if p_next.start <= t <= p_next.end:
                    self._last_page_idx[dim_key] = start_i + 1
                    return start_i + 1, self._page_fade(t, p_next)
        for i, p in enumerate(pages):
            if p.start <= t <= p.end:
                self._last_page_idx[dim_key] = i
                return i, self._page_fade(t, p)
        return -1, 0.0

    def _render_page_rgba(
        self, page: LyricsBlockPage, pane_w: int, pane_h: int
    ) -> Tuple[Image.Image, int]:
        pad_x = 44 if self.backdrop else 28
        pad_y = 32 if self.backdrop else 20
        line_h = int(round(self.font_size * 1.32))
        line_step = line_h + self.line_spacing
        cue_gap = max(14, int(round(self.font_size * 0.34)))

        content_h = 0
        for ci, lines in enumerate(page.cue_lines):
            n_ln = max(1, len(lines))
            content_h += n_ln * line_h + max(0, n_ln - 1) * self.line_spacing
            if ci < len(page.cue_lines) - 1:
                content_h += cue_gap

        spr_h = min(pane_h, content_h + pad_y * 2)
        text_layer = Image.new("RGBA", (pane_w, spr_h), (0, 0, 0, 0))
        shadow_layer = Image.new("RGBA", (pane_w, spr_h), (0, 0, 0, 0))

        cur_y = pad_y
        right_x = pane_w - pad_x
        for ci, lines in enumerate(page.cue_lines):
            c_sh = draw_lines_rgba(
                pane_w,
                spr_h,
                lines,
                pad_x,
                cur_y + 2,
                line_step,
                self.font_path,
                self.font_size,
                (0, 0, 0, 175),
                align=self.text_align,
                right_x=right_x,
            )
            shadow_layer = Image.alpha_composite(shadow_layer, c_sh)

            c_tx = draw_lines_rgba(
                pane_w,
                spr_h,
                lines,
                pad_x,
                cur_y,
                line_step,
                self.font_path,
                self.font_size,
                (*self.active_rgb, 255),
                align=self.text_align,
                right_x=right_x,
            )
            text_layer = Image.alpha_composite(text_layer, c_tx)
            n_ln = max(1, len(lines))
            cur_y += n_ln * line_h + max(0, n_ln - 1) * self.line_spacing + cue_gap

        shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=2.0))
        crisp_text = Image.alpha_composite(shadow_layer, text_layer)

        if self.backdrop:
            t_arr = np.asarray(text_layer, dtype=np.uint8)
            alpha_mask = t_arr[..., 3] > 10
            ys_nz = np.where(alpha_mask.any(axis=1))[0]
            xs_nz = np.where(alpha_mask.any(axis=0))[0]
            if len(xs_nz) > 0 and len(ys_nz) > 0:
                bx0 = max(6, int(xs_nz[0]) - 28)
                bx1 = min(pane_w - 6, int(xs_nz[-1]) + 28)
                by0 = max(4, int(ys_nz[0]) - 22)
                by1 = min(spr_h - 4, int(ys_nz[-1]) + 22)
            else:
                bx0, by0, bx1, by1 = 12, 8, max(13, pane_w - 12), max(9, spr_h - 8)
            pill_img = Image.new("RGBA", (pane_w, spr_h), (0, 0, 0, 0))
            draw = ImageDraw.Draw(pill_img)
            radius = min(28, max(8, (by1 - by0) // 4))
            draw.rounded_rectangle(
                [bx0, by0, bx1, by1],
                radius=radius,
                fill=(10, 12, 16, 158),
            )
            combined = Image.alpha_composite(pill_img, crisp_text)
        else:
            combined = crisp_text

        y_top = max(0, (pane_h - spr_h) // 2)
        return combined, y_top

    def _get_cpu_sprite(
        self, page_idx: int, pane_w: int, pane_h: int
    ) -> Tuple[np.ndarray, np.ndarray, int, int]:
        key = (page_idx, pane_w, pane_h)
        cached = self._cpu_cache.get(key)
        if cached is not None:
            self._cpu_cache.move_to_end(key)
            return cached
        pages = self.get_pages(pane_w, pane_h)
        img, y_top = self._render_page_rgba(pages[page_idx], pane_w, pane_h)
        arr = np.asarray(img, dtype=np.float32)
        rgb = arr[..., :3].copy()
        alp = (arr[..., 3:4] / 255.0).copy()
        entry = (rgb, alp, y_top, img.height)
        self._cpu_cache[key] = entry
        while len(self._cpu_cache) > self._cache_limit:
            self._cpu_cache.popitem(last=False)
        return entry

    def _get_gpu_sprite(self, page_idx: int, pane_w: int, pane_h: int, dev):
        key = (page_idx, pane_w, pane_h)
        cached = self._gpu_cache.get(key)
        if cached is not None:
            self._gpu_cache.move_to_end(key)
            return cached
        pages = self.get_pages(pane_w, pane_h)
        img, y_top = self._render_page_rgba(pages[page_idx], pane_w, pane_h)
        arr = np.asarray(img, dtype=np.float32)
        rgb_t = torch.from_numpy(arr[..., :3].copy()).to(dev)
        alp_t = torch.from_numpy((arr[..., 3:4] / 255.0).copy()).to(dev)
        entry = (rgb_t, alp_t, y_top, img.height)
        self._gpu_cache[key] = entry
        while len(self._gpu_cache) > self._cache_limit:
            self._gpu_cache.popitem(last=False)
        return entry

    def composite_arr(
        self,
        bg_arr: np.ndarray,
        t: float,
        pane_x: int,
        pane_y: int,
        pane_w: int,
        pane_h: int,
    ) -> np.ndarray:
        page_idx, page_alpha = self._find_active_page(t, pane_w, pane_h)
        if page_idx < 0 or page_alpha <= 0.01:
            return bg_arr
        rgb, alp, y_top, spr_h = self._get_cpu_sprite(page_idx, pane_w, pane_h)
        src_y0 = max(0, -y_top)
        src_y1 = min(spr_h, pane_h - y_top)
        if src_y1 <= src_y0:
            return bg_arr
        dst_y0 = pane_y + y_top + src_y0
        dst_y1 = pane_y + y_top + src_y1
        dst_x0 = pane_x
        dst_x1 = pane_x + min(pane_w, rgb.shape[1])
        src_w = dst_x1 - dst_x0
        a_slice = alp[src_y0:src_y1, :src_w, :] * page_alpha
        r_slice = rgb[src_y0:src_y1, :src_w, :]
        dst_patch = bg_arr[dst_y0:dst_y1, dst_x0:dst_x1].astype(np.float32)
        bg_arr[dst_y0:dst_y1, dst_x0:dst_x1] = np.clip(
            dst_patch * (1.0 - a_slice) + r_slice * a_slice,
            0,
            255,
        ).astype(np.uint8)
        return bg_arr

    def composite_gpu(
        self,
        bg_t,
        t: float,
        pane_x: int,
        pane_y: int,
        pane_w: int,
        pane_h: int,
    ):
        page_idx, page_alpha = self._find_active_page(t, pane_w, pane_h)
        if page_idx < 0 or page_alpha <= 0.01:
            return bg_t
        rgb_t, alp_t, y_top, spr_h = self._get_gpu_sprite(
            page_idx, pane_w, pane_h, bg_t.device
        )
        src_y0 = max(0, -y_top)
        src_y1 = min(spr_h, pane_h - y_top)
        if src_y1 <= src_y0:
            return bg_t
        dst_y0 = pane_y + y_top + src_y0
        dst_y1 = pane_y + y_top + src_y1
        dst_x0 = pane_x
        dst_x1 = pane_x + min(pane_w, rgb_t.shape[1])
        src_w = dst_x1 - dst_x0
        a_slice = alp_t[src_y0:src_y1, :src_w, :] * page_alpha
        r_slice = rgb_t[src_y0:src_y1, :src_w, :]
        dst_patch = bg_t[dst_y0:dst_y1, dst_x0:dst_x1]
        bg_t[dst_y0:dst_y1, dst_x0:dst_x1] = (
            dst_patch * (1.0 - a_slice) + r_slice * a_slice
        ).clamp(0.0, 255.0)
        return bg_t
