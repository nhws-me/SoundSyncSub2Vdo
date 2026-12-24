# RULES

Project-level rules for all agents. Keep this file focused on cross-cutting rules (~15 max); put single-file quirks as comments in the relevant file.

Format:

```markdown
## Rule: [Short name]
**Added by**: agent-name
**Date**: YYYY-MM-DD
**Context**: What situation led to this rule
**Rule**: The actual guideline
```

---

## Rule: Use bun, not npm/yarn
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Project standardized on bun as package manager and script runner.
**Rule**: Run `bun install`, `bun run build`, `bun run test`, `bun run tauri dev` inside `SoundSyncSub2Vdo/`. Never introduce npm/yarn lockfiles.

## Rule: Pure logic in src/lib, tested
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Keeping SRT/block/merge logic testable without Tauri runtime.
**Rule**: Any parsing, time math, or block manipulation goes in `src/lib/**` as pure functions with vitest coverage. Components and Tauri invoke calls stay thin wrappers.

## Rule: Verify before Done
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Rust and TS sides can drift independently.
**Rule**: Before marking a task Done: `bun run test` and `bun run build` pass in `SoundSyncSub2Vdo/`, and `cargo check` + `cargo test --lib` pass in `SoundSyncSub2Vdo/src-tauri/`.

## Rule: Big HTTP payloads go through Rust, not the webview
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Calling Gemini from the webview with multi-MB base64 audio failed with `Load failed` in WKWebView.
**Rule**: Any request carrying media-sized payloads goes in a Rust command using `reqwest` (see `src-tauri/src/gemini.rs`). The frontend passes a file path, never the file's bytes. Keep response parsing/sanitizing in TypeScript so it stays unit-testable.

## Rule: Live API test lives in `src-tauri/tests/gemini_live.rs`
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Webview-vs-Rust bugs are invisible to unit tests.
**Rule**: After touching the Gemini path, run `GEMINI_API_KEY=… SRT_TEST_AUDIO=/path/to.wav cargo test --test gemini_live -- --ignored --nocapture`. Never commit a key.

## Rule: All time changes go through `setBlockTimes`
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Overlapping cues produce broken subtitle files and must ripple across neighbours.
**Rule**: Never assign `start`/`end` on a block directly. Call `setBlockTimes` (or the store's `setTimes`), which keeps cues ordered, gap-free where appropriate, and non-overlapping.

## Rule: Every block edit goes through the store's `edit()` helper
**Added by**: claude-code
**Date**: 2026-07-25
**Context**: Writing `set({blocks})` directly bypasses undo/redo history.
**Rule**: Block-list changes call `edit(state, next, label, coalesce?)` in `src/state/store.ts` — never `set({blocks})`. Pass a `history.*` dictionary key and a coalesce key for continuous streams (keystrokes, nudges, drags).

## Rule: Tauri v2 APIs only
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Online examples often target Tauri v1.
**Rule**: Use Tauri v2 patterns (`@tauri-apps/plugin-*`, `src-tauri/capabilities/default.json`, `invoke` from `@tauri-apps/api/core`, `convertFileSrc`). Register new commands in `lib.rs` and add needed permissions to `capabilities/default.json`.

## Rule: Append SQLite migrations, never edit them
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: `db.rs` applies `MIGRATIONS` past `PRAGMA user_version`; editing a shipped entry diverges existing user DBs.
**Rule**: Schema changes go in a **new** `MIGRATIONS` entry. Keep in-memory tests in `db.rs` passing (`cargo test --lib`).

## Rule: Bump the version with the script
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Version lives in `package.json`, `Cargo.toml`, and `tauri.conf.json`.
**Rule**: Run `bun run version <patch|minor|major|x.y.z>` to update all three and date `CHANGELOG.md`. Run bare `bun run version` to verify agreement.

## Rule: One dictionary is the type, the others are checked against it
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Secondary locales must never silently fall behind `en.ts`.
**Rule**: `src/lib/i18n/en.ts` exports `TKey` and `Dict`; every other locale is typed `: Dict` so missing keys fail the build. Add new user-facing text in `en.ts` first — never inline UI strings in components.

## Rule: Deep-merge and migrate stored settings snapshots
**Added by**: claude-code
**Date**: 2026-07-22
**Context**: Settings JSON in `localStorage`/SQLite can come from older builds and contains nested objects.
**Rule**: Load settings through `mergeSettings` (which deep-merges nested groups and runs `src/lib/settings/legacy.ts`). Add any renamed/reshaped field to `legacy.ts` with a test in `legacy.test.ts`, and add any new nested group to `mergeSettings`.

## Rule: Batch folder selection confirms before running
**Added by**: copilot
**Date**: 2026-12-12
**Context**: Users need to review existing `.srt` items before starting long batch jobs.
**Rule**: Folder batch buttons open a queue-selection dialog (with skip-existing checked by default). Confirming stores the queue; a separate explicit Align/Render button starts execution.

## Rule: Provide the user inspection checklist after coding finishes
**Added by**: antigravity
**Date**: 2026-12-18
**Context**: Sending the QC checklist during `"ขอคำสั่งทำงาน"` forces scrolling back after execution.
**Rule**: Deliver the plain-language user QC checklist in the final response **after** coding and DoD pass, not during `"ขอคำสั่งทำงาน"`.

## Rule: Pre-check updater pubkey and separate missing `latest.json` from network errors
**Added by**: antigravity
**Date**: 2026-12-21
**Context**: `@tauri-apps/plugin-updater`'s `check()` fetches `latest.json` before validating `pubkey` and reports a fetch error on 404.
**Rule**: Expose `updaterConfigured` from Rust (`app_info`) to short-circuit when `pubkey` is blank, and classify 404 / `"valid release JSON"` errors as `no-release` rather than `network`.
