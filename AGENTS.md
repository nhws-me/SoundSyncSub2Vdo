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

- **Backlog first, execute on command.** เมื่อผู้ใช้สั่งงานใหม่หรือขอฟีเจอร์ ให้จดลงใน `workflow/TASKS.md` (จัดกลุ่มตาม Level/Phase) ก่อนโดยยังไม่ลงมือโค้ด รอคำสั่งอนุมัติเพื่อประหยัด Token
- **คำขึ้นต้นว่า "งาน", "aaa", หรือ "ฟฟฟ" = จดเข้า Backlog เท่านั้น** ถ้าข้อความของผู้ใช้มีคำว่า `"งาน"`, `"aaa"`, หรือ `"ฟฟฟ"` อยู่คำแรกๆ ให้จดบันทึกลงใน `workflow/TASKS.md` ไว้ก่อน เพื่อรอทำพร้อมๆ กันทีเดียว **ห้ามลงมือทำทันที** จนกว่าผู้ใช้จะสั่งให้เริ่มทำ
- **"ขอคำสั่งทำงาน" (Request execution prompt):** จัดกลุ่มงานที่แก้ไฟล์ชุดเดียวกันเป็น **Phases** พร้อมคำสั่งพร้อมก๊อปวาง (**ใส่คำสั่งให้จบแต่ละ Phase ด้วยคู่มือ QC ตรวจงานเสมอ**), **ระบุชื่อไฟล์เป้าหมายของแต่ละ Phase**, ขั้นตอนตรวจสอบแบบเข้าใจง่าย, คำแนะนำว่าควรเปิดแชทใหม่ไหม, **ฟันธง Model + ระดับ Reasoning เพียง 1 ตัวเลือกต่อ Phase (ห้ามให้เลือกหลายตัว เช่น `Gemini Neon (Medium)` หรือ `Gemini Helium (Medium)` อย่างใดอย่างหนึ่งเท่านั้น)** **และประเมิน CleanProject / ProCheck รวมเข้าเป็น Phase สุดท้ายเฉพาะเมื่อจำเป็นต้องทำจริง:** (1) ถ้างาน `Done` เกิน ~15 งาน, `CONTEXT.md` ไม่ตรงปัจจุบัน, หรือมีไฟล์ใหญ่เกิน 500 บรรทัด/Dead code ให้รวม `CleanProject` เป็น Phase สุดท้ายพร้อมระบุเหตุผล และ (2) ถ้างานหลักเสร็จครบแล้วและยังไม่เคยตรวจความโปร ให้รวม `ProCheck` เป็น Phase สุดท้ายพร้อมระบุเหตุผล (ถ้ายังไม่ถึงเวลาทั้งคู่ ให้เขียนสรุปแค่ 1 บรรทัดว่า `รอบนี้ยังไม่ถึงเวลา Clean / ProCheck เพราะ...` เพื่อประหยัด Token และหลังแตกไฟล์ใหญ่ให้ลงแผนที่ไฟล์ย่อยสั้นๆ ใน `workflow/CONTEXT.md` เสมอ)
- **คำสั่งลัด Playbook & ซิงก์กฎ:** `"CleanProject"` = `"ช่วยทำความสะอาดโปรเจ็กต์ตาม playbook"` (ย้ายงาน Done เก่าไป `ARCHIVE.md`, อัปเดต `CONTEXT.md`, สแกนไฟล์ >500 บรรทัด/Dead code และสรุปก่อนแก้) | `"ProCheck"` = `"เช็คความเป็นมืออาชีพ"` (ตรวจความพร้อมก่อนปล่อยใช้งานจริงตามเช็คลิสต์ใน `project-playbook` และสรุปแบบเข้าใจง่ายก่อนจดเข้า Backlog) | `"PushMD"` = อัปเดต `GEMINI.md` + `SKILL.md` ขึ้น `AI Setup` บน Google Drive | `"PullMD"` = ดึง `GEMINI.md` + `SKILL.md` จาก `AI Setup` บน Google Drive มาอัปเดตเครื่องนี้
- **Checklist หลังโค้ดเสร็จ (QC ตรวจงาน):** หลังโค้ดและผ่าน DoD แล้ว (ไม่ส่งตอน `"ขอคำสั่งทำงาน"`) ให้เขียนคู่มือตรวจ QC สำหรับผู้ใช้แบบ **เข้าใจง่าย ห้ามใช้ศัพท์เทคนิคลอยๆ** (ถ้าต้องใช้ศัพท์เทคนิคให้วงเล็บอธิบายสั้นๆ 1 ประโยค) โดยแต่ละข้อต้องบอกชัดๆ 2 อย่างคือ **① ต้องทำอะไร (เปิดหน้าไหน / กดปุ่มไหน)** และ **② ผ่านเมื่อเห็นอะไร (ผลลัพธ์ที่ถูกต้อง)** ให้จบที่คู่มือตรวจเช็คนี้ (**ไม่ต้องเด้ง `ask_question` อัตโนมัติ**) **จนกว่าผู้ใช้จะพิมพ์ว่า `"ติ๊ก"` หรือ `"ttt"`** จึงค่อยเรียก tool call `ask_question` (multi-select) พร้อมตัวเลือกสั้นๆ ที่ตรงตามเลขข้อของ Checklist ล่าสุดเพื่อให้ผู้ใช้ติ๊กผ่านได้ทันที
- **Commit & push หลังผ่าน QC:** เมื่อผู้ใช้ยืนยันว่าผ่าน Inspection/QC Checklist **ครบทุกข้อแล้ว** ก่อนขึ้น Phase ใหม่ ให้ `git commit` พร้อมข้อความที่ชัดเจนและ `git push` โดยอัตโนมัติ (ห้าม commit/push ขณะที่ยังมีข้อไม่ผ่าน)
- **Claim before you code.** ย้ายงานจาก Pending ไป In Progress ใน `workflow/TASKS.md` พร้อมชื่อ agent และวันที่ ห้ามแย่งงานที่ agent อื่นถืออยู่
- **Close when done.** ย้ายงานไป Done และเพิ่มงานใหม่ที่ค้นพบลง Pending ด้วยรหัส `T-NNN` ถัดไป
- **Reflect.** ถ้าเจอเรื่องที่ทำให้ประหลาดใจหรือเคยทำพลาด ให้เพิ่มกฎลงใน `workflow/RULES.md` ตามรูปแบบที่กำหนด
- **สะกิดสลับโมเดล/เปิดแชทใหม่เฉพาะตอนจำเป็น:** ผู้ใช้จะเริ่มด้วย `Gemini Helium (Medium)` เป็นค่าเริ่มต้น — ถ้าเจอโจทย์หนักหรือซับซ้อนจริง (เช่น ออกแบบระบบใหญ่, แก้บั๊กซับซ้อนหลายชั้น, `/grill-me` เชิงลึก, โค้ดเชื่อมหลายระบบ) **ให้หยุดก่อนลงมือ** แล้วแจ้งสั้นๆ ว่าควรสลับเป็นโมเดล/ระดับไหน (ฟันธง 1 ตัวเลือก เช่น `Gemini Neon (Medium)`) รอผู้ใช้สลับเสร็จและตอบ `"ต่อเลย"` ค่อยเริ่มคิด/ทำจริง และให้ใส่วงเล็บเตือนเปิดแชทใหม่สั้นๆ 1 บรรทัดท้ายคำตอบเฉพาะเมื่อ (1) จบ 1 Phase แล้ว หรือ (2) แชทยาวเกิน ~15–20 รอบ / เปลี่ยนไปคุยคนละเรื่อง เพื่อประหยัด Token โดยไม่รกตา

