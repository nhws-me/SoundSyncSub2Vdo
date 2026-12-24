# TASKS

Rules for all agents:
1. Before starting a task: move it to **In Progress**, add your agent name and today's date
2. After finishing: move it to **Done**, keep the agent name and date
3. If you discover a new task while working: add it to **Pending** with a `T-NNN` ID
4. Only one agent should own a task at a time — don't start a task already **In Progress**

## Experimental Work
> **ทดลอง:** งาน T-068–T-077 และ T-079–T-080 เป็นการทดลองใช้งาน หากไม่เวิร์ค ผู้ใช้อาจย้อนกลับไปใช้โค้ดก่อนเริ่มชุดงานนี้ได้ ต้องรักษาจุดอ้างอิงก่อนเริ่มและหลีกเลี่ยงการทับการเปลี่ยนแปลงอื่นที่ไม่เกี่ยวข้อง.
> จุดอ้างอิงก่อน T-079 คือ HEAD `dc036c8` พร้อมการเปลี่ยนแปลง T-078 ใน worktree. T-079 มีสวิตช์ rollback ใน `scripts/make_video.py`; ปิด `RANDOMIZE_TRANSITION_LAYOUTS`, `RANDOMIZE_TRANSITION_MOTION` และ `RANDOMIZE_THEME_TIMING` เพื่อคืนลำดับ layout, เส้นทางการเคลื่อน และรอบสีที่ผูกกับ `cycleSecs` แบบเดิม โดยคงพฤติกรรม T-078 ไว้ — อย่า restore `make_video.py` ทั้งไฟล์.
> T-080 สุ่มลำดับรูปหลังภาพปกต่อวิดีโอ; ปิด `RANDOMIZE_PHOTO_SEQUENCE` เพื่อคืนลำดับรูปที่เลือกไว้ โดยยังคงรูปปกเดิม.

## In Progress

## Pending
- [ ] **T-125b** — Split `src/components/VideoTab.tsx` (3,183 lines) into cohesive subcomponents/hooks (aspect config card, style presets bar, YouTube/TikTok upload modal, render/batch orchestration); update `workflow/CONTEXT.md` afterwards _(backlog, 2026-12-24)_
- [ ] **T-125c** — Split oversized Sound/Settings UI components: `SoundSubTab.tsx` (1,324 lines), `SettingsDialog.tsx` (1,283 lines), `AlignPanel.tsx` (1,094 lines), and `store.ts` (883 lines) into feature-scoped modules; update `workflow/CONTEXT.md` afterwards _(backlog, 2026-12-24)_
- [ ] **T-125d** — Split oversized backend/render files: `scripts/make_video.py` (3,215 lines) and `src-tauri/src/align.rs` (1,423 lines) into cohesive modules; update `workflow/CONTEXT.md` afterwards _(backlog, 2026-12-24)_

## Done
- [x] **T-125a** — Split `src/App.css` (5,354 lines) into 15 feature-scoped CSS files under `src/styles/` (219–483 lines each, 0 line diffs vs original) imported in exact original cascade order from `src/App.css`; updated `workflow/CONTEXT.md` map _(antigravity, 2026-12-24)_
- [x] **T-136** — Project housekeeping per playbook: removed unused dead code (`lib/waveform/`, `wavesurfer.js`, `lib/project/bundle.ts`, `lib/settings/share.ts`, `lib/captions/ass.ts`, `lib/captions/fonts.ts`, `lib/translate/run.ts`, `waveColors`), trimmed `workflow/RULES.md` from 26 to 15 project-level rules (moving file-specific rules into code comments), archived 7 older Done tasks (`T-123`–`T-130`) into `workflow/ARCHIVE.md`, split `T-125` into 4 phased sub-tasks (`T-125a`–`T-125d`), and synced `workflow/CONTEXT.md` _(antigravity, 2026-12-24)_
- [x] **T-134** — Improved photo randomization across `scripts/make_video.py`, `src-tauri/src/ambient.rs`, and `src/components/VideoTab.tsx`: kept `photos[0]` fixed as cover, added `--prev-photo-order` and `previous_order` handling in `order_photos_for_video` (with deterministic fallback swap) plus Rust/frontend last-order tracking across re-renders, multi-aspect jobs, and batch renders so `len(rest) >= 2` never repeats the immediately previous order; printed `[mode] Photos order: ...` to stdout/Process Log; added `build_photo_cycle_sequence` + `AnimatedBackdrop` caching in `generate_video` to reshuffle each new cycle in long videos without adjacent duplicate photos; added 5 Python unit tests in `scripts/test_make_video.py` (13/13 passing) _(antigravity, 2026-12-24)_
- [x] **T-135** — Export `.txt` & Copy formatted paragraphs in `SoundSubTab.tsx`: added `blocksToParagraphs` (`DEFAULT_PARAGRAPH_PAUSE_SEC = 1.8`, ms-rounded gap check for floating-point safety) in `src/lib/srt/text.ts` with 5 new Vitest tests in `text.test.ts` (joining consecutive cues with a space, inserting `\n\n` on `>= 1.8s` pause or skipped unselected cue); added `Export .txt` button and compact `Copy` icon button beside `Export .srt` in the Export panel with `en.ts`/`th.ts` localization _(antigravity, 2026-12-24)_
- [x] **T-133** — Inline merge-between-blocks button in `SoundSubTab.tsx`: added a compact hover/focus merge icon button on the seam between adjacent visible rows (1-click merges block `i` and `i+1` via existing `mergeNext` / `edit()` for 1-step `Ctrl+Z` undo without checkboxes, hidden when filtered rows are non-adjacent), and changed the top toolbar `รวม X ประโยค` button to appear only when 3+ blocks are checked _(antigravity, 2026-12-24)_
- [x] **T-132** — Fixed Toast notifications hidden behind YouTube upload float/modal: raised `.toasts` `z-index` to `1500` in `src/App.css`, tracked live rendered height of `YouTubeUploadFloat` via `ResizeObserver` in `src/state/youtubeQueue.ts` (`floatHeight`), and automatically offset `.toasts.toasts-above-float` above the upload float in `src/components/Toasts.tsx` _(antigravity, 2026-12-24)_
- [x] **T-131** — Made bottom-right `YouTubeUploadFloat` interactive: clicking the collapsed queue card expands a detailed scrollable queue panel showing every item's status (`queued` / `uploading` with live progress & ETA / `done` with YouTube link / `error` with wrapped error message / `cancelled`) plus per-item cancel/remove and cancel-all/clear-finished actions; synced minimized single-upload modal state (`minimizedSingle`) from `VideoTab.tsx` into `useYouTubeQueueStore` so a clickable restore card appears at bottom-right (even when switching tabs) to reopen the upload modal, with `en.ts`/`th.ts` localization _(antigravity, 2026-12-24)_
