<div align="center">

<img src="SoundSyncSub2Vdo/public/icon.svg" width="104" alt="SoundSyncSub2Vdo" />

<h1>SoundSyncSub2Vdo</h1>

<p>
<b>โปรแกรม ถอดเสียง เป็นซับไตเติ้ล และทำวิดีโอในตัว</b><br/>
รองรับภาษาไทยเต็มรูปแบบ — ถอดเสียงด้วย Gemini Transcribe 1, ซิงค์เวลาซับด้วย CTC Forced Aligner (GPU), ตัดต่อท่อนเสียง และสร้างวิดีโอพร้อมคำบรรยายอัตโนมัติ
</p>

<p>
<img alt="version" src="https://img.shields.io/badge/version-1.0.0-2563eb" />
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

### 2. ทำเสียง
- ค้นหาคำในบทพูด ติ๊กเลือกท่อนที่ต้องการ พรีวิวฟังต่อเนื่อง และปรับเวลาหัว–ท้ายของแต่ละท่อนได้ละเอียดระดับ `0.1s`
- ส่งออกเป็นไฟล์เสียงรวม 1 ไฟล์ หรือแยกไฟล์ตามท่อน (`.mp3`, `.m4a`, `.wav`) พร้อมไฟล์ `.srt`

### 3. ทำวิดีโอ
- สร้างวิดีโอคำบรรยายอัตโนมัติจากไฟล์เสียง/คำบรรยายและรูปภาพ รองรับสัดส่วน **`16:9`**, **`1:1`**, **`9:16`**
- เลือกโหมดพื้นหลังไล่สี หรือ **ภาพพื้นหลังเต็มจอ** พร้อมการ์ดไตเติลเปิดเรื่องแบบเฟดเนียน
- รองรับกฎตั้งชื่อตอนอัตโนมัติ, ทำวิดีโอเฉพาะท่อนที่ติ๊กเลือก, และการเรนเดอร์ทั้งโฟลเดอร์ 

---

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | รายละเอียด |
| :--- | :--- |
| [`SoundSyncSub2Vdo/`](SoundSyncSub2Vdo/) | ซอร์สโค้ดหลักของโปรแกรม (Frontend: React 19 + TypeScript, Backend: Rust / Tauri v2, Video script: Python) |
| [`workflow/`](workflow/) | บันทึกแผนงานและเอกสารอ้างอิงระหว่างพัฒนา | 

---

## การติดตั้งและพัฒนา (Development & Build)

### ข้อกำหนดเบื้องต้น
- [Bun](https://bun.sh) และ [Rust](https://www.rust-lang.org) (สำหรับ Tauri v2)
- `ffmpeg` และ `ffprobe` (ติดตั้งใน Windows bundle หรือใน `PATH`)
- Python 3.12 พร้อมแพ็กเกจ: `torch`, `torchaudio`, `transformers`, `uroman`, `google-genai`, `Pillow`
- สำหรับผู้ใช้ไฟล์ `.exe`: สามารถเช็กความพร้อมและกด **ดาวน์โหลดโมเดล (`mms-300m-1130-forced-aligner`, ~1.17 GB)** ได้โดยตรงจากหน้า **`⚙ ตั้งค่า → ตั้งค่าขั้นสูง`** ภายในโปรแกรม

### คำสั่งรันและสร้างไฟล์ติดตั้ง
```powershell
cd SoundSyncSub2Vdo
bun install

# รันโหมดพัฒนา
bun run tauri dev

# ทดสอบ Unit Tests & Build Frontend
bun run test
bun run build

# สร้างไฟล์ติดตั้ง Windows (.exe / .msi)
bun run tauri build
```

---

## ข้อมูลโปรเจกต์ & ติดต่อ
- **โปรเจกต์:** `SoundSyncSub2Vdo` (v1.0.0)
- **ตัวระบุแอป:** `com.soundsyncsub2vdo.app`
- **ผู้ใช้งาน / ช่องทาง:** `nhws-me` · ผู้พัฒนา `ws: nhws`
- **ติดต่อ:** `kittiwaro@gmail.com`
- **GitHub:** [github.com/nhws-me/SoundSyncSub2Vdo](https://github.com/nhws-me/SoundSyncSub2Vdo)