## กฎโครงสร้าง & ประหยัด Token (อัตโนมัติ)

- **คุมขนาดไฟล์:** พยายามให้แต่ละไฟล์ไม่เกิน ~400 บรรทัด ถ้าแก้ไขแล้วไฟล์เริ่มเกิน 500 บรรทัด ให้แตกเป็นไฟล์ย่อยทันที
- **จัดโฟลเดอร์ตาม Feature:** แยกโค้ดและ CSS ตามฟีเจอร์ ห้ามกองทุกอย่างไว้ใน `App.css` หรือไฟล์เดียว
- **Design Tokens:** กำหนดสี ฟอนต์ และขนาดปุ่มผ่าน CSS variables กลาง ห้าม hardcode สีหรือขนาดฟอนต์ใน Component
- **ลบ Dead Code ทันที:** เมื่อ Refactor หรือรวมหน้าจอ ให้ลบไฟล์/ฟังก์ชันเก่าที่ไม่ได้ใช้แล้วออกในงานเดียวกัน
- **Auto-Archive `TASKS.md`:** ทุกครั้งที่ปิดงาน ถ้าส่วน `Done` ใน `workflow/TASKS.md` มีเกิน **15 งาน** ให้ย้ายงานเก่าไปต่อท้ายใน `workflow/ARCHIVE.md` เหลือไว้ใน `TASKS.md` แค่ 5 งานล่าสุดโดยอัตโนมัติ
- **รักษา `CONTEXT.md` ให้สั้น (ไม่เกิน 1 หน้า):** เป็นแค่แผนที่สรุป Tech Stack + โฟลเดอร์หลัก + กฎสำคัญ อัปเดตเฉพาะเมื่อมีการเพิ่ม/ลบ Feature ใหญ่
- **ย้ายกฎเฉพาะไฟล์ลงโค้ด:** `workflow/RULES.md` เก็บเฉพาะกฎระดับโปรเจ็กต์ (ไม่เกิน ~15 ข้อ) กฎที่เกี่ยวกับไฟล์เดียวให้เขียนเป็น comment ในไฟล์นั้นแทน
- **เช็คให้เหมาะกับสิ่งที่แก้:** ถ้างานย่อยไม่ได้แก้โค้ดฝั่ง Backend/Rust ให้รันแค่ test + build ฝั่ง Frontend ก่อน แล้วค่อยรันชุดเต็ม (Full DoD) ตอนปิด Phase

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
