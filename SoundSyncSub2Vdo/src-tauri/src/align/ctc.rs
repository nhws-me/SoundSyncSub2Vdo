use super::{extract_wav_16k, resolve_python, WhisperOutput, ALIGN_CANCELLED};
use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[tauri::command]
pub async fn align_ctc_local(
    app: AppHandle,
    media_path: String,
    python_path: String,
    transcript_lines: Vec<String>,
    device: String,
    language: String,
) -> Result<WhisperOutput, String> {
    ALIGN_CANCELLED.store(false, Ordering::SeqCst);
    let py = resolve_python(&python_path);

    tokio::task::spawn_blocking(move || {
        let _ = app.emit("align-progress", "กำลังเตรียมไฟล์เสียง 16 kHz…");
        let (_guard, wav_path, probed_dur) = extract_wav_16k(&media_path)?;
        if ALIGN_CANCELLED.load(Ordering::SeqCst) {
            return Err("Stopped by user".to_string());
        }
        let wav_str = wav_path
            .to_str()
            .ok_or_else(|| "invalid temp wav path".to_string())?
            .to_string();

        let lines_path = wav_path.with_file_name("lines.json");
        let lines_json = serde_json::to_string(&transcript_lines)
            .map_err(|e| format!("failed to serialize lines: {e}"))?;
        std::fs::write(&lines_path, lines_json)
            .map_err(|e| format!("failed to write lines.json: {e}"))?;
        let lines_str = lines_path
            .to_str()
            .ok_or_else(|| "invalid lines path".to_string())?
            .to_string();

        let _ = app.emit(
            "align-progress",
            "กำลังโหลดโมเดล CTC Forced Aligner (MMS-300M)…",
        );

        let script = r#"
import json, os, re, sys, wave, numpy as np, torch, torchaudio.functional as F, uroman
from transformers import AutoModelForCTC, AutoTokenizer

wav_path, lines_path, device, lang = sys.argv[1:5]
if device == "auto":
    device = "cuda" if torch.cuda.is_available() else "cpu"
if device == "cuda":
    try:
        _x = torch.zeros(1, 1, 16, device="cuda")
        _w = torch.zeros(1, 1, 3, device="cuda")
        _ = torch.nn.functional.conv1d(_x, _w)
        del _x, _w
    except Exception as cuda_err:
        sys.stderr.write(f"CUDA ไม่รองรับ ({cuda_err}) — สลับไปใช้ CPU อัตโนมัติ…\n")
        sys.stderr.flush()
        device = "cpu"

with open(lines_path, "r", encoding="utf-8") as f:
    lines = json.load(f)

with wave.open(wav_path, "rb") as wf:
    frames = wf.readframes(wf.getnframes())
    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
duration = float(len(audio)) / 16000.0

sys.stderr.write(f"Detected language: {lang.strip() or 'th'} (duration {duration:.1f}s)\n")
sys.stderr.flush()

local_dir = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
model_src = local_dir if os.path.isdir(local_dir) else "MahmoudAshraf/mms-300m-1130-forced-aligner"
dtype = torch.float16 if device == "cuda" else torch.float32
tok = AutoTokenizer.from_pretrained(model_src, local_files_only=os.path.isdir(local_dir))
model = AutoModelForCTC.from_pretrained(model_src, local_files_only=os.path.isdir(local_dir), dtype=dtype).to(device).eval()

chunk_samples = 30 * 16000
probs_list = []
frame_times = []
with torch.inference_mode():
    for s in range(0, len(audio), chunk_samples):
        chunk = audio[s:s + chunk_samples]
        if len(chunk) < 400:
            continue
        inp = torch.from_numpy(chunk).unsqueeze(0).to(device, dtype=dtype)
        logits = model(inp).logits
        lp_chunk = torch.log_softmax(logits.float(), dim=-1).cpu()
        probs_list.append(lp_chunk)
        ch_start = float(s) / 16000.0
        ch_dur = float(len(chunk)) / 16000.0
        n_f = lp_chunk.shape[1]
        frame_times.extend([ch_start + (fi + 0.5) * (ch_dur / n_f) for fi in range(n_f)])
        cur_sec = min(duration, (s + len(chunk)) / 16000.0)
        sys.stderr.write(f"Aligned up to {cur_sec:.1f}s (0 words)\n")
        sys.stderr.flush()

log_probs = torch.cat(probs_list, dim=1)

ur = uroman.Uroman()
vocab = tok.get_vocab()
lcode = "tha" if (lang.strip().lower() in ("", "th", "tha")) else lang.strip().lower()

digit_map = {
    "0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
    "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า",
    "๐": "ศูนย์", "๑": "หนึ่ง", "๒": "สอง", "๓": "สาม", "๔": "สี่",
    "๕": "ห้า", "๖": "หก", "๗": "เจ็ด", "๘": "แปด", "๙": "เก้า",
}

def prep_text(t):
    if lcode == "tha":
        t = re.sub(r"[0-9๐-๙]", lambda m: digit_map.get(m.group(0), m.group(0)), t)
    rom = ur.romanize_string(t, lcode=lcode)
    return [vocab[c] for c in rom if c in vocab and c != " "]

targets = []
spans = []
for line in lines:
    ids = prep_text(line)
    s = len(targets)
    targets.extend(ids)
    spans.append((s, len(targets), line))

segments = []
if len(targets) > 0:
    t_tensor = torch.tensor([targets], dtype=torch.int32)
    aligned_tokens, scores = F.forced_align(log_probs, t_tensor, blank=0)
    token_spans = F.merge_tokens(aligned_tokens[0], scores[0])

    prev_end = 0.0
    max_fi = len(frame_times) - 1
    for s, e, line in spans:
        if e > s and max_fi >= 0:
            f_st = min(max_fi, max(0, int(token_spans[s].start)))
            f_en = min(max_fi, max(0, int(token_spans[e - 1].end) - 1))
            st = max(prev_end, frame_times[f_st])
            en = max(st + 0.15, frame_times[f_en] + 0.02)
        else:
            st = prev_end
            en = st + 0.5
        segments.append({"text": line, "start": round(st, 3), "end": round(en, 3)})
        prev_end = en + 0.02

print(json.dumps({
    "language": lang.strip() or "th",
    "durationSec": duration,
    "segments": segments,
    "words": [],
}, ensure_ascii=True), flush=True)
os._exit(0)
"#;

        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let mut child = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args([
                "-c",
                script,
                &wav_str,
                &lines_str,
                device.trim(),
                language.trim(),
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "CTC aligner stdout was not captured".to_string())?;
        let stdout_handle = thread::spawn(move || {
            let mut output = Vec::new();
            let _ = BufReader::new(stdout).read_to_end(&mut output);
            output
        });
        let stderr_handle = child.stderr.take().map(|err| {
            let app_clone = app.clone();
            thread::spawn(move || {
                let mut err_lines = Vec::new();
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    let trimmed = line.trim().to_string();
                    if !trimmed.is_empty() {
                        let _ = app_clone.emit("align-progress", trimmed.clone());
                        err_lines.push(trimmed);
                    }
                }
                err_lines
            })
        });

        let status = loop {
            if ALIGN_CANCELLED.load(Ordering::SeqCst) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Stopped by user".to_string());
            }
            match child.try_wait() {
                Ok(Some(st)) => break st,
                Ok(None) => thread::sleep(Duration::from_millis(120)),
                Err(e) => return Err(format!("wait for CTC aligner failed: {e}")),
            }
        };

        let out_bytes = stdout_handle.join().unwrap_or_default();
        let err_lines = stderr_handle
            .map(|h| h.join().unwrap_or_default())
            .unwrap_or_default();

        if !status.success() {
            return Err(format!("CTC aligner failed: {}", err_lines.join(" | ")));
        }

        let stdout_str = String::from_utf8_lossy(&out_bytes);
        let line = stdout_str
            .lines()
            .rev()
            .find(|l| l.trim_start().starts_with('{'))
            .ok_or_else(|| "CTC aligner returned no JSON output".to_string())?;
        let mut parsed: WhisperOutput = serde_json::from_str(line)
            .map_err(|e| format!("failed to parse CTC aligner JSON: {e}"))?;
        if parsed.duration_sec <= 0.0 {
            parsed.duration_sec = probed_dur;
        }
        Ok(parsed)
    })
    .await
    .map_err(|e| format!("ctc align task failed: {e}"))?
}
