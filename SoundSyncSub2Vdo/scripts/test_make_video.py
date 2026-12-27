import random
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

from make_video import (
    RANDOM_THEME_INTERVAL_MAX_SECS,
    RANDOM_THEME_INTERVAL_MIN_SECS,
    _theme_cycle_indices,
    build_full_cover_frame,
    build_photo_cycle_sequence,
    build_theme_cycle_starts,
    does_photo_match_aspect,
    find_thai_font,
    fit_title_lines,
    order_photos_for_video,
    order_transition_layouts,
    random_transition_motion,
    resolve_intro_layout,
    save_cover_image,
    select_body_photos,
    transition_motion_shift,
)


class ThemeCycleTests(unittest.TestCase):
    def test_selected_layouts_are_shuffled_without_dropping_any(self):
        selected = ["blend", "card-left", "card-right", "mini-top"]
        ordered = order_transition_layouts(selected, random.Random(2))

        self.assertCountEqual(ordered, selected)
        self.assertNotEqual(ordered, selected)

    def test_motion_offset_eases_back_to_the_layout_endpoints(self):
        offset = (32.0, -18.0)

        self.assertEqual(transition_motion_shift(0.0, offset), (0, 0))
        self.assertEqual(transition_motion_shift(0.5, offset), (32, -18))
        self.assertEqual(transition_motion_shift(1.0, offset), (0, 0))

    def test_motion_rollback_switch_restores_fixed_path(self):
        with patch("make_video.RANDOMIZE_TRANSITION_MOTION", False):
            self.assertEqual(random_transition_motion(1920, 1080), (0.0, 0.0))

    def test_photo_order_shuffles_rest_but_keeps_cover(self):
        selected = [
            Path("cover.jpg"),
            Path("second.jpg"),
            Path("third.jpg"),
            Path("fourth.jpg"),
        ]
        ordered = order_photos_for_video(selected, random.Random(2))

        self.assertEqual(ordered[0], selected[0])
        self.assertCountEqual(ordered, selected)
        self.assertNotEqual(ordered[1:], selected[1:])

    def test_photo_order_rollback_preserves_selection_order(self):
        selected = [Path("cover.jpg"), Path("second.jpg"), Path("third.jpg")]
        with patch("make_video.RANDOMIZE_PHOTO_SEQUENCE", False):
            self.assertEqual(order_photos_for_video(selected), selected)

    def test_photo_order_never_repeats_previous_order_when_rest_has_two_or_more(self):
        for selected in (
            [Path("dir/cover.jpg"), Path("dir/a.jpg"), Path("dir/b.jpg")],
            [
                Path("dir/cover.jpg"),
                Path("dir/a.jpg"),
                Path("dir/b.jpg"),
                Path("dir/c.jpg"),
            ],
        ):
            prev = list(selected)
            rng = random.Random(7)
            for _ in range(25):
                nxt = order_photos_for_video(selected, rng, previous_order=prev)
                self.assertEqual(nxt[0], selected[0])
                self.assertCountEqual(nxt, selected)
                self.assertNotEqual(nxt[1:], prev[1:])
                prev = nxt

    def test_photo_order_matches_basename_previous_order_and_fallback_swap(self):
        selected = [Path("C:/photos/cover.jpg"), Path("C:/photos/a.jpg"), Path("C:/photos/b.jpg")]
        prev_names = ["cover.jpg", "a.jpg", "b.jpg"]

        class NoOpRandom(random.Random):
            def shuffle(self, x):
                return None

        ordered = order_photos_for_video(selected, NoOpRandom(), previous_order=prev_names)
        self.assertEqual(ordered[0], selected[0])
        self.assertEqual(ordered[1:], [Path("C:/photos/b.jpg"), Path("C:/photos/a.jpg")])

    def test_photo_order_handles_single_and_two_photo_lists_safely(self):
        single = [Path("cover.jpg")]
        pair = [Path("cover.jpg"), Path("second.jpg")]
        self.assertEqual(order_photos_for_video(single, previous_order=single), single)
        self.assertEqual(order_photos_for_video(pair, previous_order=pair), pair)

    def test_multi_cycle_photo_sequence_reshuffles_without_adjacent_duplicates(self):
        for photos in (
            [Path("cover.jpg"), Path("a.jpg")],
            [Path("cover.jpg"), Path("a.jpg"), Path("b.jpg")],
            [Path("cover.jpg"), Path("a.jpg"), Path("b.jpg"), Path("c.jpg"), Path("d.jpg")],
        ):
            seq = build_photo_cycle_sequence(photos, len(photos) * 5, random.Random(11))
            self.assertEqual(len(seq), len(photos) * 5)
            # First round preserves cover and initial order
            self.assertEqual(seq[: len(photos)], photos)
            # Every round contains the exact same set of photos
            for round_idx in range(5):
                chunk = seq[round_idx * len(photos) : (round_idx + 1) * len(photos)]
                self.assertCountEqual(chunk, photos)
            # No adjacent duplicates across round boundaries or within rounds
            for a, b in zip(seq, seq[1:]):
                self.assertNotEqual(a, b)

    def test_multi_cycle_photo_sequence_rollback_repeats_fixed_order(self):
        photos = [Path("cover.jpg"), Path("a.jpg"), Path("b.jpg")]
        with patch("make_video.RANDOMIZE_PHOTO_SEQUENCE", False):
            seq = build_photo_cycle_sequence(photos, 7)
        self.assertEqual(seq, [photos[i % 3] for i in range(7)])

    def test_random_cycle_starts_are_independent_and_bounded(self):
        starts = build_theme_cycle_starts({"cycle_palettes": [{}, {}]}, 120.0)

        self.assertGreater(starts[-1], 120.0)
        for start, end in zip(starts, starts[1:]):
            self.assertGreaterEqual(end - start, RANDOM_THEME_INTERVAL_MIN_SECS)
            self.assertLessEqual(end - start, RANDOM_THEME_INTERVAL_MAX_SECS)

    def test_random_schedule_smoothly_blends_during_each_interval_tail(self):
        theme = {"cycle_starts": [0.0, 40.0, 90.0]}

        self.assertEqual(_theme_cycle_indices(theme, 30.0, 45.0, 2), (0, 1, 0.0))
        idx0, idx1, blend = _theme_cycle_indices(theme, 35.0, 45.0, 2)
        self.assertEqual((idx0, idx1), (0, 1))
        self.assertAlmostEqual(blend, 0.5)
        self.assertEqual(_theme_cycle_indices(theme, 40.0, 45.0, 2), (1, 0, 0.0))

    def test_fixed_cycle_timing_remains_available_for_rollback(self):
        self.assertEqual(_theme_cycle_indices({}, 30.0, 40.0, 2), (0, 1, 0.0))
        idx0, idx1, blend = _theme_cycle_indices({}, 35.0, 40.0, 2)
        self.assertEqual((idx0, idx1), (0, 1))
        self.assertAlmostEqual(blend, 0.5)


