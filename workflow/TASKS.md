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
- [x] **T-140** — [ProCheck] Added `.github/workflows/ci.yml` running `bun run version`, `bun run test`, `bun run build`, and `cargo test --lib` on `windows-latest` for pushes and pull requests to `main` (matching `release.yml` toolchain & cache setup) _(antigravity, 2026-12-24)_
- [x] **T-139** — [ProCheck] Updated root `README.md` and `SoundSyncSub2Vdo/README.md` from `v1.0.0` to `v2.0.0` and documented current features (YouTube upload, `.txt` paragraph export, inline 1-click merge, Full-frame Cover Intro, photo randomization, Auto-Updater, Settings Backup & Restore, offline `Noto Sans Thai` font, anti-FOUC bootstrap, Error Boundary, and Windows `ffmpeg` auto-setup) plus full dev/test commands _(antigravity, 2026-12-24)_
- [x] **T-141** — [ProCheck] Backup & Restore (Export/Import) for app settings and vocabulary glossary: added pure logic in `src/lib/settings/backup.ts` (`stripApiKeys`, `buildSettingsBackup`, `serializeSettingsBackup`, `parseSettingsBackup`, `countGlossaryTerms`) with default `includeApiKeys: false` (excluding Gemini/translation API keys, YouTube client secret, and local profiles while keeping `transcription.vocabulary`), routing imports through `mergeSettings` (plus legacy snapshot migration and preserving existing local API keys when restoring key-stripped backups); added 7 Vitest tests in `src/lib/settings/backup.test.ts`; wired "Exclude API keys" checkbox (checked by default) and glossary term count into `src/components/settings/SettingsGeneralTab.tsx` with `en.ts`/`th.ts` localization _(antigravity, 2026-12-24)_
- [x] **T-138** — [ProCheck] Prevent theme FOUC on startup & bundle offline `Noto Sans Thai` font: added synchronous pre-render bootstrap script in `index.html` applying `data-theme`, `data-ui-scale`, and `--ui-font` from `localStorage` before React mounts (resolving `system` theme and falling back to `clean-sky`); bundled `public/fonts/NotoSansThai-Variable.ttf` with `@font-face` in `src/styles/tokens.css` and removed external Google Fonts `<link>` from `index.html` _(antigravity, 2026-12-24)_
- [x] **T-137** — [ProCheck] Added React Error Boundary (`src/components/ErrorBoundary.tsx`) wrapping `<App />` in `src/main.tsx` with Thai/English fallback UI (auto-detecting language from `localStorage`/`navigator.language`), scrollable crash details, Reload App button, and Copy Error Details button with clipboard fallback _(antigravity, 2026-12-24)_
