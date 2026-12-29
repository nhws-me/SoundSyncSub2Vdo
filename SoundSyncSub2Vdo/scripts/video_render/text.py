"""Text shaping, Thai word wrapping, SRT parsing, audio metadata, and fonts."""

import json
import os
import re
import shutil
import subprocess
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

from .runtime import (
    HAS_PYQT6,
    QColor,
    QFont,
    QFontDatabase,
    QFontMetrics,
    QGuiApplication,
    QImage,
    QPainter,
    Qt,
    SCRIPT_DIR,
)

_QT_APP = None
_QT_FONT_CACHE: Dict[str, str] = {}


def _ensure_qt_font(font_path: str) -> Optional[str]:
    global _QT_APP
    if not HAS_PYQT6:
        return None
    if _QT_APP is None:
        _QT_APP = QGuiApplication.instance() or QGuiApplication(["make_video"])
    if font_path in _QT_FONT_CACHE:
        return _QT_FONT_CACHE[font_path]
    fid = QFontDatabase.addApplicationFont(font_path)
    if fid < 0:
        return None
    fams = QFontDatabase.applicationFontFamilies(fid)
    if not fams:
        return None
    _QT_FONT_CACHE[font_path] = fams[0]
    return fams[0]


def make_qt_font(font_path: str, pixel_size: int) -> Optional["QFont"]:
    fam = _ensure_qt_font(font_path)
    if not fam:
        return None
    qf = QFont(fam)
    qf.setPixelSize(pixel_size)
    return qf


def draw_lines_rgba(
    width: int,
    height: int,
    lines: List[str],
    x: int,
    y_start: int,
    line_step: int,
    font_path: str,
    pixel_size: int,
    rgba: Tuple[int, int, int, int],
    center_x: Optional[int] = None,
    align: str = "left",
    right_x: Optional[int] = None,
) -> Image.Image:
    """Render lines with native Windows DirectWrite/HarfBuzz shaping via PyQt6 when available."""
    def _line_x(line_w: float) -> int:
        if center_x is not None:
            return int(round(center_x - line_w / 2.0))
        if align == "center":
            return int(round((width - line_w) / 2.0))
        if align == "right":
            rx = right_x if right_x is not None else (width - x)
            return int(round(rx - line_w))
        return x

    qf = make_qt_font(font_path, pixel_size)
    if qf is not None:
        qimg = QImage(width, height, QImage.Format.Format_RGBA8888)
        qimg.fill(Qt.GlobalColor.transparent)
        painter = QPainter(qimg)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.setRenderHint(QPainter.RenderHint.TextAntialiasing, True)
        painter.setFont(qf)
        painter.setPen(QColor(rgba[0], rgba[1], rgba[2], rgba[3]))
        fm = QFontMetrics(qf)
        ascent = fm.ascent()
        ty = y_start
        for ln in lines:
            lx = _line_x(float(fm.horizontalAdvance(ln)))
            painter.drawText(lx, ty + ascent, ln)
            ty += line_step
        painter.end()
        ptr = qimg.bits()
        ptr.setsize(qimg.sizeInBytes())
        return Image.frombuffer("RGBA", (width, height), bytes(ptr), "raw", "RGBA", 0, 1).copy()

    pil_font = ImageFont.truetype(font_path, pixel_size)
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    ty = y_start
    for ln in lines:
        lx = _line_x(float(pil_font.getlength(ln)))
        draw.text((lx, ty), ln, font=pil_font, fill=rgba)
        ty += line_step
    return img


def measure_text_width(text: str, pil_font: ImageFont.FreeTypeFont, qfont: Optional["QFont"]) -> float:
    if qfont is not None:
        return float(QFontMetrics(qfont).horizontalAdvance(text))
    return float(pil_font.getlength(text))


# ---------------------------------------------------------------------------
# SRT parsing & audio probing
# ---------------------------------------------------------------------------

@dataclass
class Cue:
    index: int
    start: float
    end: float
    text: str


TIME_RE = re.compile(
    r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})"
)


