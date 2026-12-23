# AGENTS.md

Instructions for AI coding agents working in this repository.

## Read first, in this order

1. [`workflow/README.md`](workflow/README.md) — the agent protocol (how to claim and close work).
2. [`workflow/CONTEXT.md`](workflow/CONTEXT.md) — tech stack, architecture, directory map, data flow, design decisions.
3. [`workflow/TASKS.md`](workflow/TASKS.md) — task board. Done / In Progress / Pending.
4. [`workflow/RULES.md`](workflow/RULES.md) — hard-won rules from previous sessions. Read all of them before writing code.
5. [`SoundSyncSub2Vdo/README.md`](SoundSyncSub2Vdo/README.md) — user-facing description of the app and its commands.

## Repository layout

```
SoundSyncSub2Vdo/      the app (Tauri v2 + React 19 + TypeScript, bun)
workflow/        agent coordination layer — context, tasks, rules
testing-file/    local media used for manual testing (git-ignored)
```

All code lives in `SoundSyncSub2Vdo/`. Run every command from there unless stated otherwise.

## กฎการทำงาน (Working agreement)

- **Backlog first, execute on command.** When the user assigns new tasks or feature requests, record them into the backlog (grouped by Level/Phase) first without starting implementation. Wait for explicit approval before coding to save tokens.
- **คำขึ้นต้นว่า "งาน", "aaa", หรือ "ฟฟฟ" = จดเข้า Backlog เท่านั้น** ถ้าข้อความของผู้ใช้มีคำว่า `"งาน"`, `"aaa"`, หรือ `"ฟฟฟ"` อยู่คำแรกๆ ให้หมายถึงให้จดบันทึกลงใน `workflow/TASKS.md` ไว้ก่อน เพื่อรอทำพร้อมๆ กันทีเดียว **ห้ามลงมือทำทันที** จนกว่าผู้ใช้จะสั่งให้เริ่มทำ
- **"ขอคำสั่งทำงาน" (Request execution prompt).** When the user asks `"ขอคำสั่งทำงาน"`, provide: (1) a ready-to-paste prompt/command to execute the task (if there are many tasks, split them into **Phases** with clear scope, **exact target file paths** when known, and include **verification/review** steps), (2) advice on whether to open a new tab/conversation per phase to save tokens, (3) a recommendation on which Model and reasoning level to use for each phase, and (4) an assessment of whether it is time for project housekeeping (e.g., `Done` > ~15 tasks, `CONTEXT.md` out of date, or files > 500 lines / dead code after refactor) — if so, remind the user to run `"ช่วยทำความสะอาดโปรเจ็กต์ตาม playbook"`. After splitting large files, always update the short subfolder/file map in `workflow/CONTEXT.md`.
- **Checklist after coding.** Always provide the **user inspection checklist** right after finishing coding and passing Definition of Done checks (not during `"ขอคำสั่งทำงาน"`), so the user can easily verify the result. **Every time you finish a task, you MUST end the turn by actually calling the `ask_question` tool (multi-select) with those checklist items — never send the checklist as plain text alone**, so the user can tick which items **failed** (or **passed**) without typing manually.
- **Commit & push after QC passes.** Once the user confirms **all** inspection/QC checklist items passed (before moving on to the next phase), commit all changes for that phase with a clear message and `git push` automatically. Never commit or push while any QC item is still failing.
- **Claim before you code.** Move a task from Pending to In Progress in `workflow/TASKS.md` with your agent name and today's date. Never take a task another agent owns.
- **Close when done.** Move it to Done. Add anything you discovered to Pending with the next `T-NNN` id.
- **Auto-Archive `TASKS.md`.** Whenever closing a task, if `Done` in `workflow/TASKS.md` exceeds 15 tasks, move older completed tasks to `workflow/ARCHIVE.md` and keep only the latest 5 in `TASKS.md`.
- **Reflect.** If something surprised you or you did it wrong first, append a rule to `workflow/RULES.md` in its stated format.

## Commands

```bash
cd SoundSyncSub2Vdo
bun install
bun run tauri dev      # run the app
bun run test           # vitest, pure logic only
bun run build          # tsc + vite production build
bun run version        # verify package.json / Cargo.toml / tauri.conf.json agree
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml --lib   # SQLite migrations/queries
```

## Definition of done

A task is not Done until all three pass:

- `bun run test`
- `bun run build`
- `cargo check` **and** `cargo test --lib` in `SoundSyncSub2Vdo/src-tauri/`

## Non-negotiables

- **bun only.** Never introduce an npm or yarn lockfile.
- **Never commit an API key.** The Gemini key is entered in the app's Settings and stored in `localStorage` on the user's machine. Pass keys to tests via the environment.
- **Pure logic goes in `src/lib/**` with vitest coverage.** Components and Tauri `invoke` wrappers stay thin.
- **All block time changes route through `setBlockTimes`.** Never assign `start`/`end` directly — it is what keeps cues ordered and non-overlapping.
- **Media-sized HTTP payloads go through Rust (`reqwest`), never the webview.** The frontend passes a file path, never the file's bytes.
- **Tauri v2 APIs only.**
- **One version, bumped by the script.** `package.json` is the source of truth; run `bun run version <patch|minor|major|x.y.z>` and add the entry to `SoundSyncSub2Vdo/CHANGELOG.md`. Never hand-edit the version in `Cargo.toml` or `tauri.conf.json`.
- **SQLite migrations are append-only.** Add a new entry to `MIGRATIONS` in `src-tauri/src/db.rs`; never edit one that has shipped, or existing databases will skip it.
- Do not commit `testing-file/`, `dist/`, `node_modules/`, or `src-tauri/target/`.
