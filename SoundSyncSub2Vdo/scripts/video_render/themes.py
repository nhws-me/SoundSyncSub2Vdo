"""Theme palettes, fluid orb configs, and T-079/T-080 randomization helpers."""

from bisect import bisect_right
import colorsys
import os
import random
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple, Union

import numpy as np
from PIL import Image

from .runtime import get_rollback_flag

RANDOM_THEME_INTERVAL_MIN_SECS = 30.0
RANDOM_THEME_INTERVAL_MAX_SECS = 60.0

# Exact THEMES & FLUID_ORBS_CONFIG from dhamma-player/app/page.tsx
THEMES: Dict[str, dict] = {
    "amber": {
        "label": "อำพันอบอุ่น",
        "base": (46, 14, 3),
        "orbs": [
            (235, 90, 14), (190, 48, 6), (252, 136, 32),
            (22, 5, 1), (135, 28, 4), (15, 3, 1),
        ],
    },
    "midnight": {
        "label": "รัตติกาลสงบ",
        "base": (8, 12, 28),
        "orbs": [
            (38, 92, 192), (22, 54, 132), (82, 138, 236),
            (4, 6, 16), (52, 44, 150), (3, 5, 14),
        ],
    },
    "jade": {
        "label": "หยกพนา",
        "base": (6, 24, 16),
        "orbs": [
            (22, 136, 88), (12, 84, 58), (54, 182, 124),
            (3, 12, 8), (16, 110, 90), (2, 10, 7),
        ],
    },
    "lotus": {
        "label": "กลีบบัว",
        "base": (30, 8, 19),
        "orbs": [
            (196, 50, 108), (120, 22, 68), (236, 98, 142),
            (14, 3, 9), (148, 36, 100), (10, 2, 7),
        ],
    },
    "saffron": {
        "label": "ทองสุวรรณ",
        "base": (42, 26, 4),
        "orbs": [
            (224, 154, 24), (172, 106, 10), (248, 194, 62),
            (20, 12, 2), (142, 84, 8), (14, 8, 1),
        ],
    },
    "royal-indigo": {
        "label": "ม่วงดอกบัว",
        "base": (22, 10, 38),
        "orbs": [
            (126, 62, 214), (78, 34, 148), (168, 104, 244),
            (10, 4, 18), (96, 44, 176), (8, 3, 14),
        ],
    },
    "deep-teal": {
        "label": "ครามมหรรณพ",
        "base": (5, 24, 28),
        "orbs": [
            (20, 146, 162), (12, 92, 112), (56, 192, 206),
            (2, 11, 14), (16, 118, 134), (2, 9, 11),
        ],
    },
    "sandalwood": {
        "label": "ไม้จันทน์หอม",
        "base": (36, 20, 11),
        "orbs": [
            (178, 104, 58), (130, 68, 34), (212, 142, 92),
            (18, 9, 5), (110, 56, 28), (14, 7, 4),
        ],
    },
    "dawn-rose": {
        "label": "อรุณรุ่ง",
        "base": (38, 14, 18),
        "orbs": [
            (218, 86, 94), (158, 48, 62), (246, 132, 124),
            (18, 6, 8), (176, 62, 74), (14, 4, 6),
        ],
    },
    "deep-emerald": {
        "label": "มรกตเข้ม",
        "base": (4, 22, 12),
        "orbs": [
            (16, 142, 72), (10, 88, 46), (48, 186, 106),
            (2, 10, 6), (14, 112, 62), (2, 8, 5),
        ],
    },
    "sapphire-dusk": {
        "label": "น้ำเงินไพลิน",
        "base": (6, 16, 36),
        "orbs": [
            (32, 106, 212), (18, 64, 146), (74, 152, 246),
            (3, 8, 18), (24, 82, 178), (2, 6, 14),
        ],
    },
    "garnet-glow": {
        "label": "พลอยโกเมน",
        "base": (34, 6, 10),
        "orbs": [
            (194, 34, 52), (128, 16, 30), (232, 74, 88),
            (16, 2, 4), (154, 24, 40), (12, 2, 3),
        ],
    },
    "misty-slate": {
        "label": "หมอกขุนเขา",
        "base": (16, 20, 26),
        "orbs": [
            (84, 106, 132), (52, 68, 88), (124, 148, 174),
            (8, 10, 14), (66, 84, 106), (6, 8, 11),
        ],
    },
    "roasted-espresso": {
        "label": "กาแฟคั่วเข้ม",
        "base": (26, 16, 10),
        "orbs": [
            (134, 84, 52), (92, 54, 32), (172, 116, 78),
            (12, 7, 4), (108, 66, 40), (9, 5, 3),
        ],
    },
}