def parse_srt(path: Path) -> List[Cue]:
    raw = path.read_text(encoding="utf-8-sig")
    blocks = re.split(r"\r?\n\s*\r?\n", raw.strip())
    cues: List[Cue] = []
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        m = None
        time_line_idx = -1
        for idx, ln in enumerate(lines[:2]):
            m = TIME_RE.search(ln)
            if m:
                time_line_idx = idx
                break
        if not m or time_line_idx < 0:
            continue
        h1, m1, s1, ms1, h2, m2, s2, ms2 = map(int, m.groups())
        start = h1 * 3600 + m1 * 60 + s1 + ms1 / 1000.0
        end = h2 * 3600 + m2 * 60 + s2 + ms2 / 1000.0
        text = " ".join(lines[time_line_idx + 1 :]).strip()
        text = re.sub(r"<[^>]+>", "", text).strip()
        if text:
            cues.append(Cue(index=len(cues), start=start, end=end, text=text))
    return cues


def get_audio_metadata(audio_path: Path) -> Tuple[float, str, str]:
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration:format_tags=title,artist",
        "-of", "default=noprint_wrappers=1",
        str(audio_path),
    ]
    out = subprocess.check_output(cmd, text=True, encoding="utf-8", errors="replace")
    dur = 0.0
    title = audio_path.stem
    artist = "พระมงคลเทพมุนี"
    for ln in out.splitlines():
        if ln.startswith("duration="):
            dur = float(ln.split("=", 1)[1].strip())
        elif ln.startswith("TAG:title=") and ln.split("=", 1)[1].strip():
            title = ln.split("=", 1)[1].strip()
        elif ln.startswith("TAG:artist=") and ln.split("=", 1)[1].strip():
            artist = ln.split("=", 1)[1].strip()
    return dur, title, artist


# ---------------------------------------------------------------------------
# Thai-safe wrapping
# ---------------------------------------------------------------------------

def split_thai_clusters(text: str) -> List[str]:
    clusters: List[str] = []
    for ch in text:
        is_combining = (
            unicodedata.combining(ch) != 0
            or ("\u0e31" <= ch <= "\u0e3a")
            or ("\u0e47" <= ch <= "\u0e4e")
        )
        if is_combining and clusters:
            clusters[-1] += ch
        else:
            clusters.append(ch)
    return clusters


_WORD_TOKEN_CACHE: Dict[str, List[str]] = {}

try:
    from pythainlp.tokenize import word_tokenize as _pythai_word_tokenize
except Exception:
    _pythai_word_tokenize = None


def _merge_thai_tokens(tokens: List[str]) -> List[str]:
    """Keep Thai repeat/abbrev marks and trailing punctuation attached to previous word."""
    merged: List[str] = []
    for tok in tokens:
        if not tok:
            continue
        first = tok[0]
        is_attach = (
            first in ("ๆ", "ฯ", ",", ".", "!", "?", ";", ":", ")", "]", "”", "’", "%")
            or unicodedata.combining(first) != 0
            or ("\u0e31" <= first <= "\u0e3a")
            or ("\u0e47" <= first <= "\u0e4e")
        )
        if is_attach and merged:
            if not merged[-1].isspace():
                merged[-1] += tok
            elif first in ("ๆ", "ฯ") and len(merged) >= 2 and not merged[-2].isspace():
                sp = merged.pop()
                merged[-1] += sp + tok
            else:
                merged.append(tok)
        else:
            merged.append(tok)
    return merged


