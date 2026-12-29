"""End-to-end video rendering pipeline and ffmpeg frame writer."""

import math
import subprocess
from pathlib import Path
from queue import Queue
from threading import Thread
from typing import Dict, List, Optional

import numpy as np

from .backdrop import AnimatedBackdrop
from .cinema import CinemaSubtitleRenderer
from .cover_intro import resolve_intro_layout, select_body_photos
from .lyrics_block import LyricsBlockRenderer
from .lyrics_compositor import (
    composite_lyrics_arr,
    composite_lyrics_gpu,
    resolve_subtitle_mode,
    resolve_text_align,
)
from .lyrics_layout import (
    RenderedCueLayout,
    _clear_cpu_layout_asset_cache,
    _clear_gpu_layout_asset_cache,
    build_cue_layouts,
    get_gpu_layout_cache_limit,
    set_gpu_layout_cache_limit,
)
from .runtime import (
    HAS_CUDA_TORCH,
    clear_gpu_grid_caches,
    get_rollback_flag,
    gpu_rgb_to_yuv420p_bytes,
    has_nvenc,
    torch,
)
from .text import get_audio_metadata, parse_hex_rgb, parse_srt
from .themes import (
    build_photo_cycle_sequence,
    build_theme_cycle_starts,
    order_transition_layouts,
    random_transition_motion,
    resolve_theme,
)
from .transitions import (
    _render_layout_transition,
    _render_layout_transition_gpu,
    is_full_bg_layout,
    layout_geometry,
)