FLUID_ORBS_CONFIG = [
    {"cx": 0.22, "cy": 0.28, "rx": 0.26, "ry": 0.22, "sx": 0.42, "sy": 0.31, "phase": 0.0, "size": 0.58, "alpha": 0.90, "isShadow": False},
    {"cx": 0.78, "cy": 0.72, "rx": 0.28, "ry": 0.24, "sx": -0.36, "sy": 0.44, "phase": 1.4, "size": 0.64, "alpha": 0.84, "isShadow": False},
    {"cx": 0.52, "cy": 0.35, "rx": 0.30, "ry": 0.25, "sx": 0.51, "sy": -0.39, "phase": 2.7, "size": 0.50, "alpha": 0.75, "isShadow": False},
    {"cx": 0.30, "cy": 0.75, "rx": 0.25, "ry": 0.28, "sx": -0.46, "sy": -0.33, "phase": 4.1, "size": 0.56, "alpha": 0.90, "isShadow": True},
    {"cx": 0.75, "cy": 0.25, "rx": 0.24, "ry": 0.26, "sx": 0.38, "sy": 0.48, "phase": 5.2, "size": 0.54, "alpha": 0.80, "isShadow": False},
    {"cx": 0.50, "cy": 0.55, "rx": 0.32, "ry": 0.22, "sx": -0.54, "sy": 0.29, "phase": 3.3, "size": 0.52, "alpha": 0.88, "isShadow": True},
]


def extract_theme_from_photo(photo_path: Path) -> dict:
    img = Image.open(photo_path).convert("RGB").resize((64, 64))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    mean_rgb = arr[12:52, 12:52].mean(axis=(0, 1))
    h, s, _ = colorsys.rgb_to_hsv(float(mean_rgb[0]), float(mean_rgb[1]), float(mean_rgb[2]))
    if s < 0.12:
        h = 28 / 360.0
        s = 0.72
    else:
        s = min(max(s * 1.15, 0.55), 0.90)

    def hsv255(hh: float, ss: float, vv: float) -> Tuple[int, int, int]:
        r, g, b = colorsys.hsv_to_rgb(hh % 1.0, min(1.0, max(0.0, ss)), min(1.0, max(0.0, vv)))
        return (int(r * 255), int(g * 255), int(b * 255))

    return {
        "label": "auto",
        "base": hsv255(h, s * 0.9, 0.16),
        "orbs": [
            hsv255(h, s, 0.88),
            hsv255(h - 0.02, s * 0.95, 0.70),
            hsv255(h + 0.02, s * 0.85, 0.95),
            hsv255(h, s, 0.08),
            hsv255(h - 0.01, s * 0.9, 0.52),
            hsv255(h, s, 0.05),
        ],
    }


def generate_procedural_palette(step_idx: int, seed_h: float, rng: random.Random) -> dict:
    """Generate an unlimited harmonious 6-orb palette, including soft warm-white / cream tones."""
    def hsv255(hh: float, ss: float, vv: float) -> Tuple[int, int, int]:
        r, g, b = colorsys.hsv_to_rgb(hh % 1.0, min(1.0, max(0.0, ss)), min(1.0, max(0.0, vv)))
        return (int(r * 255), int(g * 255), int(b * 255))

    # Every 4th palette introduces a soft warm-white / creamy pearl neutral
    if step_idx % 4 == 2:
        h = rng.choice([0.09, 0.11, 0.56, 0.78]) + rng.uniform(-0.03, 0.03)
        s = rng.uniform(0.08, 0.18)
        return {
            "base": hsv255(h, s, rng.uniform(0.30, 0.36)),
            "orbs": [
                hsv255(h, s * 0.9, rng.uniform(0.68, 0.76)),
                hsv255(h - 0.02, s * 1.1, rng.uniform(0.54, 0.62)),
                hsv255(h + 0.02, s * 0.7, rng.uniform(0.76, 0.84)),
                hsv255(h, s * 1.1, 0.18),
                hsv255(h - 0.01, s, 0.44),
                hsv255(h, s * 1.2, 0.14),
            ],
        }

    h = (seed_h + step_idx * 0.61803398875 + rng.uniform(-0.04, 0.04)) % 1.0
    s = rng.uniform(0.48, 0.86)
    return {
        "base": hsv255(h, s * 0.9, rng.uniform(0.09, 0.16)),
        "orbs": [
            hsv255(h, s, rng.uniform(0.76, 0.90)),
            hsv255(h - 0.03, min(0.95, s * 1.05), rng.uniform(0.52, 0.68)),
            hsv255(h + 0.03, s * 0.85, rng.uniform(0.84, 0.96)),
            hsv255(h, s, 0.07),
            hsv255(h - 0.015, s * 0.9, rng.uniform(0.42, 0.56)),
            hsv255(h, s, 0.05),
        ],
    }


