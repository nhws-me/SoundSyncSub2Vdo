<div align="center">

<img src="public/icon.svg" width="96" alt="SoundSyncSub2Vdo" />

<h1>SoundSyncSub2Vdo</h1>

<p>
<b>โปรแกรม ถอดเสียง เป็นซับไตเติ้ล และทำวิดีโอในตัว</b> (v1.0.0)
</p>

</div>

แอปพลิเคชันเดสก์ท็อปสร้างด้วย **Tauri v2 + React 19 + TypeScript + Rust + Python**

## ฟังก์ชันหลัก
1. **1. ทำ Subtitles:**
   - `txt>srt`: ซิงค์ไฟล์ `.txt` เข้ากับเสียงด้วย **CTC Forced Aligner (`MahmoudAshraf/mms-300m-1130-forced-aligner`)**
   - `Media>txt&srt`: ถอดเสียงด้วย **Gemini Transcribe 1 API** + คัดผู้พูดหลัก + ซิงค์เวลาจริงด้วย CTC Aligner และแบ่งบรรทัดตามจังหวะหยุดหายใจจริง
   - **ทำทั้งโฟลเดอร์:** รองรับทั้ง `txt>srt` และ `Media>txt&srt` พร้อมหน่วงเวลาระหว่างไฟล์
2. **2. ทำเสียง:** ค้นหา ติ๊กเลือกท่อน พรีวิวฟัง และตัดต่อส่งออก `.mp3` / `.m4a` / `.wav`
3. **3. ทำวิดีโอ:** สร้างวิดีโอคำบรรยายสัดส่วน `16:9`, `1:1`, `9:16` ทั้งแบบเดี่ยว เฉพาะท่อนที่ติ๊ก และทั้งโฟลเดอร์

## การตั้งค่าโมเดล (สำหรับ `.exe`)
เปิดหน้าต่าง **ตั้งค่า (`⚙`) → แท็บ `ตั้งค่าขั้นสูง`** เพื่อ:
- เลือกสเปคการ์ดจอ (CUDA / CPU)
- เช็กความพร้อมของ Python และกดดาวน์โหลดโมเดล `mms-300m-1130-forced-aligner` (~1.17 GB)
- กรอก **Gemini API Key** และ **คลังคำศัพท์เฉพาะทาง**

## คำสั่งพัฒนา & Build
```powershell
bun install
bun run tauri dev     # รันทดสอบ
bun run test          # รัน Vitest
bun run build         # Build frontend
bun run tauri build   # สร้างไฟล์ .exe / .msi
```
