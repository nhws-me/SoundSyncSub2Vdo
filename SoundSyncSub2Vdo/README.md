<div align="center">

<img src="public/icon.svg" width="96" alt="SoundSyncSub2Vdo" />

<h1>SoundSyncSub2Vdo</h1>

<p>
<b>โปรแกรม ถอดเสียง เป็นซับไตเติ้ล และทำวิดีโอในตัว</b> (v2.4.0)
</p>

</div>

แอปพลิเคชันเดสก์ท็อปสร้างด้วย **Tauri v2 + React 19 + TypeScript + Rust + Python**

## ฟังก์ชันหลัก
1. **1. ทำ Subtitles:**
   - `txt>srt`: ซิงค์ไฟล์ `.txt` เข้ากับเสียงด้วย **CTC Forced Aligner (`MahmoudAshraf/mms-300m-1130-forced-aligner`)**
   - `Media>txt&srt`: ถอดเสียงด้วย **Gemini Transcribe 1 API** + คัดผู้พูดหลัก + ซิงค์เวลาจริงด้วย CTC Aligner, แบ่งบรรทัดตามจังหวะหยุดหายใจจริง, และ **เว้นวรรคไทย–อังกฤษ/ตัวเลขอัตโนมัติ** (พร้อมคลังคำศัพท์เฉพาะทางแบบ case-insensitive)
   - **ทำทั้งโฟลเดอร์:** รองรับทั้ง `txt>srt` และ `Media>txt&srt` พร้อมหน่วงเวลาระหว่างไฟล์
2. **2. ทำเสียง & ข้อความ:** ค้นหา ติ๊กเลือกท่อน พรีวิวฟัง รวมท่อนซับในคลิกเดียว ตัดต่อส่งออก `.mp3` / `.m4a` / `.wav`, `.srt` และ **ส่งออก/คัดลอกเป็นย่อหน้า `.txt`**
3. **3. ทำวิดีโอ, Autopilot & YouTube:** สร้างวิดีโอคำบรรยายสัดส่วน `16:9`, `1:1`, `9:16` (เดี่ยว, เฉพาะท่อนที่ติ๊ก, ทั้งโฟลเดอร์) พร้อมโหมด **Full-frame Cover Intro**, **โหมดคำบรรยาย/เนื้อเพลงแบบใหม่** (`lyrics`: `wave`/`line`/`block` และ `subtitle`: `static`/`wave`), **ส่งออกภาพปกยกชุด (Batch Cover Export)**, **Autopilot เรนเดอร์+อัปโหลดอัตโนมัติ**, และคิวอัปโหลด YouTube มุมขวาล่าง
4. **ความสามารถระบบ (v2.4.0):**
   - **Auto-Updater:** ตรวจสอบและอัปเดตเวอร์ชันใหม่อัตโนมัติผ่าน GitHub Releases (`latest.json`, Ed25519 signed)
   - **Backup & Restore:** ส่งออก/นำเข้าการตั้งค่าและคลังคำศัพท์ (ค่าเริ่มต้นไม่รวม API Keys)
   - **ออฟไลน์ & เสถียรภาพ:** ฟอนต์ `Noto Sans Thai` ในตัว, โหลดธีมกันกระพริบตอนเปิดโปรแกรม, Error Boundary และดาวน์โหลด `ffmpeg`/`ffprobe` อัตโนมัติบน Windows

## การตั้งค่าโมเดล (สำหรับ `.exe`)
เปิดหน้าต่าง **ตั้งค่า (`⚙`) → แท็บ `ตั้งค่าขั้นสูง`** เพื่อ:
- เลือกสเปคการ์ดจอ (CUDA / CPU)
- เช็กความพร้อมของ Python และกดดาวน์โหลดโมเดล `mms-300m-1130-forced-aligner` (~1.17 GB)
- กรอก **Gemini API Key** และ **คลังคำศัพท์เฉพาะทาง**

## คำสั่งพัฒนา & Build
```powershell
bun install
bun run tauri dev                                      # รันทดสอบ
bun run version                                        # ตรวจสอบเวอร์ชันตรงกันทุกไฟล์
bun run test                                           # รัน Vitest
bun run build                                          # Build frontend
cargo check --manifest-path src-tauri/Cargo.toml       # ตรวจสอบโค้ด Rust
cargo test --manifest-path src-tauri/Cargo.toml --lib  # รัน Rust lib tests
bun run tauri build                                    # สร้างไฟล์ .exe / .msi
```