def resolve_theme(theme_name: str, photo_path: Path) -> dict:
    parts = [p.strip() for p in theme_name.split(",") if p.strip()]
    if "procedural" in parts or "unlimited" in parts or parts == ["auto"]:
        rng = random.Random()
        seed_h = rng.random()
        palettes = [generate_procedural_palette(i, seed_h, rng) for i in range(64)]
        return {"label": "procedural (unlimited + warm white)", "cycle_palettes": palettes}
    if len(parts) > 1:
        keys = [p for p in parts if p in THEMES]
        if keys:
            random.shuffle(keys)
            return {"label": f"cycle ({len(keys)} themes, shuffled)", "cycle_keys": keys}
    single = parts[0] if parts else "amber"
    if single == "auto":
        return extract_theme_from_photo(photo_path)
    if single == "random":
        key = random.choice(list(THEMES.keys()))
        print(f"Random theme selected: {key} ({THEMES[key]['label']})")
        return THEMES[key]
    if single == "cycle":
        keys = list(THEMES.keys())
        random.shuffle(keys)
        return {"label": "cycle (all 14 themes, shuffled)", "cycle_keys": keys}
    if single in THEMES:
        return THEMES[single]
    return THEMES["amber"]


def build_theme_cycle_starts(theme: dict, duration: float) -> List[float]:
    cycle_count = len(theme.get("cycle_palettes") or theme.get("cycle_keys") or [])
    if cycle_count < 2:
        return []

    min_secs = get_rollback_flag("RANDOM_THEME_INTERVAL_MIN_SECS", RANDOM_THEME_INTERVAL_MIN_SECS)
    max_secs = get_rollback_flag("RANDOM_THEME_INTERVAL_MAX_SECS", RANDOM_THEME_INTERVAL_MAX_SECS)
    starts = [0.0]
    while starts[-1] <= duration:
        interval = random.uniform(min_secs, max_secs)
        starts.append(starts[-1] + interval)
    return starts


def order_transition_layouts(
    layouts: List[str],
    rng: Optional[random.Random] = None,
) -> List[str]:
    ordered = list(layouts)
    if get_rollback_flag("RANDOMIZE_TRANSITION_LAYOUTS", True) and len(ordered) > 1:
        (rng or random).shuffle(ordered)
    return ordered


def transition_motion_shift(
    alpha: float,
    motion_offset: Tuple[float, float],
) -> Tuple[int, int]:
    envelope = 4.0 * alpha * (1.0 - alpha)
    return (
        int(round(motion_offset[0] * envelope)),
        int(round(motion_offset[1] * envelope)),
    )


def random_transition_motion(width: int, height: int) -> Tuple[float, float]:
    if not get_rollback_flag("RANDOMIZE_TRANSITION_MOTION", True):
        return (0.0, 0.0)
    return (
        random.uniform(-width * 0.025, width * 0.025),
        random.uniform(-height * 0.025, height * 0.025),
    )


def _photo_identity(photo: Union[Path, str], name_only: bool = False) -> str:
    if name_only:
        return os.path.normcase(Path(photo).name)
    return os.path.normcase(os.path.normpath(str(photo)))


def order_photos_for_video(
    photos: List[Path],
    rng: Optional[random.Random] = None,
    previous_order: Optional[Sequence[Union[Path, str]]] = None,
) -> List[Path]:
    ordered = list(photos)
    if get_rollback_flag("RANDOMIZE_PHOTO_SEQUENCE", True) and len(ordered) > 1:
        rand = rng or random
        rest = ordered[1:]
        prev_rest_keys: Optional[List[str]] = None
        use_name_only = False
        if previous_order is not None and len(previous_order) == len(ordered):
            use_name_only = all(
                ("/" not in str(p) and "\\" not in str(p)) for p in previous_order
            )
            prev_rest_keys = [
                _photo_identity(p, use_name_only) for p in previous_order[1:]
            ]
        distinct_rest = len({_photo_identity(p, use_name_only) for p in rest}) >= 2

        rand.shuffle(rest)
        if prev_rest_keys is not None and len(rest) >= 2 and distinct_rest:
            for _ in range(24):
                if [_photo_identity(p, use_name_only) for p in rest] != prev_rest_keys:
                    break
                rand.shuffle(rest)
            if [_photo_identity(p, use_name_only) for p in rest] == prev_rest_keys:
                first_key = _photo_identity(rest[0], use_name_only)
                for idx in range(1, len(rest)):
                    if _photo_identity(rest[idx], use_name_only) != first_key:
                        rest[0], rest[idx] = rest[idx], rest[0]
                        break
        ordered = [ordered[0], *rest]
    return ordered