def generate_video(
    audio_path: Path,
    photo_path: Path,
    srt_path: Path,
    output_path: Path,
    mode: str,
    theme_name: str,
    font_path: str,
    font_size: Optional[int] = None,
    layout: str = "blend",
    title: Optional[str] = None,
    speaker: Optional[str] = None,
    fps: int = 30,
    cycle_secs: float = 45.0,
    encoder: str = "auto",
    active_color: str = "#ffffff",
    active_opacity: float = 0.72,
    inactive_color: str = "#605e60",
    inactive_opacity: float = 0.78,
    portrait_opacity: Optional[float] = None,
    intro_card: bool = False,
    intro_cue: int = 1,
    intro_cover_mode: str = "auto",
    intro_title_pos: str = "bottom",
    intro_scrim: bool = True,
    intro_hide_title: bool = False,
    intro_title_size: Optional[int] = None,
    intro_speaker_size: Optional[int] = None,
    intro_photo_path: Optional[Path] = None,
    photo_paths: Optional[List[Path]] = None,
    subtitle_mode: str = "lyrics",
    text_align: str = "",
    lyrics_block_backdrop: bool = False,
):
    _clear_cpu_layout_asset_cache()
    _clear_gpu_layout_asset_cache()
    set_gpu_layout_cache_limit(512 * 1024 * 1024)
    raw_photos = photo_paths if photo_paths else [photo_path]
    first_photo = raw_photos[0]
    photos_list = list(raw_photos)
    parts = [p.strip() for p in layout.split(",") if p.strip()]
    if len(parts) > 1:
        layout_pool = parts
    elif layout == "cycle":
        layout_pool = ["blend", "card-left", "card-right"] if mode == "long" else ["blend", "card-top", "mini-top"]
    elif layout == "card":
        layout_pool = ["card-left" if mode == "long" else "card-top"]
    else:
        layout_pool = [parts[0] if parts else "blend"]
    layout_pool = order_transition_layouts(layout_pool)

    width, height, _, _, _, _, _ = layout_geometry(mode, layout_pool[0])
    f_size = max(32, min(96, int(font_size))) if (font_size is not None and font_size > 0) else 72
    line_spacing = 12
    cue_gap = 52 if mode == "long" else 50

    print(f"[{mode}] Loading SRT: {srt_path.name}")
    cues = parse_srt(srt_path)
    duration, meta_title, _ = get_audio_metadata(audio_path)
    final_title = title if title is not None else meta_title
    final_speaker = (speaker or "").strip()
    total_frames = int(math.ceil(duration * fps))
    eff_subtitle_mode = resolve_subtitle_mode(subtitle_mode)
    eff_text_align = resolve_text_align(text_align, mode, eff_subtitle_mode)
    print(f"[{mode}] Duration: {duration:.2f}s ({total_frames} frames @ {fps}fps), Cues: {len(cues)}, Layouts: {layout_pool}, SubtitleMode: {eff_subtitle_mode}, Align: {eff_text_align}")

    theme = resolve_theme(theme_name, first_photo)
    if get_rollback_flag("RANDOMIZE_THEME_TIMING", True):
        theme["cycle_starts"] = build_theme_cycle_starts(theme, duration)
    photo_order_label = " -> ".join(p.name for p in photos_list)
    print(f"[{mode}] Photos order: {photo_order_label}", flush=True)
    print(f"[{mode}] Initializing animated fluid backdrop (theme={theme['label']}, font={Path(font_path).name}, photos={len(photos_list)})...")
    has_full_bg = any(is_full_bg_layout(lay) for lay in layout_pool)
    has_dedicated_cover = intro_photo_path is not None
    cover_photo = intro_photo_path if intro_photo_path is not None else first_photo
    eff_intro_layout = (
        resolve_intro_layout(intro_cover_mode, cover_photo, width, height)
        if intro_card
        else ""
    )
    is_full_cover_intro = eff_intro_layout == "intro-full"
    body_photos, bg_photos = select_body_photos(
        photos_list,
        intro_card,
        is_full_cover_intro,
        has_full_bg,
        has_dedicated_cover=has_dedicated_cover,
    )

    intro_end = 0.0
    intro_trans_start = 0.0
    cue_idx = max(0, min(2, intro_cue - 1))
    if intro_card and len(cues) > cue_idx:
        target_start = cues[cue_idx].start
        if target_start > 0.4:
            intro_end = target_start
        elif cue_idx == 0:
            intro_end = min(3.0, max(0.8, cues[0].end))

    period = max(5.0, cycle_secs)
    cycle_start = intro_end if intro_end > 0.4 else 0.0
    base_slot_count = max(len(layout_pool), len(bg_photos), len(body_photos))
    if has_dedicated_cover or (intro_card and len(photos_list) > 1 and (is_full_cover_intro or has_full_bg)):
        intro_slot_idx = 0
    else:
        intro_slot_idx = 1 if base_slot_count > 1 else 0
    first_slot_idx = intro_slot_idx if intro_end > 0.4 else 0

    if base_slot_count > 1:
        total_cycles = max(1, int(math.ceil(max(0.0, duration - cycle_start) / period)))
        needed_slots = max(base_slot_count, first_slot_idx + total_cycles + 1)
    else:
        needed_slots = 1

    photos_schedule = build_photo_cycle_sequence(body_photos, needed_slots)
    bg_photos_schedule = (
        build_photo_cycle_sequence(bg_photos, needed_slots)
        if bg_photos is not body_photos
        else photos_schedule
    )

    backdrop_cache: Dict[tuple, AnimatedBackdrop] = {}
    slots = []
    for idx in range(needed_slots):
        lay_name = layout_pool[idx % len(layout_pool)]
        cur_photo = bg_photos_schedule[idx] if is_full_bg_layout(lay_name) else photos_schedule[idx]
        _, _, px, py, pw, ph, fy = layout_geometry(mode, lay_name)
        bd_key = (lay_name, str(cur_photo))
        bd = backdrop_cache.get(bd_key)
        if bd is None:
            bd = AnimatedBackdrop(
                width, height, cur_photo,
                mode=mode, theme=theme, layout=lay_name,
                title=final_title, speaker=final_speaker, font_path=font_path,
                portrait_opacity=portrait_opacity,
            )
            backdrop_cache[bd_key] = bd
        slots.append((lay_name, bd, px, py, pw, ph, fy))

    transition_motions = [random_transition_motion(width, height) for _ in slots]
    intro_motion = random_transition_motion(width, height)

    # The first photo is the cover; move to the next photo when the intro reaches its cue.
    intro_bd: Optional[AnimatedBackdrop] = None
    if intro_end > 0.4:
        trans_dur = min(2.2, max(1.0, intro_end * 0.45))
        intro_trans_start = max(0.0, intro_end - trans_dur)
        intro_bd = AnimatedBackdrop(
            width, height, cover_photo,
            mode=mode, theme=theme, layout=eff_intro_layout or "intro-card",
            title=final_title, speaker=final_speaker, font_path=font_path,
            portrait_opacity=portrait_opacity,
            intro_title_pos=intro_title_pos,
            intro_scrim=intro_scrim,
            intro_hide_title=intro_hide_title,
            intro_title_size=intro_title_size,
            intro_speaker_size=intro_speaker_size,
        )
        print(f"[{mode}] Intro cover enabled ({intro_bd.layout}, cue #{cue_idx + 1}): 0.00s -> {intro_end:.2f}s (morph starts at {intro_trans_start:.2f}s)")

    cinema_sub: Optional[CinemaSubtitleRenderer] = None
    block_sub: Optional[LyricsBlockRenderer] = None
    layouts_by_w: Dict[int, List[RenderedCueLayout]] = {}
    layouts: List[RenderedCueLayout] = []
    if eff_subtitle_mode in ("subtitle-static", "subtitle-wave"):
        is_wave = eff_subtitle_mode == "subtitle-wave"
        print(
            f"[{mode}] Preparing cinema YouTube/Netflix subtitle renderer "
            f"({'wave' if is_wave else 'static'}, align={eff_text_align}) for {len(cues)} cues..."
        )
        cinema_sub = CinemaSubtitleRenderer(
            width=width,
            height=height,
            mode=mode,
            cues=cues,
            font_path=font_path,
            font_size=font_size,
            active_rgb=parse_hex_rgb(active_color, (255, 255, 255)),
            active_opacity=max(0.1, min(1.0, active_opacity)),
            wave=is_wave,
            text_align=eff_text_align,
        )
    elif eff_subtitle_mode == "lyrics-block":
        print(
            f"[{mode}] Preparing block lyrics renderer "
            f"(align={eff_text_align}, backdrop={lyrics_block_backdrop}) for {len(cues)} cues..."
        )
        block_sub = LyricsBlockRenderer(
            cues=cues,
            font_path=font_path,
            font_size=f_size,
            line_spacing=line_spacing,
            active_rgb=parse_hex_rgb(active_color, (255, 255, 255)),
            text_align=eff_text_align,
            backdrop=lyrics_block_backdrop,
        )
    else:
        crisp_active = eff_subtitle_mode == "lyrics-line"
        print(
            f"[{mode}] Preparing layout metadata for {len(cues)} subtitle cues "
            f"(mode={eff_subtitle_mode}, align={eff_text_align})..."
        )
        distinct_widths = sorted({s[4] for s in slots})
        for pw in distinct_widths:
            layouts_by_w[pw] = build_cue_layouts(
                cues,
                font_path,
                f_size,
                pw,
                line_spacing,
                cue_gap,
                active_rgb=parse_hex_rgb(active_color, (255, 255, 255)),
                active_opacity=max(0.1, min(1.0, active_opacity)),
                inactive_rgb=parse_hex_rgb(inactive_color, (96, 94, 96)),
                use_gpu=False,
                lazy_cpu=True,
                text_align=eff_text_align,
                crisp_active=crisp_active,
            )
        layouts = layouts_by_w[distinct_widths[0]]

    low_cuda_memory = False
    use_gpu_render = (
        HAS_CUDA_TORCH
        and all(s[1].gpu_ready for s in slots)
        and (intro_bd is None or intro_bd.gpu_ready)
    )
    if use_gpu_render:
        free_bytes, _ = torch.cuda.mem_get_info(0)
        render_reserve = max(192 * 1024**2, width * height * 3 * 4 * 8)
        minimum_cache = 16 * 1024**2
        required_bytes = render_reserve + minimum_cache
        if free_bytes < required_bytes:
            low_cuda_memory = True
            use_gpu_render = False
        else:
            set_gpu_layout_cache_limit(min(512 * 1024 * 1024, free_bytes - render_reserve))
    if HAS_CUDA_TORCH and not use_gpu_render:
        if low_cuda_memory:
            print(
                f"[{mode}] Low CUDA memory ({free_bytes / 1024**2:.0f} MiB free; "
                f"{required_bytes / 1024**2:.0f} MiB needed); using NumPy CPU rendering."
            )
        else:
            print(f"[{mode}] CUDA assets unavailable; falling back to NumPy CPU rendering.")
        backdrops = {id(s[1]): s[1] for s in slots}
        if intro_bd is not None:
            backdrops[id(intro_bd)] = intro_bd
        for backdrop in backdrops.values():
            for attr in tuple(vars(backdrop)):
                if attr.endswith("_t"):
                    setattr(backdrop, attr, None)
            backdrop.gpu_ready = False
        _clear_gpu_layout_asset_cache()
        clear_gpu_grid_caches()
        _clear_cpu_layout_asset_cache()
        torch.cuda.empty_cache()
    use_nvenc = encoder == "nvenc" or (
        encoder == "auto" and use_gpu_render and has_nvenc()
    )
    print(f"[{mode}] Frame renderer: {'PyTorch CUDA (' + torch.cuda.get_device_name(0) + ')' if use_gpu_render else 'NumPy CPU'}")
    if use_gpu_render:
        print(
            f"[{mode}] Lazy GPU subtitle cache: "
            f"{get_gpu_layout_cache_limit() / 1024**2:.0f} MiB maximum."
        )
    vcodec_args = (
        ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19"]
        if use_nvenc
        else ["-c:v", "libx264", "-preset", "fast", "-crf", "18"]
    )
    print(f"[{mode}] Video encoder: {'NVIDIA h264_nvenc' if use_nvenc else 'CPU libx264 (fast)'}")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    input_pix_fmt = "yuv420p" if use_gpu_render else "rgb24"
    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", input_pix_fmt,
        "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
        "-i", str(audio_path),
        *vcodec_args,
        "-pix_fmt", "yuv420p",
        "-colorspace", "bt709",
        "-color_primaries", "bt709",
        "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
        str(output_path),
    ]

    print(f"[{mode}] Output: {output_path}", flush=True)
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    frame_queue = Queue(maxsize=3)
    writer_errors: List[Exception] = []

    def write_frames():
        try:
            while True:
                frame_bytes = frame_queue.get()
                try:
                    if frame_bytes is None:
                        return
                    if not writer_errors:
                        proc.stdin.write(frame_bytes)
                except Exception as exc:
                    writer_errors.append(exc)
                finally:
                    frame_queue.task_done()
        finally:
            try:
                proc.stdin.close()
            except Exception as exc:
                writer_errors.append(exc)

    writer = Thread(target=write_frames, name="ffmpeg-frame-writer", daemon=True)
    writer.start()
    period = max(5.0, cycle_secs)
    fade_secs = min(2.4, period * 0.28)
    cycle_start = intro_end if intro_bd is not None else 0.0
    first_slot_idx = intro_slot_idx if intro_bd is not None else 0

    use_lyrics_karaoke = eff_subtitle_mode == "lyrics"

    def _composite_sub_gpu(bg_t, cue_layouts, t_val, px_v, py_v, pw_v, ph_v, fy_v):
        if cinema_sub is not None:
            return cinema_sub.composite_gpu(bg_t, t_val)
        if block_sub is not None:
            return block_sub.composite_gpu(bg_t, t_val, px_v, py_v, pw_v, ph_v)
        return composite_lyrics_gpu(
            bg_t, cue_layouts, t_val, px_v, py_v, pw_v, ph_v, fy_v,
            inactive_base_alpha=inactive_opacity,
            karaoke=use_lyrics_karaoke,
        )

    def _composite_sub_arr(bg_arr, cue_layouts, t_val, px_v, py_v, pw_v, ph_v, fy_v):
        if cinema_sub is not None:
            return cinema_sub.composite_arr(bg_arr, t_val)
        if block_sub is not None:
            return block_sub.composite_arr(bg_arr, t_val, px_v, py_v, pw_v, ph_v)
        return composite_lyrics_arr(
            bg_arr, cue_layouts, t_val, px_v, py_v, pw_v, ph_v, fy_v,
            inactive_base_alpha=inactive_opacity,
            karaoke=use_lyrics_karaoke,
        )

    last_gpu_slot_idx: Optional[int] = None
    intro_released = False
    try:
        for f_idx in range(total_frames):
            t = f_idx / fps
            if intro_bd is not None and t < intro_end:
                _, bd_target, px_t, py_t, pw_t, ph_t, fy_t = slots[intro_slot_idx]
                target_layouts = layouts_by_w.get(pw_t, [])
                if t < intro_trans_start:
                    if use_gpu_render and intro_bd.gpu_ready:
                        frame_bytes = intro_bd.render_bg_gpu(t, cycle_secs)
                    else:
                        frame_bytes = intro_bd.render_bg_arr(t, cycle_secs).tobytes()
                else:
                    trans_span = max(0.01, intro_end - intro_trans_start)
                    alpha = (t - intro_trans_start) / trans_span
                    alpha = alpha * alpha * (3.0 - 2.0 * alpha)
                    if use_gpu_render and intro_bd.gpu_ready:
                        if intro_bd.layout == "intro-full" or is_full_bg_layout(bd_target.layout):
                            intro_t = intro_bd.render_bg_gpu(t, cycle_secs)
                            target_bg_t = bd_target.render_bg_gpu(t, cycle_secs)
                            sub_t = _composite_sub_gpu(
                                target_bg_t.clone(),
                                target_layouts, t, px_t, py_t, pw_t, ph_t, fy_t,
                            )
                            frame_bytes = (intro_t * (1.0 - alpha) + sub_t * alpha).clamp(0.0, 255.0)
                        else:
                            bg_t = intro_bd.render_bg_gpu(t, cycle_secs, apply_overlay=False)
                            morphed_t = _render_layout_transition_gpu(
                                bg_t, intro_bd, bd_target, alpha, intro_motion,
                            )
                            sub_t = _composite_sub_gpu(
                                morphed_t.clone(),
                                target_layouts, t, px_t, py_t, pw_t, ph_t, fy_t,
                            )
                            frame_bytes = (morphed_t * (1.0 - alpha) + sub_t * alpha).clamp(0.0, 255.0)
                    else:
                        if intro_bd.layout == "intro-full" or is_full_bg_layout(bd_target.layout):
                            intro_arr = intro_bd.render_bg_arr(t, cycle_secs).astype(np.float32)
                            target_bg_arr = bd_target.render_bg_arr(t, cycle_secs)
                            sub_arr = _composite_sub_arr(
                                target_bg_arr.copy(),
                                target_layouts, t, px_t, py_t, pw_t, ph_t, fy_t,
                            ).astype(np.float32)
                            blended = intro_arr * (1.0 - alpha) + sub_arr * alpha
                            frame_bytes = np.clip(blended, 0, 255).astype(np.uint8).tobytes()
                        else:
                            bg_only_arr = intro_bd.render_bg_arr(t, cycle_secs, apply_overlay=False)
                            morphed_bg = _render_layout_transition(
                                bg_only_arr, intro_bd, bd_target, alpha, intro_motion,
                            )
                            sub_arr = _composite_sub_arr(
                                morphed_bg.copy(),
                                target_layouts, t, px_t, py_t, pw_t, ph_t, fy_t,
                            )
                            blended = morphed_bg.astype(np.float32) * (1.0 - alpha) + sub_arr.astype(np.float32) * alpha
                            frame_bytes = np.clip(blended, 0, 255).astype(np.uint8).tobytes()
            elif len(slots) > 1:
                if intro_bd is not None and not intro_released:
                    intro_bd.release_gpu_overlay()
                    intro_released = True
                cycle_elapsed = max(0.0, t - cycle_start)
                cycle_idx = int(cycle_elapsed // period)
                slot_idx = (first_slot_idx + cycle_idx) % len(slots)
                if last_gpu_slot_idx is not None and last_gpu_slot_idx != slot_idx:
                    prev_bd = slots[last_gpu_slot_idx][1]
                    cur_bd = slots[slot_idx][1]
                    if prev_bd is not cur_bd:
                        prev_bd.release_gpu_overlay()
                last_gpu_slot_idx = slot_idx
                within = cycle_elapsed - cycle_idx * period
                _, bd_a, px_a, py_a, pw_a, ph_a, fy_a = slots[slot_idx]
                if within >= period - fade_secs and t + fade_secs < duration:
                    alpha = (within - (period - fade_secs)) / fade_secs
                    alpha = alpha * alpha * (3.0 - 2.0 * alpha)
                    next_idx = (slot_idx + 1) % len(slots)
                    _, bd_b, px_b, py_b, pw_b, ph_b, fy_b = slots[next_idx]
                    cur_px = int(round(px_a + (px_b - px_a) * alpha))
                    cur_py = int(round(py_a + (py_b - py_a) * alpha))
                    cur_pw = int(round(pw_a + (pw_b - pw_a) * alpha))
                    cur_ph = int(round(ph_a + (ph_b - ph_a) * alpha))
                    cur_fy = fy_a + (fy_b - fy_a) * alpha
                    cur_layouts = layouts_by_w.get(pw_a if alpha < 0.5 else pw_b, [])
                    if use_gpu_render:
                        if is_full_bg_layout(bd_a.layout) or is_full_bg_layout(bd_b.layout):
                            bg_a_t = bd_a.render_bg_gpu(t, cycle_secs)
                            bg_b_t = bd_b.render_bg_gpu(t, cycle_secs)
                            morphed_t = (bg_a_t * (1.0 - alpha) + bg_b_t * alpha).clamp(0.0, 255.0)
                        else:
                            bg_t = bd_a.render_bg_gpu(t, cycle_secs, apply_overlay=False)
                            morphed_t = _render_layout_transition_gpu(
                                bg_t, bd_a, bd_b, alpha, transition_motions[slot_idx],
                            )
                        frame_bytes = _composite_sub_gpu(
                            morphed_t,
                            cur_layouts, t, cur_px, cur_py, cur_pw, cur_ph, cur_fy,
                        )
                    else:
                        if is_full_bg_layout(bd_a.layout) or is_full_bg_layout(bd_b.layout):
                            bg_a_arr = bd_a.render_bg_arr(t, cycle_secs).astype(np.float32)
                            bg_b_arr = bd_b.render_bg_arr(t, cycle_secs).astype(np.float32)
                            morphed_bg = np.clip(
                                bg_a_arr * (1.0 - alpha) + bg_b_arr * alpha,
                                0,
                                255,
                            ).astype(np.uint8)
                        else:
                            bg_only_arr = bd_a.render_bg_arr(t, cycle_secs, apply_overlay=False)
                            morphed_bg = _render_layout_transition(
                                bg_only_arr, bd_a, bd_b, alpha, transition_motions[slot_idx],
                            )
                        frame_bytes = _composite_sub_arr(
                            morphed_bg,
                            cur_layouts, t, cur_px, cur_py, cur_pw, cur_ph, cur_fy,
                        ).tobytes()
                else:
                    slot_layouts = layouts_by_w.get(pw_a, [])
                    if use_gpu_render:
                        frame_bytes = _composite_sub_gpu(
                            bd_a.render_bg_gpu(t, cycle_secs),
                            slot_layouts, t, px_a, py_a, pw_a, ph_a, fy_a,
                        )
                    else:
                        frame_bytes = _composite_sub_arr(
                            bd_a.render_bg_arr(t, cycle_secs),
                            slot_layouts, t, px_a, py_a, pw_a, ph_a, fy_a,
                        ).tobytes()
            else:
                _, bd, px, py, pw, ph, fy = slots[0]
                if use_gpu_render:
                    frame_bytes = _composite_sub_gpu(
                        bd.render_bg_gpu(t, cycle_secs),
                        layouts, t, px, py, pw, ph, fy,
                    )
                else:
                    frame_bytes = _composite_sub_arr(
                        bd.render_bg_arr(t, cycle_secs),
                        layouts, t, px, py, pw, ph, fy,
                    ).tobytes()

            if use_gpu_render:
                frame_bytes = gpu_rgb_to_yuv420p_bytes(frame_bytes)
            frame_queue.put(frame_bytes)

            if (f_idx + 1) % (fps * 5) == 0 or f_idx + 1 == total_frames:
                pct = (f_idx + 1) * 100.0 / total_frames
                print(f"[{mode}] Progress: {f_idx + 1}/{total_frames} ({pct:.1f}%)")
    finally:
        frame_queue.put(None)
        writer.join()
        ret = proc.wait()
        if writer_errors:
            raise RuntimeError(f"ffmpeg frame writer failed: {writer_errors[0]}")
        if ret != 0:
            raise RuntimeError(f"ffmpeg exited with code {ret}")

    print(f"[{mode}] Done! Saved to: {output_path}")
