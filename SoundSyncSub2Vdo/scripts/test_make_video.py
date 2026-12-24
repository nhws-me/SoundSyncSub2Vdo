import random
import unittest
from pathlib import Path
from unittest.mock import patch

from make_video import (
    RANDOM_THEME_INTERVAL_MAX_SECS,
    RANDOM_THEME_INTERVAL_MIN_SECS,
    _theme_cycle_indices,
    build_photo_cycle_sequence,
    build_theme_cycle_starts,
    order_transition_layouts,
    order_photos_for_video,
    random_transition_motion,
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


if __name__ == "__main__":
    unittest.main()