def build_photo_cycle_sequence(
    photos: Sequence[Path],
    total_slots: int,
    rng: Optional[random.Random] = None,
) -> List[Path]:
    """Build a multi-cycle photo sequence, reshuffling each new round without adjacent duplicates."""
    items = list(photos)
    if total_slots <= 0 or not items:
        return []
    if len(items) == 1:
        return [items[0]] * total_slots
    if not get_rollback_flag("RANDOMIZE_PHOTO_SEQUENCE", True):
        return [items[i % len(items)] for i in range(total_slots)]

    rand = rng or random
    seq: List[Path] = list(items)
    distinct_count = len({_photo_identity(p) for p in items})
    prev_round_keys = [_photo_identity(p) for p in items]

    while len(seq) < total_slots:
        next_round = list(items)
        last_key = _photo_identity(seq[-1])
        if distinct_count >= 2:
            for _ in range(16):
                rand.shuffle(next_round)
                cand_keys = [_photo_identity(p) for p in next_round]
                if cand_keys[0] != last_key and (
                    len(items) <= 2 or cand_keys != prev_round_keys
                ):
                    break
            if _photo_identity(next_round[0]) == last_key:
                for idx in range(1, len(next_round)):
                    if _photo_identity(next_round[idx]) != last_key:
                        next_round[0], next_round[idx] = next_round[idx], next_round[0]
                        break
        seq.extend(next_round)
        prev_round_keys = [_photo_identity(p) for p in next_round]

    return seq[:total_slots]


def _cycle_blend(frac: float) -> float:
    blend = 0.0 if frac < 0.75 else (frac - 0.75) / 0.25
    return blend * blend * (3.0 - 2.0 * blend)


def _theme_cycle_indices(
    theme: dict,
    t: float,
    cycle_secs: float,
    item_count: int,
) -> Tuple[int, int, float]:
    starts = theme.get("cycle_starts")
    if starts:
        idx = min(bisect_right(starts, t) - 1, len(starts) - 2)
        segment_start = starts[idx]
        segment_end = starts[idx + 1]
        frac = (t - segment_start) / (segment_end - segment_start)
    else:
        period = max(5.0, cycle_secs)
        pos = (t / period) % item_count
        idx = int(pos)
        frac = pos - idx

    blend = _cycle_blend(frac)
    return idx % item_count, (idx + 1) % item_count, blend


def theme_at_time(theme: dict, t: float, cycle_secs: float) -> Tuple[np.ndarray, List[np.ndarray]]:
    """Return (base_rgb, orbs_rgb_list) at time t; smoothly interpolates when cycle_keys or cycle_palettes is set."""
    palettes = theme.get("cycle_palettes")
    if palettes:
        idx0, idx1, blend = _theme_cycle_indices(theme, t, cycle_secs, len(palettes))
        t0, t1 = palettes[idx0], palettes[idx1]
        base = np.array(t0["base"], dtype=np.float32) * (1.0 - blend) + np.array(t1["base"], dtype=np.float32) * blend
        orbs = [
            np.array(t0["orbs"][i], dtype=np.float32) * (1.0 - blend) + np.array(t1["orbs"][i], dtype=np.float32) * blend
            for i in range(6)
        ]
        return base, orbs

    keys = theme.get("cycle_keys")
    if not keys:
        return (
            np.array(theme["base"], dtype=np.float32),
            [np.array(c, dtype=np.float32) for c in theme["orbs"]],
        )
    if len(keys) == 1:
        t_only = THEMES[keys[0]]
        return (
            np.array(t_only["base"], dtype=np.float32),
            [np.array(c, dtype=np.float32) for c in t_only["orbs"]],
        )
    idx0, idx1, blend = _theme_cycle_indices(theme, t, cycle_secs, len(keys))
    t0, t1 = THEMES[keys[idx0]], THEMES[keys[idx1]]
    base = np.array(t0["base"], dtype=np.float32) * (1.0 - blend) + np.array(t1["base"], dtype=np.float32) * blend
    orbs = [
        np.array(t0["orbs"][i], dtype=np.float32) * (1.0 - blend) + np.array(t1["orbs"][i], dtype=np.float32) * blend
        for i in range(6)
    ]
    return base, orbs
