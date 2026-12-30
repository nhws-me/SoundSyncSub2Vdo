# CONTEXT

## Project

- **Name:** SoundSyncSub2Vdo (`ws:nhws studio` / `SoundSyncSub2Vdo/` app folder)
- **Version:** `2.4.1` (`package.json` is the single source of truth; `bun run version <major|minor|patch|x.y.z>` mirrors it into `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `SoundSyncSub2Vdo/CHANGELOG.md`; Vite injects `__APP_VERSION__`).
- **Purpose:** Desktop app for generating, aligning, editing, and exporting SRT/TXT subtitles (with glossary rules & Thai/EN/number auto-spacing), exporting audio clips, rendering ambient/lyric videos (unified lyrics/subtitle modes & batch Cover export), and running Autopilot render→upload workflows to YouTube.

## Tech Stack

- **Runtime / PM:** bun (never npm/yarn)
- **Desktop Shell:** Tauri v2 (Rust)
- **Frontend:** React 19, TypeScript ~5.8, Vite 7, Zustand 5, `lucide-react`
- **Media Playback:** Native `<audio>` / `<video>` in `PlayerPane.tsx` with live `CaptionPreview` overlay
- **Persistence:** SQLite via `rusqlite` (`bundled`) in `src-tauri/src/db.rs` (`srt-studio.db`); `localStorage` (`soundsyncsub2vdo.*`) used as synchronous bootstrap cache
- **AI / Alignment / Media:**
  - Gemini REST `generateContent` called **from Rust** (`reqwest`), not the webview
  - Forced alignment & offline transcription via `faster-whisper` (Python/CUDA/CPU) or local Whisper HTTP
  - Translation provider config via Rust (`translate_chat` / `list_models`) supporting OpenAI-compatible, Anthropic, Gemini, and ACP
  - Audio/video processing via `ffmpeg`/`ffprobe` (first-run Windows sidecar download via Rust `reqwest` + `zip`, or system `PATH`) + `scripts/make_video.py` (CUDA/CPU)
- **Auto-updater:** `@tauri-apps/plugin-updater` + `@tauri-apps/plugin-process` (GitHub Releases `latest.json`, Ed25519 signed)
- **Styling:** Central design tokens in `src/styles/tokens.css` (`--fs-*`, `--ctrl-h-*`, themes, `data-ui-scale`) + feature-scoped CSS files in `src/styles/*.css` imported in cascade order from `src/App.css`
- **i18n:** Flat dictionaries in `src/lib/i18n/` (`en.ts`, `th.ts`)
- **Tests:** `vitest` (pure TS in `src/lib/**`), `cargo test --lib` (Rust/SQLite), `scripts/test_make_video.py` (Python)

## Directory Map (inside `SoundSyncSub2Vdo/`)

```text
src/
  styles/            tokens.css + 19 feature-scoped CSS modules imported in cascade order by App.css:
                     themes, base, player, caption-studio, process-modals, overlays-toasts,
                     batch-align, clips-video, video-ambient, video-design-tabs, tabs-layout,
                     sound-sub-legacy, tactile-qc, sound-sub, dock-panels, updater-setup,
                     autopilot, autopilot-table, autopilot-float
  lib/
    align/        forced alignment (`align.ts`), cue splitting/tokenization (`cues.ts`),
                  end-timing & sync quality (`timing.ts`), glossary (`glossary.ts`),
                  Thai/EN/number spacing (`spacing.ts`), progress & client helpers
    ambient/      video title/output-name, batch helpers, layouts, subtitle mode/font helpers
    audio/        chunk merge, audio clip export helpers, Tauri invoke wrappers
    autopilot/    portable OneDrive state (`types.ts`, `state.ts`), host lock & JSON parser (`lock.ts`),
                  schedule/sort/quota (`schedule.ts`), scan/reorder/format (`scan.ts`),
                  atomic-like file storage & cross-project defaults (`storage.ts`),
                  multi-job profiles (`profiles.ts`), 2-lane render→upload runner (`runner.ts`,
                  `runnerWorkers.ts`, `runnerHelpers.ts`)
    batch/        batch queue helpers
    blocks/       pure block ops (setBlockTimes, merge, split, translations, QC & >20s auto-split)
    budget/       token/cost usage helpers
    captions/     caption types, word layout & line wrapping (used by CaptionPreview)
    db/           typed SQLite project wrappers
    gemini/       Gemini transcription client & prompt
    history/      undo/redo snapshot stack
    i18n/         en.ts, th.ts, language catalogue
    media/        media kind detection (video/audio/srt)
    pipeline/     orchestration (align, generate)
    settings/     legacy settings migration (`legacy.ts`)
    srt/          parse, generate, paragraph text export, time formatting, naming
    storage/      localStorage key migration (`soundsyncsub2vdo.*`)
    system/       system info helpers
    transcribe/   ACP transcription client
    translate/    provider catalogue, batching, client
    updater/      semver & update status helpers
    vtt/          WebVTT parse/generate/time helpers
    youtube/      templates, upload queue, upload prefs, history, schedule
  state/
    store.ts      Zustand store (composes settings.ts, videoDefaults.ts, blockActions.ts, settingsActions.ts)
    openFiles.ts  shared file-open handler
    toasts.ts     toast notifications store
    useT.ts       i18n hook
    autopilotStore.ts  persistent Autopilot queue & state (composes `autopilotProfileActions.ts`, `autopilotRunActions.ts`)
    youtubeQueue.ts  YouTube upload queue & float height state
  components/     SoundSubTab, VideoTab, AlignPanel, PlayerPane, CaptionPreview,
                  Toolbar, OpProgress, ProcessPanel, FindReplaceBar, TimingDialog,
                  SettingsDialog, ProviderLogo, BatchAlignDialog, BatchVideoDialog,
                  YouTubeUploadFloat, YouTubeQueuePanel, Toasts, AboutDialog, UpdateModal,
                  FfmpegSetupModal, ErrorBoundary, TimeField, Splitter, useResizableColumns
    align/        AlignPanel subcomponents & hooks: useAlignRunner, batchAlignRunner,
                  AlignModals (transcript, saved SRT, vocab, inline status)
    autopilot/    decoupled Autopilot UI: AutopilotPanel (table-left + resizable right sidebar),
                  AutopilotFoldersCard, AutopilotProfileBar, AutopilotConfigCards,
                  AutopilotPreFlightStrip, AutopilotFloat, AutopilotQueueTable,
                  AutopilotQueueRow, useAutopilotController, useAutopilotSidebarResize
    settings/     SettingsDialog subcomponents: ProviderFields, SettingsAdvancedTab,
                  SettingsAccountsTab, SettingsGeneralTab, SettingsModelTabs
    sound/        SoundSubTab subcomponents & hooks: useClipPreview,
                  useSoundSidebarResize, SoundSubToolbar, SoundSubTable,
                  SoundSubMediaPanel, SoundSubExportPanel
    video/        VideoTab subcomponents & hooks: constants, LayoutWireframe,
                  VideoTabToolbarActions, VideoAspectPillTabs, AspectConfigCard,
                  AspectCanvasSection, AspectSubtitleSection, AspectCoverSection,
                  VideoStylePresetsBar, VideoTitleCard, VideoOutputColumn,
                  VideoPreviewModal, RenderCompleteModal, YouTubeUploadModal,
                  videoJobBuilder, useVideoTabEffects, useVideoPreviewCover,
                  useVideoRender, useYouTubeUpload
scripts/
  make_video.py        CLI entrypoint + T-079/T-080 rollback switches (`RANDOMIZE_*`)
  video_render/        ambient/lyric/subtitle video renderer modules:
                       runtime, text, themes, transitions, backdrop, cover_intro,
                       lyrics_layout, lyrics_block, lyrics_compositor, cinema, pipeline
  test_make_video.py   Python unit tests for make_video.py
src-tauri/src/
  lib.rs          Tauri setup, updater/process plugins & command registration
  acp.rs          Agent Client Protocol subprocess bridge
  align/          alignment & transcription modules: mod (types/cancel/wav/resolve_python),
                  env (CTC/Whisper env, model download & all-in-one setup),
                  uv_setup (managed uv download, Python 3.12 venv, CUDA/CPU PyTorch & libs),
                  progress (5-step install progress & plain-language status),
                  whisper (local/HTTP), ctc (MMS-300M local),
                  silence (volumedetect/silencedetect/chunks),
                  gemini_prep (audio prep, conditional CTC wav & per-file chunk cache),
                  gemini_transcribe (+ gemini_transcribe_script.py single & persistent batch worker)
  ambient/        ambient video Python check & render/preview/cover-export commands:
                  mod (commands, process lifecycle, cancellation), args (AmbientJobSpec & CLI args),
                  preview (preview_ambient_frame & export_ambient_cover)
  audio.rs        ffmpeg sidecar downloader/check, audio chunk extraction
  batch.rs        batch folder discovery
  clips.rs        export_audio_clips
  db.rs           SQLite migrations (append-only) & project/settings queries
  export.rs       video/subtitle export helpers
  files.rs        file read/write/existence commands
  gemini.rs       transcribe_chunk via reqwest
  info.rs         app/updater info command
  translate.rs    translate_chat & list_models
  youtube.rs      YouTube OAuth & upload
```

## Key Rules

- **All block time changes route through `setBlockTimes`** (`src/lib/blocks/ops.ts`) and **block edits through `edit()`** (`src/state/store.ts`).
- **Pure logic goes in `src/lib/**`** with `vitest` coverage; components and Tauri `invoke` wrappers stay thin.
- **Media-sized HTTP payloads go through Rust (`reqwest`)**, never the webview.
- **SQLite migrations in `src-tauri/src/db.rs` are append-only** — never edit a shipped migration.
- **Never commit API keys**, `testing-file/`, `dist/`, `node_modules/`, or `src-tauri/target/`.
