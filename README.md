<div align="center">

<img src="SoundSyncSub2Vdo/public/icon.svg" width="104" alt="SoundSyncSub2Vdo" />

<h1>SoundSyncSub2Vdo</h1>

<p>
<b>โปรแกรม ถอดเสียง เป็นซับไตเติ้ล และทำวิดีโอในตัว</b><br/>
รองรับภาษาไทยเต็มรูปแบบ — ถอดเสียงด้วย Gemini Transcribe 1, ซิงค์เวลาซับด้วย CTC Forced Aligner (GPU), ตัดต่อท่อนเสียง, สร้างวิดีโอพร้อมคำบรรยาย และอัปโหลดขึ้น YouTube อัตโนมัติ
</p>

<p>
<img alt="version" src="https://img.shields.io/badge/version-2.0.0-2563eb" />
<img alt="platform" src="https://img.shields.io/badge/platform-Windows-0ea5e9" />
<img alt="tauri" src="https://img.shields.io/badge/tauri-v2-10b981" />
<img alt="react" src="https://img.shields.io/badge/react-19-6366f1" />
<img alt="license" src="https://img.shields.io/badge/license-MIT-green" />
</p>

</div>

---

## ความสามารถหลัก

### 1. ทำ Subtitles
- **`txt>srt` (ซิงค์บทพูดที่มีอยู่):** นำไฟล์ `.txt` มาจับคู่เวลาเข้ากับไฟล์เสียง/วิดีโออย่างแม่นยำด้วย **CTC Forced Aligner (`MahmoudAshraf/mms-300m-1130-forced-aligner`)** รองรับการเร่งความเร็วผ่านการ์ดจอ NVIDIA (CUDA)
- **`Media>txt&srt` (ถอดเสียง + ซิงค์ซับอัตโนมัติ):** ถอดเสียงภาษาไทยผ่าน **Gemini Transcribe 1 API**
  - รองรับไฟล์เสียงยาวเกิน 15 นาทีโดยแบ่งท่อนอัตโนมัติตามจังหวะเงียบ
  - คัดเสียงผู้ฟังตอบรับออก (เก็บเฉพาะผู้พูดหลัก)
  - ซิงค์เวลาคำพูดกับคลื่นเสียงจริงด้วย CTC Aligner และแบ่งบรรทัดตามจังหวะหยุดหายใจจริง
  - กำหนด **คลังคำศัพท์เฉพาะทาง** ได้สูงสุด 1,000 คำ
- **ทำทั้งโฟลเดอร์:** รองรับทั้งโหมด `txt>srt` และ `Media>txt&srt` (เลือกไฟล์เสียงอย่างเดียวได้) พร้อมช่องตั้งเวลา **หน่วงเวลาระหว่างไฟล์ (วินาที)** และระบบตรวจคุณภาพการซิงค์อัตโนมัติ

### 2. ทำเสียง & ส่งออกข้อความ
- ค้นหาคำในบทพูด ติ๊กเลือกท่อนที่ต้องการ พรีวิวฟังต่อเนื่อง และปรับเวลาหัว–ท้ายของแต่ละท่อนได้ละเอียดระดับ `0.1s`
- รวมท่อนซับได้ในคลิกเดียวผ่านปุ่มเชื่อมระหว่างแถว (รองรับ `Ctrl+Z` ย้อนกลับ)
- ส่งออกเป็นไฟล์เสียงรวม 1 ไฟล์ หรือแยกไฟล์ตามท่อน (`.mp3`, `.m4a`, `.wav`) พร้อมไฟล์ `.srt`
- **ส่งออก/คัดลอกเป็นย่อหน้า (`.txt`):** รวมข้อความต่อเนื่องและขึ้นย่อหน้าใหม่อัตโนมัติตามจังหวะหยุดพูด (`>= 1.8s` หรือข้ามท่อนที่ไม่ได้ติ๊ก)

### 3. ทำวิดีโอ & อัปโหลด YouTube
- สร้างวิดีโอคำบรรยายอัตโนมัติจากไฟล์เสียง/คำบรรยายและรูปภาพ รองรับสัดส่วน **`16:9`**, **`1:1`**, **`9:16`**
- เลือกโหมดพื้นหลังไล่สี หรือ **ภาพพื้นหลังเต็มจอ** พร้อมการ์ดไตเติลเปิดเรื่องแบบเฟดเนียน และโหมด **Full-frame Cover Intro** (ปรับตำแหน่งหัวข้อ แถบไล่เงา และซ่อนหัวข้อได้)
- สุ่มลำดับรูปภาพต่อวิดีโอโดยล็อกรูปปกและไม่ซ้ำลำดับรอบก่อนหน้า
- รองรับกฎตั้งชื่อตอนอัตโนมัติ, ทำวิดีโอเฉพาะท่อนที่ติ๊กเลือก, และการเรนเดอร์ทั้งโฟลเดอร์
- **อัปโหลดขึ้น YouTube:** รองรับคิวอัปโหลด, หน้าต่างติดตามสถานะมุมขวาล่าง (กดขยายดูคิว/ยกเลิก/กู้คืนได้แม้สลับแท็บ), และเทมเพลตคำอธิบาย

