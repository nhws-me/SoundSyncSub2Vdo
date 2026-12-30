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
- [x] **T-185** — Case-Insensitive English Matching in Glossary (`src/lib/align/glossary.ts` + `glossary.test.ts`): match `wrong => right` rules case-insensitively with ASCII word-boundary guards so e.g. `lawofkamma => LawOfKamma` also matches `LawOfKamma`, `LawofKamma`, and `LAWOFKAMMA`, while `ai => AI` does not mutate `said` or `email`; deduplicated `vocabTerms` case-insensitively and used a replacement callback to keep `$` safe _(antigravity, 2026-12-30)_
- [x] **T-184** — Auto-Space Thai / English / Number Boundaries in Subtitles (`src/lib/align/spacing.ts` + `spacing.test.ts`, `useAlignRunner.ts`, `batchAlignRunner.ts`, `pipeline/align.ts`): added pure helpers `addThaiInlineSpacing` and `applyThaiInlineSpacingToBlocks` that insert single spaces between Thai text and adjacent English words/numbers (e.g. `"ราคา500บาท"` → `"ราคา 500 บาท"`, `"ใช้แอปYouTubeดู"` → `"ใช้แอป YouTube ดู"`), keep compound tokens intact (`EP.082`, `2,500`, `19:00`, `UTF-8`, `3.14`), collapse duplicate spaces, trim each line, and preserve block ids/timestamps/translations; applied after transcription/alignment in both `Media>txt&srt` (`useAlignRunner.ts`, `batchAlignRunner.ts`) and `txt>srt` (`pipeline/align.ts`) _(antigravity, 2026-12-30)_
- [x] **T-183** — Make `Media>txt&srt` Respect `"ชนถัดไป"` / `"พอดีคำพูด"` End-Timing Toggle (`useAlignRunner.ts`, `batchAlignRunner.ts`): replaced hardcoded `setBlockGapBeforeNext(..., 0.4, 0.25)` with `applyAlignEndTiming(..., alignSettings.extendToNext ?? true, 0.4)` so `Media>txt&srt` matches `txt>srt` in both single-file and batch modes _(antigravity, 2026-12-30)_
- [x] **T-182** — Improve `"ใช้คลังคำศัพท์แก้ซับ"` Button & Easy Glossary Access (`SoundSubTab.tsx`, `SoundSubToolbar.tsx`, `AlignPanel.tsx`, `AlignModals.tsx`, `useAlignRunner.ts`, `batchAlignRunner.ts`, `en.ts`/`th.ts`): shows active `wrong => right` rule count on the button; opens existing `AlignVocabModal` via `open-align-vocab` event when 0 rules or 0 blocks (and adds toast action button on 0 matches); added separate `[คำผิด] → [คำถูก]` quick-add inputs + example inside `AlignVocabModal`; merged `settings.transcription.vocabulary` into `txt>srt` (`runForcedAlignment`) callers so both `txt>srt` and `Media>txt&srt` share the same glossary _(antigravity, 2026-12-30)_
- [x] **T-181** — Redesign Autopilot Folder Card (`AutopilotPanel.tsx`, `autopilot.css`, `scan.ts`, `en.ts`/`th.ts`): split `ap-folders-card` into 2 clean stacked sub-blocks — (1) **โฟลเดอร์ต้นทาง (เสียง + .srt)** with clickable bold leaf folder name (`getLeafFolderName`) + full-path tooltip, open-in-Explorer icon button (`openPath`), `สแกนใหม่`, `สแกนโฟลเดอร์ย่อย` checkbox, and short top-right badge (`โหลดคิวเดิมแล้ว` / `คิวใหม่`); (2) **โฟลเดอร์เซฟวิดีโอ (.mp4)** with clickable bold leaf folder name + full-path tooltip, open-in-Explorer icon button, `ใช้ตามแท็บวิดีโอ` reset button, and short top-right badge (`ตามแท็บวิดีโอ` / `เฉพาะเครื่องนี้`); added `opener:allow-open-path` in `src-tauri/capabilities/default.json` and unit test in `scan.test.ts` _(antigravity, 2026-12-30)_