class CoverIntroTests(unittest.TestCase):
    def test_aspect_match_within_five_percent_tolerance(self):
        self.assertTrue(does_photo_match_aspect(1920, 1080, 1920, 1080))
        self.assertTrue(does_photo_match_aspect(1280, 720, 1920, 1080))
        self.assertTrue(does_photo_match_aspect(1080, 1080, 1080, 1080))
        self.assertTrue(does_photo_match_aspect(1080, 1920, 1080, 1920))
        # +4% wider than 16:9 still matches within ±5%
        self.assertTrue(does_photo_match_aspect(1996, 1080, 1920, 1080))
        # +8% wider exceeds ±5%
        self.assertFalse(does_photo_match_aspect(2074, 1080, 1920, 1080))
        # 16:9 photo does not match 1:1 or 9:16
        self.assertFalse(does_photo_match_aspect(1920, 1080, 1080, 1080))
        self.assertFalse(does_photo_match_aspect(1920, 1080, 1080, 1920))
        self.assertFalse(does_photo_match_aspect(0, 1080, 1920, 1080))

    def test_resolve_intro_layout_auto_and_manual_overrides(self):
        with tempfile.TemporaryDirectory() as tmp:
            p_16x9 = Path(tmp) / "cover_16x9.png"
            p_1x1 = Path(tmp) / "cover_1x1.png"
            Image.new("RGB", (640, 360), (40, 80, 120)).save(p_16x9)
            Image.new("RGB", (400, 400), (40, 80, 120)).save(p_1x1)

            # Auto mode matches exact ratio and falls back to card otherwise
            self.assertEqual(resolve_intro_layout("auto", p_16x9, 1920, 1080), "intro-full")
            self.assertEqual(resolve_intro_layout("auto", p_16x9, 1080, 1080), "intro-card")
            self.assertEqual(resolve_intro_layout("auto", p_16x9, 1080, 1920), "intro-card")
            self.assertEqual(resolve_intro_layout("auto", p_1x1, 1080, 1080), "intro-full")

            # Manual overrides force card or full regardless of ratio
            self.assertEqual(resolve_intro_layout("card", p_16x9, 1920, 1080), "intro-card")
            self.assertEqual(resolve_intro_layout("full", p_16x9, 1080, 1920), "intro-full")

    def test_select_body_photos_keeps_full_cover_intro_only_when_multiple_photos(self):
        photos = [Path("cover.jpg"), Path("p2.jpg"), Path("p3.jpg")]
        # Full-frame cover with >1 photos excludes photos[0] across ALL body layouts
        body_non_bg, bg_non_bg = select_body_photos(
            photos, intro_card=True, is_full_cover_intro=True, has_full_bg=False
        )
        self.assertEqual(body_non_bg, photos[1:])
        self.assertEqual(bg_non_bg, photos[1:])

        body_bg, bg_bg = select_body_photos(
            photos, intro_card=True, is_full_cover_intro=True, has_full_bg=True
        )
        self.assertEqual(body_bg, photos[1:])
        self.assertEqual(bg_bg, photos[1:])

        # Single photo is reused for the body
        single = [Path("only.jpg")]
        body_single, bg_single = select_body_photos(
            single, intro_card=True, is_full_cover_intro=True, has_full_bg=False
        )
        self.assertEqual(body_single, single)
        self.assertEqual(bg_single, single)

        # Classic intro-card keeps photos[0] in non-full-bg body layouts
        body_classic, bg_classic = select_body_photos(
            photos, intro_card=True, is_full_cover_intro=False, has_full_bg=False
        )
        self.assertEqual(body_classic, photos)
        self.assertEqual(bg_classic, photos)

    def test_build_full_cover_frame_hide_title_scrim_and_positions(self):
        font_path = find_thai_font(None, "sarabun")
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "cover.png"
            # Uniform mid-bright canvas so scrim and text changes are unambiguous
            Image.new("RGB", (640, 360), (180, 180, 180)).save(p)

            hidden = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_pos="bottom", scrim=True, hide_title=True,
            )
            self.assertEqual(hidden.shape, (360, 640, 3))
            self.assertAlmostEqual(float(np.mean(hidden)), 180.0, delta=0.5)

            with_scrim_bottom = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_pos="bottom", scrim=True, hide_title=False,
            )
            no_scrim_bottom = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_pos="bottom", scrim=False, hide_title=False,
            )
            with_scrim_top = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_pos="top", scrim=True, hide_title=False,
            )

            # Bottom scrim darkens bottom quarter more than top quarter
            self.assertLess(float(np.mean(with_scrim_bottom[-60:, :, :])), float(np.mean(with_scrim_bottom[:60, :, :])))
            # Top scrim darkens top quarter more than bottom quarter
            self.assertLess(float(np.mean(with_scrim_top[:60, :, :])), float(np.mean(with_scrim_top[-60:, :, :])))
            # Scrim ON is darker in the bottom band than scrim OFF
            self.assertLess(float(np.mean(with_scrim_bottom[-60:, :, :])), float(np.mean(no_scrim_bottom[-60:, :, :])))
            # Even with scrim OFF, text + drop shadow modifies the frame compared to hidden
            self.assertGreater(float(np.max(np.abs(no_scrim_bottom - hidden))), 20.0)

    def test_select_body_photos_keeps_all_shared_photos_when_dedicated_cover_is_set(self):
        body_pool = [Path("p1.jpg"), Path("p2.jpg"), Path("p3.jpg")]
        body, bg = select_body_photos(
            body_pool,
            intro_card=True,
            is_full_cover_intro=True,
            has_full_bg=True,
            has_dedicated_cover=True,
        )
        self.assertEqual(body, body_pool)
        self.assertEqual(bg, body_pool)

    def test_fit_title_lines_preserves_manual_breaks_including_more_than_three_lines(self):
        font_path = find_thai_font(None, "sarabun")
        # 2-line manual break where line 2 would overflow at 108px -> shrinks font to keep 2 lines
        two_line = "ธรรมะสวัสดี\nหนทางแห่งความสงบเย็นและเป็นประโยชน์"
        lines, chosen_px, _ = fit_title_lines(
            two_line, font_path, max_w=900, avail_h=450, start_px=108, min_px=52
        )
        self.assertEqual(lines, ["ธรรมะสวัสดี", "หนทางแห่งความสงบเย็นและเป็นประโยชน์"])
        self.assertLess(chosen_px, 108)

        # 4-line manual break (>3 lines) preserved cleanly by shrinking font
        four_line = "บรรทัดที่ 1\nบรรทัดที่ 2\nบรรทัดที่ 3\nบรรทัดที่ 4"
        lines4, chosen_px4, step4 = fit_title_lines(
            four_line, font_path, max_w=900, avail_h=360, start_px=96, min_px=48
        )
        self.assertEqual(len(lines4), 4)
        self.assertEqual(lines4, ["บรรทัดที่ 1", "บรรทัดที่ 2", "บรรทัดที่ 3", "บรรทัดที่ 4"])
        self.assertLessEqual(len(lines4) * step4, 360)
        self.assertGreaterEqual(chosen_px4, 28)

    def test_fit_title_lines_falls_back_to_wrap_when_manual_line_still_overflows(self):
        font_path = find_thai_font(None, "sarabun")
        very_long = "หัวข้อหลัก\n" + "ธรรมะเพื่อชีวิตที่สงบสุข " * 12
        lines, chosen_px, _ = fit_title_lines(
            very_long, font_path, max_w=500, avail_h=450, start_px=96, min_px=48
        )
        self.assertGreater(len(lines), 2)
        self.assertEqual(lines[0], "หัวข้อหลัก")
        self.assertGreaterEqual(chosen_px, 28)

    def test_fit_title_lines_fixed_px_wraps_without_shrinking_and_preserves_breaks(self):
        font_path = find_thai_font(None, "sarabun")
        text = "หัวข้อหลัก\nหนทางแห่งความสงบเย็นและเป็นประโยชน์ต่อชีวิต"
        lines, chosen_px, step = fit_title_lines(
            text, font_path, max_w=600, avail_h=450, start_px=108, min_px=52, fixed_px=132
        )
        self.assertEqual(chosen_px, 132)
        self.assertEqual(step, int(round(132 * 1.35)))
        self.assertEqual(lines[0], "หัวข้อหลัก")
        self.assertGreater(len(lines), 2)

    def test_build_full_cover_frame_respects_explicit_font_sizes(self):
        font_path = find_thai_font(None, "sarabun")
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "cover.png"
            Image.new("RGB", (640, 360), (120, 120, 120)).save(p)
            small = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_font_size=48, speaker_font_size=24,
            )
            large = build_full_cover_frame(
                640, 360, p, mode="long", title="บททดสอบ", speaker="ผู้บรรยาย",
                font_path=font_path, title_font_size=140, speaker_font_size=72,
            )
            self.assertEqual(small.shape, (360, 640, 3))
            self.assertEqual(large.shape, (360, 640, 3))
            self.assertGreater(float(np.max(np.abs(large - small))), 20.0)

    def test_save_cover_image_saves_jpg_under_limit_and_png(self):
        with tempfile.TemporaryDirectory() as tmp:
            # High-entropy noise image to exercise JPEG quality step-down under max_bytes
            rng = np.random.default_rng(42)
            arr = rng.integers(0, 256, size=(720, 1280, 3), dtype=np.uint8)
            img = Image.fromarray(arr, mode="RGB")

            jpg_path = Path(tmp) / "out_cover_16x9.jpg"
            save_cover_image(img, jpg_path, max_bytes=450_000, start_quality=92, min_quality=50)
            self.assertTrue(jpg_path.exists())
            self.assertLessEqual(jpg_path.stat().st_size, 450_000)
            with Image.open(jpg_path) as loaded:
                self.assertEqual(loaded.format, "JPEG")
                self.assertEqual(loaded.size, (1280, 720))

            png_path = Path(tmp) / "preview.png"
            save_cover_image(img, png_path)
            self.assertTrue(png_path.exists())
            with Image.open(png_path) as loaded:
                self.assertEqual(loaded.format, "PNG")


if __name__ == "__main__":
    unittest.main()
