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

## Done
- [x] **T-114** — Refactored `VideoTab.tsx` layout selection into 3 main multi-select categories (**Card** with collapsible subtype popover, **Full-screen background** with collapsible Clear/Blurred popover, and **Soft feathered edge**), extracted pure layout/migration logic into `src/lib/ambient/layouts.ts` (+ 12 unit tests in `layouts.test.ts`), added `en.ts`/`th.ts` i18n keys and `.ambient-layout-chip` styles in `App.css`, and added `full-bg-blur` (~7.5px Gaussian blur + 85% brightness), smooth full-bg crossfade transitions, and a `uint8` fix in `render_bg_arr` inside `scripts/make_video.py` _(antigravity, 2026-12-20)_
- [x] **T-113** — Unified single-file and batch video output-name resolution by extracting `sanitizeOutputBaseName` and `buildVideoOutputName` in `src/lib/ambient/title.ts` (with unit tests in `title.test.ts`), and updating `VideoTab.tsx` batch render mode to pass `buildVideoOutputName(stem, batchTitle, stem)` instead of raw `stem` as `outName` to `render_ambient_video` _(antigravity, 2026-12-19)_
- [x] **T-112** — Polished `:root[data-theme="cozy-planner"]` in `App.css`: set `.sermon-table .time-field` color to `#463628` for readable `start`/`end` timecodes, styled `.folder-tabs .folder-tab` workspace tabs in warm cookie-brown (`#E8D4BC` / `#DFC6A8` with `#463628` text), styled `.align-segmented-control > button` with `#F5ECE0` idle and `#C3D3EA` active, and expanded sibling-button pastel cycling to 5 colors (`#C3D3EA`, `#C4DCDB`, `#F3CDC5`, `#DDD4EC`, `#F3E4B8`) with `#463628` text _(antigravity, 2026-12-18)_
- [x] **T-110** — Refined `:root[data-theme="cozy-planner"]` in `App.css`: kept cream background (`#FBF7EF`), card (`#FFFDF9`), dark brown text (`#463628`), muted (`#7A6756`), and border (`#E5D7C6`); added 3-color pastel cycling (`#C3D3EA`, `#C4DCDB`, `#F3CDC5`) for sibling buttons in top-bar/QC/action rows, warm light-brown idle buttons (`#F5ECE0`, border `#E3D3BF`), and pastel peach Primary CTA (`#ECC4BC`), all with `#463628` text and clear hover/active states _(antigravity, 2026-12-18)_
- [x] **T-111** — Removed `PanelRightClose`/`PanelRightOpen` toggle button in `SoundSubTab.tsx`, added visible vertical grip handle (`.sermon-resizer-grip`) inside `.sermon-resizer`, enabled dragging past the 180px threshold to collapse `.sermon-right`, and kept `.sermon-resizer` visible at the right edge when collapsed to drag or click back open _(antigravity, 2026-12-18)_
- [x] **T-109** — Localized `workspace.soundSub` in `th.ts` to `"เสียง | ซับ"`, localized theme/font preset labels in `theme.ts` + `Toolbar.tsx` and ETA helper in `schedule.ts`, and audited/translated hardcoded Thai UI strings into `en.ts`/`th.ts` across `App.tsx`, `PlayerPane.tsx`, `AboutDialog.tsx`, `AlignPanel.tsx`, `AmbientVideoDialog.tsx`, `BatchAlignDialog.tsx`, `BatchVideoDialog.tsx`, `BlockItem.tsx`, `BlockList.tsx`, `SettingsDialog.tsx`, `SoundSubTab.tsx`, `VideoTab.tsx`, `YouTubeUploadFloat.tsx`, `openFiles.ts`, and `youtubeQueue.ts` _(antigravity, 2026-12-18)_
