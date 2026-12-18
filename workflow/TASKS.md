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
- [x] **T-098** — Verified `gap-long` QC filter in `qc.ts` and `SoundSubTab.tsx` (both use `roundMs(next.start - curr.end) > 0.50`), unified `SoundSubTab.tsx` to reference `DEFAULT_QC_MAX_GAP_SEC`, corrected misleading JSDoc in `qc.ts`, and added unit tests in `qc.test.ts` covering `0.40s` / `0.50s` / `0.51s` gaps _(antigravity, 2026-12-18)_
- [x] **T-097** — Unified button `font-size: 14px`, `min-height: 32px`, and padding across `App.css` (right sidebar `.sermon-right`, `AlignPanel`, `.qc-pill`, `.qc-action-btn`, `.status-dot-btn`, `.sermon-pill`, `.sound-sub-unified-row`, `.sermon-actions-compact`, `.sermon-export-btn`, `.block-head button`, `.transport button`) to match `Open Media` / `Open SRT` top-bar buttons _(antigravity, 2026-12-18)_
- [x] **T-096** — Reordered `.sermon-right` in `SoundSubTab.tsx` to (1) `AlignPanel`, (2) Media Player + Listen buttons, (3) Export frame; and moved `เพิ่มศัพท์เฉพาะทาง` next to `Play sound when done` in `.align-row-top` (`AlignPanel.tsx`) _(antigravity, 2026-12-18)_
- [x] **T-095** — Merged `Sub` editing into `Sound` table (`TimeField` for start/end routed through `setBlockTimes`, inline `<input>` for `ข้อความ` bound to `editText` with input-target guard in `handleTableKeyDown`) and added `"gap-long"` (`> 0.5s` from previous cue) to `qc.ts`/`qc.test.ts` plus the `ห่างเกิน (N)` QC filter button in `SoundSubTab.tsx` _(antigravity, 2026-12-18)_
- [x] **T-094** — Unified font size to `13px` across `.sermon-right` (sidebar buttons, labels, `.align-sidebar-card`, `.align-row-top`, `.align-grid-2`, `.align-vocab-btn`, `.align-notify-check`, `.sermon-group`, `.sermon-pill`, `.sermon-check`, `.sermon-name-row`, `.sermon-path`) and the Sub/Sound toolbar rows (`.sound-sub-unified-row`, `.sermon-actions-compact`, `.qc-pill`, `.sermon-pill`, `.sermon-search`, font/follow buttons, `.sermon-selection-summary`) _(antigravity, 2026-12-18)_
- [x] **T-093** — Reorganize `AlignPanel` in the right sidebar from ragged flex-wrap groups into structured aligned rows and 2-column grids (`.align-sidebar-card`, `.align-row-top`, `.align-grid-2`, `.align-vocab-btn`) _(antigravity, 2026-12-18)_
- [x] **T-092** — Phase 4 (Sound | Sub sidebar & top-bar polish): Merged `Transcript & Align` (`AlignPanel`) into the unified right sidebar alongside Listen & Export (removing sidebar tabs and section headings), grouped `PlayerPane` with `ฟังที่ติ๊กทั้งหมด`/`ฟังเฉพาะที่เลือกอยู่`, converted `Transcript for alignment` into a modal/dialog popup, restored top-bar `.ui-toolbar-stack`/`.ui-card`/`.ui-file-chip` height & button sizing, and removed the 4 clip export UI controls (`เผื่อหัว`, `เผื่อท้าย`, `Fade`, `LUFS`) while keeping default values in code _(antigravity, 2026-12-18)_
- [x] **T-091** — Phase 3 (Sound | Sub layout refinement): Remove the duplicate `AI & เครื่องมือ` sidebar tab, remove the Waveform from Sound | Sub, move the Media player (`<video>`/`<audio>` + controls, keeping `getMedia()` and subtitle overlay working) into the right sidebar, and move `AlignPanel` (Transcript for alignment + all its tools) into a tab in the right sidebar alongside `ฟัง & Export` _(antigravity, 2026-12-18)_
- [x] **T-090** — Phase 2: Consolidate Sound | Sub toolbars above the table (merge QC + Sub/Sound + search/font into 1 row, compact/contextual block action bar) and organize the right Sidebar with tabs (`ฟัง & Export` / `AI & เครื่องมือ`) _(antigravity, 2026-12-18)_
- [x] **T-089** — Phase 1: Increase vertical space for the Sound | Sub table by making Transcript for alignment collapsible, compacting the top file bar, reducing/collapsing the Waveform, and moving Zoom controls/hint onto the waveform _(antigravity, 2026-12-18)_
- [x] **T-088** — Sound/Sub table columns: rename `ระยะ` to `ยาว`, and add a new `ห่าง` column right after it showing the gap in seconds from the previous cue's end to the current cue's start (e.g. `0.43`); highlight gaps `> 0.5` in the theme's accent color and bold _(antigravity, 2026-12-18)_
- [x] **T-087** — Merge the Subtitles (`ซับไตเติล`) and Audio Clips (`ทำเสียง`) tabs into one unified tab named `Sound | Sub`: move the Sound tab's media/waveform player under QC and remove the old Sync/Subtitles-side player so there is a single unified player where Follow Playhead works directly in place _(antigravity, 2026-12-18)_
- [x] **T-086** — Fix offline OpenThai 2.1 transcription seeming to do nothing: save `.txt`, auto-run forced alignment to generate subtitle blocks & `.srt`, guard empty output, and separate `activeRun === "offline"` state _(antigravity, 2026-12-15)_
- [x] **T-085** — Batch alignment UI: “Choose Whole Folder” opens a queue dialog like Video Maker; it shows `.srt` status, skip-existing control, and missing `.txt` linking; confirming stores the queue and “Align & Generate SRT” starts it with xx/xx Process progress _(copilot, 2026-12-12)_
- [x] **T-084** — Batch Video: remove all photo selection/state and its summary row from the batch-folder dialog; the batch run uses only the shared top-bar photo picker _(copilot, 2026-12-12)_
- [x] **T-083** — Batch Subtitles: initial native-folder direct flow; superseded by T-085, which restores the queue-selection dialog requested by the Video Maker pattern _(copilot, 2026-12-12)_
- [x] **T-081** — Video Maker UI: replace theme/font dropdowns with palette and font-icon pickers; move Open SRT → Choose Photos → Make Multiple Videos beside Open Media; use the same multi-photo picker for batch rendering and display the selected SRT filename; filter batch videos to media with an `.srt`; reorganize the batch dialog; remove the post-render Open Video button and keep Open Folder; default every aspect ratio and layout to selected; allow episode titles to omit `EP.###`; make “End flush with next cue” the default and remove its toggle; remove Waveform/layout toolbar actions _(copilot, 2026-12-12)_
- [x] **T-082** — Subtitles workflow: add single-file Stop and reliable folder cancellation; change Batch Folder to multi-file selection; filter folder transcription jobs by existing `.srt`; format elapsed/duration as h/m/s; remove the transcript text zone and auto-match result window and Thai/Dhamma preset; order Open Media/Open SRT/Open TXT/Batch actions; add inline API-key entry beside the Transcribe via API-key action _(copilot, 2026-12-12)_
- [x] **T-080** — Keep the selected first photo as cover but randomize the remaining photo order per batch video _(copilot, 2026-12-11)_
- [x] **T-079** — Randomize selected layout order and smooth transition motion; independently randomize theme color intervals (30–60s), with rollback switches _(copilot, 2026-12-11)_
- [x] **T-078** — Use the first selected photo as the intro cover, then transition to the next photo when the first subtitle cue begins _(copilot, 2026-12-11)_
- [x] **T-068** — Keep Ambient Video Maker rendering on CUDA when practical by lowering the fixed memory reserve and deriving a bounded lazy subtitle-sprite cache from free VRAM _(copilot, 2026-12-11)_
- [x] **T-069** — Convert CUDA RGB frames to BT.709 YUV420p before piping to ffmpeg and overlap encoding with rendering using a bounded writer queue _(copilot, 2026-12-11)_
- [x] **T-070** — Translate Ambient Video Maker renderer, cache, encoder, progress and completion logs into plain Thai _(copilot, 2026-12-11)_
- [x] **T-071** — Verified the render-completion dialog offers reveal-output-folder actions; T-081 later removed the one-click Open Video action _(copilot, 2026-12-11)_
- [x] **T-072** — Emphasize the output-folder control and clearly show that it is required before rendering _(copilot, 2026-12-11)_
- [x] **T-073** — Apply “End flush with next cue” to every selected audio clip with one click _(copilot, 2026-12-11)_
- [x] **T-074** — Separate Ctrl/Shift range highlighting from checkmarks and let Space toggle the highlighted set _(copilot, 2026-12-11)_
- [x] **T-075** — Share media/SRT open controls across tabs, remove duplicate pickers and use one multi-select photo picker _(copilot, 2026-12-11)_
- [x] **T-076** — Remove the app icon and version badge from the toolbar _(copilot, 2026-12-11)_
- [x] **T-077** — Remove the explicit native menu and rename the window title to `ws:nhws studio` _(copilot, 2026-12-11)_
- [x] **T-067** — Prevent Ambient Video Maker GPU/CPU memory exhaustion by checking available VRAM and using a bounded lazy CPU sprite cache when GPU rendering is unavailable _(copilot, 2026-12-10)_
- [x] **T-065** — Ambient Video Maker integration: bundled `scripts/make_video.py` + Thai fonts (`Sarabun`, `IBMPlexSansThai`), Rust `check_ambient_python` & `render_ambient_video` commands with live progress, and `AmbientVideoDialog` UI (`src/components/AmbientVideoDialog.tsx`, `src-tauri/src/ambient.rs`) _(antigravity, 2026-12-09)_
- [x] **T-064** — Sermon-Transcriber integration: Windows `nvidia/*/bin` CUDA DLL auto-discovery & `BatchedInferencePipeline` GPU profiles in `align.rs`/`AlignDialog`, plus block selection checkboxes and `export_audio_clips` (`src/lib/audio/clips.ts`, `src-tauri/src/clips.rs`, `src/components/ClipsDialog.tsx`) _(antigravity, 2026-12-09)_
- [x] **T-063** — Forced Alignment: import existing `.txt` transcript + audio/video to align timestamps and generate `.srt` locally via `faster-whisper` (Python/CUDA/CPU) or local Whisper HTTP endpoint (`/audio/transcriptions`), using 0 API tokens (`src/lib/align/`, `src-tauri/src/align.rs`, `src/components/AlignDialog.tsx`) _(antigravity, 2026-12-09)_
- [x] **T-012** — Undo/redo across the whole block list: snapshot stack in `src/lib/history/stack.ts`, every store edit records a labelled step, keystroke/nudge runs coalesce, no-op edits record nothing, ⌘Z/⇧⌘Z/Ctrl+Y plus two toolbar arrows. Replaces the one-step bulk-edit undo _(claude-code, 2026-07-25)_
- [x] **T-060** — Waveform wheel zoom was unreachable on Windows (WebView2 takes Ctrl+scroll for its page zoom): a plain scroll now zooms, Shift/horizontal scroll pans, line- and page-mode deltas are scaled, and ⌘/Ctrl with `+`/`−`/`0` zooms from the keyboard (`src/lib/waveform/zoom.ts`) _(claude-code, 2026-07-25)_
- [x] **T-047** — Export menu: original, per-language, original+translation stacked, or every language into a folder; file names from a Settings prefix + `{media}/{project}/{lang}/{date}` pattern with a live preview _(claude-code, 2026-07-22)_
- [x] **T-046** — Drag-and-drop a video, audio file or `.srt` onto the window, and a Close button that clears media, blocks and the open project _(claude-code, 2026-07-22)_
- [x] **T-045** — Multi-language subtitles: `SubtitleBlock.translations`, editable rows under each block's source text, an optional second overlay line, and SQLite schema v2 (`projects.translations`) to persist them _(claude-code, 2026-07-22)_
- [x] **T-057** — UI pass: wrapping toolbar and dialog action rows (long Thai labels), compact auto-growing translation rows, consistent focus ring, dark scrollbars _(claude-code, 2026-07-22)_
- [x] **T-058** — About window: app/bundle version, identifier, Tauri, platform, DB schema, ffmpeg, plus a stale-build warning (`app_info` command) _(claude-code, 2026-07-22)_
- [x] **T-059** — Translation resumes: only untranslated blocks are sent, complete languages are skipped, and a Stop button ends a run between requests without losing what landed _(claude-code, 2026-07-22)_
- [x] **T-054** — Shareable project files: `.srtproj` bundle (SRT + translations + settings + media reference), Export/Import in the Projects dialog, `path_exists` to check the media resolves here. Fixes the translation API key being stored in saved projects _(claude-code, 2026-07-22)_
- [x] **T-053** — Provider catalogue (Ollama, LM Studio, other local · Anthropic, OpenAI, Gemini, other cloud) with the Anthropic messages protocol in Rust, and model auto-detection via `list_models` feeding the model field _(claude-code, 2026-07-22)_
- [x] **T-044** — Translation pipeline: local or cloud provider (`translate_chat` in Rust), batched requests carrying ±N blocks of read-only context, per-batch progress in the log and on the toolbar, per-block re-translate _(claude-code, 2026-07-22)_
- [x] **T-043** — Interface localisation with English + Thai dictionaries, typed against the English keys; language picker in Settings, OS language on first run _(claude-code, 2026-07-22)_
- [x] **T-042** — Tabbed Settings: General, Model & prompt, Translation, Export _(claude-code, 2026-07-22)_
- [x] **T-040** — Waveform failed to render for most video containers (webview `decodeAudioData`); peaks now decoded by ffmpeg in Rust, with a flat empty-track fallback when there is no audio _(claude-code, 2026-07-22)_
- [x] **T-030** — Versioning system: `package.json` as the single source, `bun run version` mirrors it into Cargo.toml/tauri.conf.json + CHANGELOG, version shown in toolbar/Settings/log; SQLite `user_version` migrations _(claude-code, 2026-07-22)_
- [x] **T-031** — SQLite persistence (`src-tauri/src/db.rs`, rusqlite bundled): projects (media path + SRT + settings snapshot) and app settings, with a Projects dialog — supersedes T-014 _(claude-code, 2026-07-22)_
- [x] **T-032** — App logo (`public/logo-srt-editor.png`) in the toolbar and as the favicon _(claude-code, 2026-07-22)_
- [x] **T-033** — `lucide-react` icon set replaces the unicode glyphs _(claude-code, 2026-07-22)_
- [x] **T-034** — Cut splits at the exact caret (mid-word included) via `splitBlockAtChar`/`cutBlockAtCaret`; ⌘/Ctrl+Enter cuts, Backspace at the start merges into the previous block, Delete at the end merges the next _(claude-code, 2026-07-22)_
- [x] **T-035** — Resizable pane widths (player column, process log) with a CSS-variable splitter that avoids re-renders while dragging; widths persist _(claude-code, 2026-07-22)_
- [x] **T-039** — Burnt-orange / brown accent across the UI, waveform and regions _(claude-code, 2026-07-22)_
- [x] **T-013** — Waveform regions are draggable and resizable, routed through `setBlockTimes` _(claude-code, 2026-07-22)_
- [x] **T-024** — Drag-to-scrub the block timecode fields (0.02 s per pixel, Shift for fine); wheel nudges while focused _(claude-code, 2026-07-22)_
- [x] **T-025** — Waveform zoom (buttons + modifier-scroll, 4–600 px/s) with horizontal scrolling, and labelled block regions on the waveform _(claude-code, 2026-07-22)_
- [x] **T-019** — Sidebar layout option — player in its own column, suits 9:16 video; toggle persists _(claude-code, 2026-07-22)_
- [x] **T-020** — Subtitle overlay preview on the video, driven per frame so it tracks playback _(claude-code, 2026-07-22)_
- [x] **T-021** — Editable start/end timecodes per block with a no-overlap ripple onto neighbours; "Open SRT" to edit an existing subtitle file _(claude-code, 2026-07-22)_
- [x] **T-016** — Fix "Load failed": move the Gemini call from the webview into Rust (`reqwest`), default model → `gemini-3.1-pro-preview`, drop the `@google/genai` dependency _(claude-code, 2026-07-22)_
- [x] **T-017** — Fix audio-only files rendering no player controls (`<audio>` instead of `<video>`) _(claude-code, 2026-07-22)_
- [x] **T-001** — Scaffold Tauri v2 + React TS app with bun in `srt-editor/` _(claude-code, 2026-07-22)_
- [x] **T-002** — Set up `workflow/` agent coordination layer _(claude-code, 2026-07-22)_
- [x] **T-003** — Rust commands: check_ffmpeg, extract_audio_chunks (ffmpeg segment), read_chunk_base64, save_text_file _(claude-code, 2026-07-22)_
- [x] **T-004** — Pure libs: SRT time/generate/parse, block ops (merge prev/next, split, edit, remove), chunk offset/merge _(claude-code, 2026-07-22)_
- [x] **T-005** — Gemini client (`@google/genai`, JSON response schema) + default prompt/model settings _(claude-code, 2026-07-22)_
- [x] **T-006** — Generation pipeline with per-step process logging + progress _(claude-code, 2026-07-22)_
- [x] **T-007** — UI: Toolbar, PlayerPane (wavesurfer waveform + regions), ProcessPanel, BlockList/BlockItem, SettingsDialog, minimal dark CSS _(claude-code, 2026-07-22)_
- [x] **T-008** — Unit tests (vitest, 24 tests) + `bun run build` + `cargo check` green _(claude-code, 2026-07-22)_
- [x] **T-009** — Verify ffmpeg chunk command against real generated audio (70s → 30/30/10) _(claude-code, 2026-07-22)_
- [x] **T-010** — Launch `bun tauri dev`, confirm app boots _(claude-code, 2026-07-22)_