def batch_tokenize_thai(texts: List[str]) -> None:
    """Populate _WORD_TOKEN_CACHE for all given texts in one pass."""
    missing = [t for t in dict.fromkeys(texts) if t and t not in _WORD_TOKEN_CACHE]
    if not missing:
        return

    if _pythai_word_tokenize is not None:
        for t in missing:
            try:
                _WORD_TOKEN_CACHE[t] = _merge_thai_tokens(
                    _pythai_word_tokenize(t, engine="newmm", keep_whitespace=True)
                )
            except Exception:
                _WORD_TOKEN_CACHE[t] = split_thai_clusters(t)
        return

    js_runtime = shutil.which("bun") or shutil.which("node")
    if js_runtime:
        js = (
            "const fs=require('fs');"
            "const seg=new Intl.Segmenter('th',{granularity:'word'});"
            "const texts=JSON.parse(fs.readFileSync(0,'utf8'));"
            "process.stdout.write(JSON.stringify(texts.map(t=>Array.from(seg.segment(t),s=>s.segment))));"
        )
        try:
            kwargs: dict = {
                "input": json.dumps(missing, ensure_ascii=False),
                "text": True,
                "capture_output": True,
                "encoding": "utf-8",
                "timeout": 15,
            }
            if os.name == "nt":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            proc = subprocess.run([js_runtime, "-e", js], **kwargs)
            if proc.returncode == 0 and proc.stdout:
                parsed = json.loads(proc.stdout)
                if isinstance(parsed, list) and len(parsed) == len(missing):
                    for t, toks in zip(missing, parsed):
                        _WORD_TOKEN_CACHE[t] = _merge_thai_tokens(toks)
                    return
        except Exception:
            pass

    for t in missing:
        _WORD_TOKEN_CACHE[t] = split_thai_clusters(t)


def tokenize_thai_words(text: str) -> List[str]:
    if not text:
        return []
    if text not in _WORD_TOKEN_CACHE:
        batch_tokenize_thai([text])
    return _WORD_TOKEN_CACHE.get(text) or split_thai_clusters(text)


def wrap_text(
    text: str,
    font: ImageFont.FreeTypeFont,
    max_width: int,
    qfont: Optional["QFont"] = None,
) -> List[str]:
    if not text:
        return [""]
    lines: List[str] = []
    for para in text.split("\n"):
        if not para:
            lines.append("")
            continue
        tokens = tokenize_thai_words(para)
        current = ""
        for tok in tokens:
            if not current and tok.isspace():
                continue
            candidate = current + tok
            if measure_text_width(candidate, font, qfont) <= max_width:
                current = candidate
                continue
            if current:
                lines.append(current.rstrip())
                current = ""
            if tok.isspace():
                continue
            if measure_text_width(tok, font, qfont) <= max_width:
                current = tok.lstrip()
            else:
                # Single word wider than max_width: fall back to cluster wrapping
                for cl in split_thai_clusters(tok):
                    cand_cl = current + cl
                    if measure_text_width(cand_cl, font, qfont) <= max_width or not current:
                        current = cand_cl
                    else:
                        lines.append(current.rstrip())
                        current = cl.lstrip()
        if current:
            lines.append(current.rstrip())
    return lines or [""]


def parse_hex_rgb(hex_str: str, fallback: Tuple[int, int, int]) -> Tuple[int, int, int]:
    s = hex_str.strip().lstrip("#")
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            pass
    return fallback


def find_thai_font(custom_font: Optional[str], font_family: str = "sarabun") -> str:
    if custom_font and Path(custom_font).exists():
        return custom_font
    if font_family == "duangkaew":
        candidates = [
            SCRIPT_DIR / "fonts" / "Duangkaew2569-Bold.otf",
            SCRIPT_DIR / "fonts" / "Sarabun-Medium.ttf",
            SCRIPT_DIR / "fonts" / "Sarabun-SemiBold.ttf",
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-Medium.ttf",
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-SemiBold.ttf",
        ]
    elif font_family == "ibm-plex":
        candidates = [
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-Medium.ttf",
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-SemiBold.ttf",
            SCRIPT_DIR / "fonts" / "Sarabun-Medium.ttf",
            SCRIPT_DIR / "fonts" / "Sarabun-SemiBold.ttf",
        ]
    else:
        candidates = [
            SCRIPT_DIR / "fonts" / "Sarabun-Medium.ttf",
            SCRIPT_DIR / "fonts" / "Sarabun-SemiBold.ttf",
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-Medium.ttf",
            SCRIPT_DIR / "fonts" / "IBMPlexSansThai-SemiBold.ttf",
        ]
    candidates.extend([
        Path(r"C:\Windows\Fonts\LeelaUIb.ttf"),
        Path(r"C:\Windows\Fonts\LeelawUI.ttf"),
    ])
    for c in candidates:
        if c.exists():
            return str(c)
    raise FileNotFoundError("No Thai font found. Pass --font path/to/font.ttf")