### 4. ความพร้อมใช้งาน & การดูแลระบบ (v2.0.0)
- **Auto-Updater:** ตรวจสอบและติดตั้งอัปเดตใหม่อัตโนมัติผ่าน GitHub Releases (`latest.json`, Ed25519 signed)
- **สำรองและกู้คืนการตั้งค่า (Backup & Restore):** ส่งออก/นำเข้าการตั้งค่าและคลังคำศัพท์เฉพาะทางเป็นไฟล์ JSON (ค่าเริ่มต้นไม่รวม API Keys เพื่อความปลอดภัย)
- **ฟอนต์ภาษาไทยในตัว & Anti-FOUC:** บันเดิลฟอนต์ `Noto Sans Thai` ใช้งานออฟไลน์ได้ และโหลดธีมก่อนแสดงผลเพื่อป้องกันหน้าจอกระพริบ
- **Error Boundary:** ดักจับข้อผิดพลาดร้ายแรงและแสดงหน้าจอกู้คืนพร้อมปุ่มรีโหลดและคัดลอกรายละเอียดข้อผิดพลาด
- **จัดการ `ffmpeg`/`ffprobe` อัตโนมัติ:** ดาวน์โหลดและตั้งค่าอัตโนมัติบน Windows เมื่อเปิดใช้งานครั้งแรก (หรือใช้จาก `PATH`)

---

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | รายละเอียด |
| :--- | :--- |
| [`SoundSyncSub2Vdo/`](SoundSyncSub2Vdo/) | ซอร์สโค้ดหลักของโปรแกรม (Frontend: React 19 + TypeScript, Backend: Rust / Tauri v2, Video script: Python) |
| [`workflow/`](workflow/) | บันทึกแผนงาน กฎ และเอกสารอ้างอิงระหว่างพัฒนา |
| [`.github/workflows/`](.github/workflows/) | GitHub Actions สำหรับตรวจสอบ CI และ Release อัตโนมัติ |

---

## การติดตั้งและพัฒนา (Development & Build)

### ข้อกำหนดเบื้องต้น
- [Bun](https://bun.sh) และ [Rust](https://www.rust-lang.org) (สำหรับ Tauri v2)
- `ffmpeg` และ `ffprobe` (ดาวน์โหลดอัตโนมัติบน Windows ในการเปิดครั้งแรก หรือติดตั้งใน `PATH`)
- Python 3.12 พร้อมแพ็กเกจ: `torch`, `torchaudio`, `transformers`, `uroman`, `google-genai`, `Pillow`
- สำหรับผู้ใช้ไฟล์ `.exe`: สามารถเช็กความพร้อมและกด **ดาวน์โหลดโมเดล (`mms-300m-1130-forced-aligner`, ~1.17 GB)** ได้โดยตรงจากหน้า **`⚙ ตั้งค่า → ตั้งค่าขั้นสูง`** ภายในโปรแกรม

### คำสั่งรันและสร้างไฟล์ติดตั้ง
```powershell
cd SoundSyncSub2Vdo
bun install

# รันโหมดพัฒนา
bun run tauri dev

# ตรวจสอบเวอร์ชัน, Unit Tests และ Build Frontend
bun run version
bun run test
bun run build

# ตรวจสอบและทดสอบฝั่ง Rust
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml --lib

# สร้างไฟล์ติดตั้ง Windows (.exe / .msi)
bun run tauri build
```

---

## ข้อมูลโปรเจกต์ & ติดต่อ
- **โปรเจกต์:** `SoundSyncSub2Vdo` (v2.0.0)
- **ตัวระบุแอป:** `com.soundsyncsub2vdo.app`
- **ผู้ใช้งาน / ช่องทาง:** `nhws-me` · ผู้พัฒนา `ws: nhws`
- **ติดต่อ:** `kittiwaro@gmail.com`
- **GitHub:** [github.com/nhws-me/SoundSyncSub2Vdo](https://github.com/nhws-me/SoundSyncSub2Vdo)
