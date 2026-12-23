# CONTEXT

## Project

- **Name:** SoundSyncSub2Vdo (`ws:nhws studio` / `SoundSyncSub2Vdo/` app folder)
- **Version:** `1.2.2` (`package.json` is the single source of truth; `bun run version <major|minor|patch|x.y.z>` mirrors it into `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `SoundSyncSub2Vdo/CHANGELOG.md`; Vite injects `__APP_VERSION__`).
- **Purpose:** Desktop app for generating, aligning, editing, and translating SRT subtitles from audio/video, exporting audio clips, rendering ambient/lyric videos, and uploading to YouTube.

## Tech Stack

- **Runtime / PM:** bun 1.1.x (never npm/yarn)
- **Desktop Shell:** Tauri v2 (Rust)
- **Frontend:** React 19, TypeScript ~5.8, Vite 7, Zustand 5, `lucide-react`
- **Waveform:** `wavesurfer.js` v7 (+ regions plugin), peaks decoded in Rust via `ffmpeg`
- **Persistence:** SQLite via `rusqlite` (`bundled`) in `src-tauri/src/db.rs` (`srt-studio.db`); `localStorage` used as synchronous bootstrap cache for settings
- **AI / Alignment / Media:**
  - Gemini REST `generateContent` called **from Rust** (`reqwest`), not the webview
  - Forced alignment & offline transcription via `faster-whisper` (Python/CUDA/CPU) or local Whisper HTTP
  - Translation via Rust (`translate_chat` / `list_models`) supporting OpenAI-compatible, Anthropic, and Gemini
  - Audio/video processing via `ffmpeg`/`ffprobe` (first-run Windows sidecar download via Rust `reqwest` + `zip`, or system `PATH`) + `scripts/make_video.py` (CUDA/CPU)
- **Auto-updater:** `@tauri-apps/plugin-updater` + `@tauri-apps/plugin-process` (GitHub Releases `latest.json`, Ed25519 signed)
- **Styling:** Central design tokens in `src/styles/tokens.css` (`--fs-*`, `--ctrl-h-*`, themes, `data-ui-scale`) + `src/App.css`
- **i18n:** Flat dictionaries in `src/lib/i18n/` (`en.ts`, `th.ts`)
- **Tests:** `vitest` (pure TS in `src/lib/**`), `cargo test --lib` (Rust/SQLite)

## Directory Map (inside `SoundSyncSub2Vdo/`)

```text
src/
  styles/tokens.css  single source of truth for typography, sizes, themes, UI scale
  lib/
    align/        forced alignment logic & end-timing helpers
    ambient/      video title/output-name, layouts, subtitle mode/font helpers
    audio/        chunk merge, audio clip export helpers, Tauri invoke wrappers
    blocks/       pure block ops (setBlockTimes, merge, split, translations)
    db/           typed SQLite project wrappers
    gemini/       Gemini transcription client & prompt
    history/      undo/redo snapshot stack
    i18n/         en.ts, th.ts, language catalogue
    media/        media kind detection (video/audio/srt)
    pipeline/     orchestration (align, transcribe, etc.)
    srt/          parse, generate, time formatting, QC (qc.ts), export naming
    storage/      localStorage key migration (`soundsyncsub2vdo.*`)
    translate/    provider catalogue, batching, client, runner
    updater/      semver & update status helpers
    waveform/     zoom & wheel intent
    youtube/      templates, upload queue
  state/
    store.ts      Zustand store (media, blocks, settings, UI/video/batch state)
    openFiles.ts  shared file-open handler
    useT.ts       i18n hook
  components/     SoundSubTab, VideoTab, AlignPanel, PlayerPane, Toolbar,
                  SettingsDialog, BatchAlignDialog, BatchVideoDialog,
                  YouTubeUploadFloat, AboutDialog, UpdateModal, FfmpegSetupModal,
                  BlockItem, TimeField, Splitter
scripts/
  make_video.py   ambient/lyric/subtitle video renderer (CUDA/CPU)
src-tauri/src/
  lib.rs          Tauri setup, updater/process plugins & command registration
  align.rs        faster-whisper / CUDA DLL discovery & forced alignment
  ambient.rs      ambient video Python check & render_ambient_video
  audio.rs        ffmpeg sidecar downloader/check, waveform_peaks, extract_audio_chunks
  clips.rs        export_audio_clips
  db.rs           SQLite migrations (append-only) & project/settings queries
  files.rs        file read/write/existence commands
  gemini.rs       transcribe_chunk via reqwest
  translate.rs    translate_chat & list_models
  youtube.rs      YouTube OAuth & upload
```

## Key Rules

- **All block time changes route through `setBlockTimes`** (`src/lib/blocks/ops.ts`) so cues stay ordered and non-overlapping (`MIN_BLOCK_DURATION = 0.05s`).
- **Pure logic goes in `src/lib/**`** with `vitest` coverage; components and Tauri `invoke` wrappers stay thin.
- **Media-sized HTTP payloads go through Rust (`reqwest`)**, never the webview.
- **SQLite migrations in `src-tauri/src/db.rs` are append-only** — never edit a shipped migration.
- **Never commit API keys**, `testing-file/`, `dist/`, `node_modules/`, or `src-tauri/target/`.
