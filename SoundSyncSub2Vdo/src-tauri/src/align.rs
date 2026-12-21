use crate::audio;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const HTTP_TIMEOUT: Duration = Duration::from_secs(900);
static ALIGN_CANCELLED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn cancel_alignment() {
    ALIGN_CANCELLED.store(true, Ordering::SeqCst);
}

async fn wait_for_alignment_cancel() {
    loop {
        if ALIGN_CANCELLED.load(Ordering::SeqCst) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimedWord {
    pub word: String,
    pub start: f64,
    pub end: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimedSegment {
    pub text: String,
    pub start: f64,
    pub end: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WhisperOutput {
    pub language: Option<String>,
    pub duration_sec: f64,
    pub segments: Vec<TimedSegment>,
    pub words: Vec<TimedWord>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WhisperCheckResult {
    pub ok: bool,
    pub detail: String,
    pub cuda: bool,
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn extract_wav_16k(media_path: &str) -> Result<(TempDirGuard, PathBuf, f64), String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dir = std::env::temp_dir()
        .join("soundsyncsub2vdo")
        .join(format!("align-{stamp}"));
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("cannot create temp dir {}: {e}", dir.display()))?;
    let guard = TempDirGuard(dir.clone());
    let wav_path = dir.join("audio.wav");

    let mut cmd = Command::new(audio::resolve_bin("ffmpeg"));
    crate::no_window(&mut cmd);
    let out = cmd
        .args([
            "-y",
            "-i",
            media_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
        ])
        .arg(&wav_path)
        .output()
        .map_err(|e| format!("failed to run ffmpeg: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "ffmpeg audio extraction failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let duration_sec = audio::ffprobe_duration(
        wav_path
            .to_str()
            .ok_or_else(|| "invalid temp wav path".to_string())?,
    )
    .unwrap_or(0.0);

    Ok((guard, wav_path, duration_sec))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CtcEnvStatus {
    pub python_ok: bool,
    pub python_detail: String,
    pub cuda: bool,
    pub model_ready: bool,
    pub model_path: String,
    pub model_size_mb: u64,
}

#[tauri::command]
pub async fn check_ctc_env(python_path: String) -> Result<CtcEnvStatus, String> {
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let script = r#"
import json, os
python_ok = False
python_detail = ""
cuda = False
try:
    import torch, torchaudio.functional, transformers, uroman
    cuda = bool(torch.cuda.is_available())
    python_ok = True
    python_detail = f"Python + PyTorch {torch.__version__}" + (" (CUDA)" if cuda else " (CPU)")
except Exception as e:
    python_detail = str(e)

local_dir = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
has_weights = os.path.isfile(os.path.join(local_dir, "model.safetensors")) or os.path.isfile(os.path.join(local_dir, "pytorch_model.bin"))
size_bytes = 0
if os.path.isdir(local_dir):
    for root, _, files in os.walk(local_dir):
        for fn in files:
            try:
                size_bytes += os.path.getsize(os.path.join(root, fn))
            except Exception:
                pass
print(json.dumps({
    "pythonOk": python_ok,
    "pythonDetail": python_detail,
    "cuda": cuda,
    "modelReady": bool(has_weights),
    "modelPath": local_dir,
    "modelSizeMb": int(size_bytes // (1024 * 1024)),
}))
"#;
        let out = crate::no_window(Command::new(&py).args(["-c", script])).output();
        match out {
            Ok(o) if o.status.success() => {
                let stdout = String::from_utf8_lossy(&o.stdout);
                let line = stdout.lines().last().unwrap_or("").trim();
                let v: serde_json::Value = serde_json::from_str(line)
                    .map_err(|e| format!("failed to parse check_ctc_env: {e} ({line})"))?;
                Ok(CtcEnvStatus {
                    python_ok: v.get("pythonOk").and_then(|x| x.as_bool()).unwrap_or(false),
                    python_detail: v.get("pythonDetail").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                    cuda: v.get("cuda").and_then(|x| x.as_bool()).unwrap_or(false),
                    model_ready: v.get("modelReady").and_then(|x| x.as_bool()).unwrap_or(false),
                    model_path: v.get("modelPath").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                    model_size_mb: v.get("modelSizeMb").and_then(|x| x.as_u64()).unwrap_or(0),
                })
            }
            Ok(o) => Ok(CtcEnvStatus {
                python_ok: false,
                python_detail: String::from_utf8_lossy(&o.stderr).trim().to_string(),
                cuda: false,
                model_ready: false,
                model_path: String::new(),
                model_size_mb: 0,
            }),
            Err(e) => Ok(CtcEnvStatus {
                python_ok: false,
                python_detail: format!("ไม่พบ {py}: {e}"),
                cuda: false,
                model_ready: false,
                model_path: String::new(),
                model_size_mb: 0,
            }),
        }
    })
    .await
    .map_err(|e| format!("check_ctc_env task failed: {e}"))?
}

#[tauri::command]
pub async fn download_ctc_model(app: AppHandle, python_path: String) -> Result<CtcEnvStatus, String> {
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    let py_dl = py.clone();
    tokio::task::spawn_blocking(move || {
        let _ = app.emit("ctc-download-progress", "กำลังเตรียมดาวน์โหลดโมเดล CTC Forced Aligner (~1.17 GB)…");
        let script = r#"
import os, sys
from huggingface_hub import snapshot_download
local_dir = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
os.makedirs(local_dir, exist_ok=True)
sys.stderr.write("กำลังดาวน์โหลดไฟล์โมเดลจาก Hugging Face…\n")
sys.stderr.flush()
snapshot_download(repo_id="MahmoudAshraf/mms-300m-1130-forced-aligner", local_dir=local_dir)
sys.stderr.write("ดาวน์โหลดโมเดลเสร็จสมบูรณ์\n")
sys.stderr.flush()
"#;
        let mut cmd = Command::new(&py_dl);
        crate::no_window(&mut cmd);
        let out = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args(["-c", script])
            .output()
            .map_err(|e| format!("cannot launch {py_dl}: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "ดาวน์โหลดโมเดลไม่สำเร็จ: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        let _ = app.emit("ctc-download-progress", "ดาวน์โหลดโมเดลเสร็จสมบูรณ์");
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| format!("download_ctc_model task failed: {e}"))??;

    check_ctc_env(py).await
}

#[tauri::command]
pub async fn check_faster_whisper(python_path: String) -> Result<WhisperCheckResult, String> {
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let script = r#"
import json, os, sys
if sys.platform == "win32":
    for sp in sys.path:
        for rel in ("torch/lib",):
            tp = os.path.join(sp, rel)
            if os.path.isdir(tp):
                try:
                    os.add_dll_directory(tp)
                except Exception:
                    pass
                if tp not in os.environ.get("PATH", ""):
                    os.environ["PATH"] = tp + os.pathsep + os.environ.get("PATH", "")
        nd = os.path.join(sp, "nvidia")
        if os.path.isdir(nd):
            for root, dirs, _ in os.walk(nd):
                if "bin" in dirs:
                    bp = os.path.join(root, "bin")
                    try:
                        os.add_dll_directory(bp)
                    except Exception:
                        pass
                    if bp not in os.environ.get("PATH", ""):
                        os.environ["PATH"] = bp + os.pathsep + os.environ.get("PATH", "")
try:
    import faster_whisper
    ver = getattr(faster_whisper, "__version__", "installed")
    cuda = False
    try:
        import ctranslate2
        cuda = ctranslate2.get_cuda_device_count() > 0
    except Exception:
        pass
    print(json.dumps({"ok": True, "detail": f"faster-whisper {ver}", "cuda": cuda}))
except Exception as e:
    print(json.dumps({"ok": False, "detail": str(e), "cuda": False}))
"#;
        let out = crate::no_window(Command::new(&py).args(["-c", script])).output();
        match out {
            Ok(o) if o.status.success() => {
                let stdout = String::from_utf8_lossy(&o.stdout);
                let line = stdout.lines().last().unwrap_or("").trim();
                serde_json::from_str::<serde_json::Value>(line)
                    .ok()
                    .map(|v| WhisperCheckResult {
                        ok: v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false),
                        detail: v
                            .get("detail")
                            .and_then(|x| x.as_str())
                            .unwrap_or("unknown")
                            .to_string(),
                        cuda: v.get("cuda").and_then(|x| x.as_bool()).unwrap_or(false),
                    })
                    .unwrap_or_else(|| WhisperCheckResult {
                        ok: false,
                        detail: format!("unexpected output from {py}: {line}"),
                        cuda: false,
                    })
            }
            Ok(o) => WhisperCheckResult {
                ok: false,
                detail: String::from_utf8_lossy(&o.stderr).trim().to_string(),
                cuda: false,
            },
            Err(e) => WhisperCheckResult {
                ok: false,
                detail: format!("cannot launch {py}: {e}"),
                cuda: false,
            },
        }
    })
    .await
    .map_err(|e| format!("check task failed: {e}"))
}

#[tauri::command]
pub async fn align_whisper_local(
    app: AppHandle,
    media_path: String,
    python_path: String,
    model: String,
    device: String,
    compute_type: String,
    batch_size: usize,
    language: String,
    initial_prompt: Option<String>,
) -> Result<WhisperOutput, String> {
    ALIGN_CANCELLED.store(false, Ordering::SeqCst);
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let _ = app.emit("align-progress", "Extracting 16 kHz mono audio…");
        let (_guard, wav_path, probed_dur) = extract_wav_16k(&media_path)?;
        if ALIGN_CANCELLED.load(Ordering::SeqCst) {
            return Err("Stopped by user".to_string());
        }
        let wav_str = wav_path
            .to_str()
            .ok_or_else(|| "invalid temp wav path".to_string())?
            .to_string();

        let _ = app.emit(
            "align-progress",
            format!("Loading faster-whisper ({model}, device={device})…"),
        );

        let script = r#"
import json, os, sys
if sys.platform == "win32":
    for sp in sys.path:
        tp = os.path.join(sp, "torch", "lib")
        if os.path.isdir(tp):
            try:
                os.add_dll_directory(tp)
            except Exception:
                pass
            if tp not in os.environ.get("PATH", ""):
                os.environ["PATH"] = tp + os.pathsep + os.environ.get("PATH", "")
        nd = os.path.join(sp, "nvidia")
        if os.path.isdir(nd):
            for root, dirs, _ in os.walk(nd):
                if "bin" in dirs:
                    bp = os.path.join(root, "bin")
                    try:
                        os.add_dll_directory(bp)
                    except Exception:
                        pass
                    if bp not in os.environ.get("PATH", ""):
                        os.environ["PATH"] = bp + os.pathsep + os.environ.get("PATH", "")

from faster_whisper import WhisperModel

wav_path, model_name, device, compute_type, _batch_str, lang, init_prompt = sys.argv[1:8]
if compute_type == "auto":
    compute_type = "float16" if device == "cuda" else "default"
model = WhisperModel(model_name, device=device, compute_type=compute_type)
kwargs = {
    "word_timestamps": True,
    "beam_size": 3,
    "condition_on_previous_text": False,
    "vad_filter": True,
    "vad_parameters": {"threshold": 0.35, "min_silence_duration_ms": 500},
}
if lang.strip():
    kwargs["language"] = lang.strip()
if init_prompt.strip():
    kwargs["initial_prompt"] = init_prompt.strip()

segments_iter, info = model.transcribe(wav_path, **kwargs)
sys.stderr.write(f"Detected language: {info.language} (duration {info.duration:.1f}s)\n")
sys.stderr.flush()

segments = []
words = []
for seg in segments_iter:
    text = (seg.text or "").strip()
    if text:
        segments.append({"text": text, "start": float(seg.start), "end": float(seg.end)})
    if getattr(seg, "words", None):
        for w in seg.words:
            wt = (w.word or "").strip()
            if wt:
                words.append({"word": wt, "start": float(w.start), "end": float(w.end)})
    sys.stderr.write(f"Aligned up to {seg.end:.1f}s ({len(words)} words)\n")
    sys.stderr.flush()

print(json.dumps({
    "language": getattr(info, "language", None),
    "durationSec": float(getattr(info, "duration", 0.0)),
    "segments": segments,
    "words": words,
}, ensure_ascii=True))
"#;

        let batch_str = batch_size.max(1).to_string();
        let prompt_arg = initial_prompt.unwrap_or_default();
        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let mut child = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args([
                "-c",
                script,
                &wav_str,
                model.trim(),
                device.trim(),
                compute_type.trim(),
                &batch_str,
                language.trim(),
                prompt_arg.trim(),
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "faster-whisper stdout was not captured".to_string())?;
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
                let _ = stdout_handle.join();
                let _ = stderr_handle.and_then(|handle| handle.join().ok());
                return Err("Stopped by user".to_string());
            }
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => thread::sleep(Duration::from_millis(100)),
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = stdout_handle.join();
                    let _ = stderr_handle.and_then(|handle| handle.join().ok());
                    return Err(format!("faster-whisper process failed: {e}"));
                }
            }
        };
        let stdout = stdout_handle
            .join()
            .map_err(|_| "faster-whisper output reader failed".to_string())?;
        let stderr_lines = stderr_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();

        if !status.success() {
            let err_tail = stderr_lines
                .into_iter()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");
            return Err(format!("faster-whisper exited with error:\n{err_tail}"));
        }

        let stdout = String::from_utf8_lossy(&stdout);
        let mut parsed: WhisperOutput = serde_json::from_str(stdout.trim())
            .map_err(|e| format!("invalid JSON from faster-whisper: {e}"))?;
        if parsed.duration_sec <= 0.0 {
            parsed.duration_sec = probed_dur;
        }
        Ok(parsed)
    })
    .await
    .map_err(|e| format!("align task failed: {e}"))?
}

#[tauri::command]
pub async fn align_whisper_http(
    app: AppHandle,
    media_path: String,
    endpoint_url: String,
    model: String,
    language: String,
) -> Result<WhisperOutput, String> {
    ALIGN_CANCELLED.store(false, Ordering::SeqCst);
    let _ = app.emit("align-progress", "Extracting 16 kHz mono audio…");
    let (guard, wav_path, probed_dur) =
        tokio::task::spawn_blocking(move || extract_wav_16k(&media_path))
            .await
            .map_err(|e| format!("audio extract task failed: {e}"))??;
    if ALIGN_CANCELLED.load(Ordering::SeqCst) {
        return Err("Stopped by user".to_string());
    }

    let wav_bytes = std::fs::read(&wav_path)
        .map_err(|e| format!("cannot read temp wav {}: {e}", wav_path.display()))?;
    drop(guard);

    let base = endpoint_url.trim().trim_end_matches('/');
    let url = format!("{base}/audio/transcriptions");
    let _ = app.emit("align-progress", format!("Uploading audio to {url}…"));

    let file_part = reqwest::multipart::Part::bytes(wav_bytes)
        .file_name("audio.wav")
        .mime_str("audio/wav")
        .map_err(|e| format!("cannot build multipart audio part: {e}"))?;

    let mut form = reqwest::multipart::Form::new()
        .part("file", file_part)
        .text("model", model.trim().to_string())
        .text("response_format", "verbose_json")
        .text("timestamp_granularities[]", "word")
        .text("timestamp_granularities[]", "segment");

    if !language.trim().is_empty() {
        form = form.text("language", language.trim().to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .build()
        .map_err(|e| format!("cannot create HTTP client: {e}"))?;

    let response = tokio::select! {
        biased;
        _ = wait_for_alignment_cancel() => return Err("Stopped by user".to_string()),
        response = client.post(&url).multipart(form).send() => {
            response.map_err(|e| format!("Whisper endpoint request failed: {e}"))?
        }
    };

    let status = response.status();
    let body = tokio::select! {
        biased;
        _ = wait_for_alignment_cancel() => return Err("Stopped by user".to_string()),
        body = response.text() => {
            body.map_err(|e| format!("cannot read Whisper endpoint response: {e}"))?
        }
    };

    if !status.is_success() {
        return Err(format!("Whisper endpoint returned {status}: {body}"));
    }

    let mut parsed = parse_whisper_verbose_json(&body)?;
    if parsed.duration_sec <= 0.0 {
        parsed.duration_sec = probed_dur;
    }
    Ok(parsed)
}

pub fn parse_whisper_verbose_json(body: &str) -> Result<WhisperOutput, String> {
    let v: Value =
        serde_json::from_str(body).map_err(|e| format!("invalid Whisper JSON response: {e}"))?;

    let language = v
        .get("language")
        .and_then(|x| x.as_str())
        .map(str::to_string);
    let duration_sec = v.get("duration").and_then(|x| x.as_f64()).unwrap_or(0.0);

    let segments = v
        .get("segments")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let text = item.get("text")?.as_str()?.trim().to_string();
                    if text.is_empty() {
                        return None;
                    }
                    let start = item.get("start")?.as_f64()?;
                    let end = item.get("end")?.as_f64()?;
                    Some(TimedSegment { text, start, end })
                })
                .collect()
        })
        .unwrap_or_default();

    let words = v
        .get("words")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let word = item.get("word")?.as_str()?.trim().to_string();
                    if word.is_empty() {
                        return None;
                    }
                    let start = item.get("start")?.as_f64()?;
                    let end = item.get("end")?.as_f64()?;
                    Some(TimedWord { word, start, end })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(WhisperOutput {
        language,
        duration_sec,
        segments,
        words,
    })
}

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
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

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
            .args(["-c", script, &wav_str, &lines_str, device.trim(), language.trim()])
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

fn parse_mean_volume_db(stderr: &str) -> Option<f64> {
    for line in stderr.lines() {
        if let Some(rest) = line.split("mean_volume:").nth(1) {
            if let Some(num) = rest.trim().split_whitespace().next() {
                if let Ok(val) = num.parse::<f64>() {
                    return Some(val);
                }
            }
        }
    }
    None
}

fn parse_silence_ranges(stderr: &str) -> Vec<(f64, f64)> {
    let mut raw: Vec<(f64, f64)> = Vec::new();
    let mut cur_start: Option<f64> = None;

    for line in stderr.lines() {
        if let Some(rest) = line.split("silence_start:").nth(1) {
            if let Some(num) = rest.trim().split_whitespace().next() {
                if let Ok(st) = num.parse::<f64>() {
                    cur_start = Some(st);
                }
            }
        } else if let Some(rest) = line.split("silence_end:").nth(1) {
            if let Some(num) = rest.trim().split(|c: char| c.is_whitespace() || c == '|').next() {
                if let Ok(en) = num.parse::<f64>() {
                    if let Some(st) = cur_start.take() {
                        if en > st {
                            raw.push((st, en));
                        }
                    }
                }
            }
        }
    }

    // Merge adjacent silence spans separated by <= 0.10s (micro-breaths / clicks),
    // then keep only clear breath pauses >= 0.35s so brief intra-phrase pauses don't over-split.
    let mut merged: Vec<(f64, f64)> = Vec::new();
    for (st, en) in raw {
        if let Some(last) = merged.last_mut() {
            if st - last.1 <= 0.10 {
                last.1 = last.1.max(en);
                continue;
            }
        }
        merged.push((st, en));
    }
    merged
        .into_iter()
        .filter(|(st, en)| (en - st) >= 0.35)
        .collect()
}

fn detect_audio_silences(media_path: &str) -> Vec<(f64, f64)> {
    let ffmpeg = audio::resolve_bin("ffmpeg");
    let noise_db = crate::no_window(
        Command::new(&ffmpeg).args(["-i", media_path, "-af", "volumedetect", "-f", "null", "-"]),
    )
    .output()
        .ok()
        .and_then(|out| parse_mean_volume_db(&String::from_utf8_lossy(&out.stderr)))
        .map(|mean| (mean - 5.5).clamp(-40.0, -24.0))
        .unwrap_or(-32.0);

    let filter = format!("silencedetect=noise={noise_db:.1}dB:d=0.12");
    let Ok(out) = crate::no_window(
        Command::new(&ffmpeg).args(["-i", media_path, "-af", &filter, "-f", "null", "-"]),
    )
    .output()
    else {
        return Vec::new();
    };
    parse_silence_ranges(&String::from_utf8_lossy(&out.stderr))
}

fn plan_audio_chunks(total_dur: f64, silences: &[(f64, f64)], max_chunk_sec: f64) -> Vec<(f64, f64)> {
    if total_dur <= 0.0 {
        return Vec::new();
    }
    if total_dur <= max_chunk_sec {
        return vec![(0.0, total_dur)];
    }

    let mut chunks = Vec::new();
    let mut cur = 0.0;
    while cur < total_dur - 0.5 {
        if total_dur - cur <= max_chunk_sec {
            chunks.push((cur, total_dur));
            break;
        }
        let target = cur + max_chunk_sec;
        let search_lo = (target - 60.0).max(cur + 60.0);
        let best_split = silences
            .iter()
            .map(|(s0, s1)| (s0 + s1) * 0.5)
            .filter(|&mid| mid >= search_lo && mid <= target)
            .max_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
            .unwrap_or(target);
        chunks.push((cur, best_split));
        cur = best_split;
    }
    chunks
}

#[tauri::command]
pub async fn gemini_transcribe_1(
    app: AppHandle,
    media_path: String,
    python_path: String,
    api_key: String,
    vocabulary: Vec<String>,
    language: String,
) -> Result<WhisperOutput, String> {
    ALIGN_CANCELLED.store(false, Ordering::SeqCst);
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let _ = app.emit("align-progress", "กำลังย่อขนาดไฟล์เสียงก่อนอัปโหลด…");
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let tmp_dir = std::env::temp_dir()
            .join("soundsyncsub2vdo")
            .join(format!("gemini-up-{stamp}"));
        std::fs::create_dir_all(&tmp_dir)
            .map_err(|e| format!("cannot create temp dir: {e}"))?;
        let _guard = TempDirGuard(tmp_dir.clone());
        let compact_mp3 = tmp_dir.join("upload.mp3");
        let mut cmd = Command::new(audio::resolve_bin("ffmpeg"));
        crate::no_window(&mut cmd);
        let ff_out = cmd
            .args([
                "-y",
                "-i",
                &media_path,
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-b:a",
                "20k",
            ])
            .arg(&compact_mp3)
            .output()
            .map_err(|e| format!("failed to run ffmpeg: {e}"))?;
        let upload_path = if ff_out.status.success() && compact_mp3.exists() {
            compact_mp3.to_string_lossy().into_owned()
        } else {
            media_path.clone()
        };

        let vocab_json = serde_json::to_string(&vocabulary)
            .map_err(|e| format!("failed to serialize vocabulary: {e}"))?;
        let silences = detect_audio_silences(&upload_path);
        let silences_json = serde_json::to_string(&silences)
            .unwrap_or_else(|_| "[]".to_string());

        let total_dur = audio::ffprobe_duration(&upload_path).unwrap_or(0.0);
        let chunk_spans = plan_audio_chunks(total_dur, &silences, 840.0);
        let mut chunk_entries: Vec<serde_json::Value> = Vec::new();
        if chunk_spans.len() <= 1 {
            chunk_entries.push(serde_json::json!({
                "path": upload_path,
                "offset": 0.0,
            }));
        } else {
            let ffmpeg_bin = audio::resolve_bin("ffmpeg");
            for (idx, (st, en)) in chunk_spans.iter().enumerate() {
                let chunk_path = tmp_dir.join(format!("chunk_{idx:03}.mp3"));
                let st_s = format!("{st:.3}");
                let en_s = format!("{en:.3}");
                let mut cmd = Command::new(&ffmpeg_bin);
                crate::no_window(&mut cmd);
                let out = cmd
                    .args([
                        "-y",
                        "-ss",
                        &st_s,
                        "-to",
                        &en_s,
                        "-i",
                        &upload_path,
                        "-c",
                        "copy",
                    ])
                    .arg(&chunk_path)
                    .output()
                    .map_err(|e| format!("failed to split audio chunk {idx}: {e}"))?;
                if !out.status.success() || !chunk_path.exists() {
                    return Err(format!(
                        "ffmpeg chunk split {idx} failed: {}",
                        String::from_utf8_lossy(&out.stderr)
                    ));
                }
                chunk_entries.push(serde_json::json!({
                    "path": chunk_path.to_string_lossy().into_owned(),
                    "offset": st,
                }));
            }
        }
        let chunks_json = serde_json::to_string(&chunk_entries)
            .map_err(|e| format!("failed to serialize chunks: {e}"))?;

        let ctc_wav = tmp_dir.join("ctc_16k.wav");
        let mut cmd = Command::new(audio::resolve_bin("ffmpeg"));
        crate::no_window(&mut cmd);
        let wav_out = cmd
            .args(["-y", "-i", &upload_path, "-ar", "16000", "-ac", "1", "-f", "wav"])
            .arg(&ctc_wav)
            .output();
        let ctc_wav_str = match wav_out {
            Ok(o) if o.status.success() && ctc_wav.exists() => {
                ctc_wav.to_string_lossy().into_owned()
            }
            _ => String::new(),
        };

        let script = r#"
import json, mimetypes, os, re, shutil, sys, tempfile, time
from google import genai

chunks_json, api_key, vocab_json, lang = sys.argv[1:5]
chunks = json.loads(chunks_json)
silences = json.loads(sys.argv[5]) if len(sys.argv) > 5 else []
ctc_wav_path = sys.argv[6] if len(sys.argv) > 6 else ""
vocab = [v.strip() for v in json.loads(vocab_json) if v.strip()][:1000]
lang_code = "th-TH" if lang.strip().lower() in ("", "th", "th-th") else lang.strip()

def parse_offset(s):
    if not s:
        return 0.0
    return float(str(s).rstrip("s"))

client = genai.Client(
    api_key=api_key,
    http_options={
        "api_version": "v1beta",
        "timeout": 600000,
        "client_args": {"http2": False},
    },
)
words = []
fallback_texts = []
total_chunks = len(chunks)
for ci, ch in enumerate(chunks):
    chunk_path = ch["path"]
    chunk_offset = float(ch.get("offset", 0.0))
    uploaded = None
    try:
        mime = mimetypes.guess_type(chunk_path)[0] or "audio/mpeg"
        last_err = None
        response = None
        for attempt in range(1, 6):
            try:
                label = f" (ท่อน {ci + 1}/{total_chunks})" if total_chunks > 1 else ""
                if uploaded is None:
                    sys.stderr.write(f"กำลังอัปโหลดไฟล์เสียงไปยัง Google Files API{label} (ครั้งที่ {attempt})…\n")
                    sys.stderr.flush()
                    uploaded = client.files.upload(file=chunk_path, config={"mime_type": mime})

                cfg = {
                    "language_codes": [lang_code],
                    "mode": {
                        "type": "verbatim",
                        "diarization_mode": "speaker",
                        "timestamp_granularities": ["word"],
                    },
                }
                if vocab:
                    cfg["custom_vocabulary"] = vocab

                sys.stderr.write(f"กำลังถอดเสียงด้วย gemini-transcribe-1{label}…\n")
                sys.stderr.flush()
                response = client.interactions.create(
                    model="gemini-transcribe-1",
                    input=[{
                        "type": "audio",
                        "uri": uploaded.uri,
                        "mime_type": uploaded.mime_type,
                    }],
                    generation_config={"transcription_config": cfg},
                )
                break
            except Exception as req_err:
                last_err = req_err
                err_s = str(req_err)
                is_server_busy = any(code in err_s for code in ("503", "429", "500", "502", "504", "service_unavailable"))
                is_file_bad = any(code in err_s for code in ("404", "NOT_FOUND", "FAILED_PRECONDITION", "400"))
                if is_file_bad and uploaded is not None:
                    try:
                        client.files.delete(name=uploaded.name)
                    except Exception:
                        pass
                    uploaded = None
                if attempt < 5:
                    wait_s = (15 * attempt) if is_server_busy else (5 * attempt)
                    sys.stderr.write(f"เซิร์ฟเวอร์ Google กำลังหนาแน่น/สะดุด รอ {wait_s} วินาทีแล้วลองใหม่ ({attempt}/5)…\n")
                    sys.stderr.flush()
                    time.sleep(wait_s)
                else:
                    raise last_err

        chunk_words = 0
        for step in getattr(response, "steps", []) or []:
            for content in getattr(step, "content", []) or []:
                for ann in getattr(content, "annotations", []) or []:
                    if getattr(ann, "type", None) == "word_info":
                        wt = (getattr(ann, "text", "") or "").strip()
                        if wt:
                            spk = str(getattr(ann, "speaker", "") or "").strip()
                            words.append({
                                "word": wt,
                                "start": parse_offset(getattr(ann, "start_offset", "0s")) + chunk_offset,
                                "end": parse_offset(getattr(ann, "end_offset", "0s")) + chunk_offset,
                                "speaker": spk,
                                "chunk": ci,
                            })
                            chunk_words += 1
        if chunk_words == 0:
            ft = (getattr(response, "output_text", "") or "").strip()
            if ft:
                fallback_texts.append((chunk_offset, ft))
    finally:
        if uploaded:
            try:
                client.files.delete(name=uploaded.name)
            except Exception:
                pass

try:
    local_ctc = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
    if words and ctc_wav_path and os.path.isfile(ctc_wav_path) and os.path.isdir(local_ctc):
        try:
            import wave, numpy as np, torch, torchaudio.functional as F, uroman
            from transformers import AutoModelForCTC, AutoTokenizer

            sys.stderr.write("กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…\n")
            sys.stderr.flush()
            device = "cuda" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if device == "cuda" else torch.float32
            with wave.open(ctc_wav_path, "rb") as wf:
                frames = wf.readframes(wf.getnframes())
                audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
            duration = float(len(audio)) / 16000.0
            tok = AutoTokenizer.from_pretrained(local_ctc, local_files_only=True)
            ctc_model = AutoModelForCTC.from_pretrained(local_ctc, local_files_only=True, dtype=dtype).to(device).eval()

            chunk_samples = 30 * 16000
            probs_list = []
            frame_times = []
            with torch.inference_mode():
                for s in range(0, len(audio), chunk_samples):
                    ch_a = audio[s:s + chunk_samples]
                    if len(ch_a) < 400:
                        continue
                    inp = torch.from_numpy(ch_a).unsqueeze(0).to(device, dtype=dtype)
                    logits = ctc_model(inp).logits
                    lp_chunk = torch.log_softmax(logits.float(), dim=-1).cpu()
                    probs_list.append(lp_chunk)
                    ch_start = float(s) / 16000.0
                    ch_dur = float(len(ch_a)) / 16000.0
                    n_f = lp_chunk.shape[1]
                    frame_times.extend([ch_start + (fi + 0.5) * (ch_dur / n_f) for fi in range(n_f)])

            if probs_list:
                log_probs = torch.cat(probs_list, dim=1)
                ur = uroman.Uroman()
                ctc_vocab = tok.get_vocab()
                lcode = "tha" if lang_code.lower().startswith("th") else lang_code.lower()
                digit_map = {
                    "0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
                    "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า",
                    "๐": "ศูนย์", "๑": "หนึ่ง", "๒": "สอง", "๓": "สาม", "๔": "สี่",
                    "๕": "ห้า", "๖": "หก", "๗": "เจ็ด", "๘": "แปด", "๙": "เก้า",
                }
                targets = []
                w_spans = []
                for w in words:
                    wt = w["word"]
                    if lcode == "tha":
                        wt = re.sub(r"[0-9๐-๙]", lambda m: digit_map.get(m.group(0), m.group(0)), wt)
                    rom = ur.romanize_string(wt, lcode=lcode)
                    ids = [ctc_vocab[c] for c in rom if c in ctc_vocab and c != " "]
                    s_idx = len(targets)
                    targets.extend(ids)
                    w_spans.append((s_idx, len(targets)))

                if len(targets) > 0 and log_probs.shape[1] >= len(targets):
                    t_tensor = torch.tensor([targets], dtype=torch.int32)
                    aligned_tokens, scores = F.forced_align(log_probs, t_tensor, blank=0)
                    token_spans = F.merge_tokens(aligned_tokens[0], scores[0])
                    prev_en = 0.0
                    max_fi = len(frame_times) - 1
                    for w, (s_idx, e_idx) in zip(words, w_spans):
                        if e_idx > s_idx and e_idx <= len(token_spans) and max_fi >= 0:
                            f_st = min(max_fi, max(0, int(token_spans[s_idx].start)))
                            f_en = min(max_fi, max(0, int(token_spans[e_idx - 1].end) - 1))
                            st = max(prev_en, frame_times[f_st])
                            en = max(st + 0.04, frame_times[f_en] + 0.02)
                            w["start"] = round(st, 3)
                            w["end"] = round(en, 3)
                            prev_en = en
                        else:
                            w["start"] = round(prev_en, 3)
                            w["end"] = round(prev_en + 0.05, 3)
                            prev_en += 0.05
        except Exception as ctc_err:
            sys.stderr.write(f"CTC alignment skipped ({ctc_err}), using API timestamps\n")
            sys.stderr.flush()

    # Keep only the dominant (main) speaker per chunk so listener backchannels ("ครับ", "เจ้าค่ะ", etc.) are omitted.
    if words:
        spk_chars = {}
        for w in words:
            spk = w.get("speaker", "")
            if spk:
                ci_k = w.get("chunk", 0)
                spk_chars.setdefault(ci_k, {})
                spk_chars[ci_k][spk] = spk_chars[ci_k].get(spk, 0) + len(w["word"])
        main_spk = {
            ci_k: max(counts.items(), key=lambda kv: kv[1])[0]
            for ci_k, counts in spk_chars.items()
            if counts
        }
        words = [
            w for w in words
            if not w.get("speaker")
            or w.get("chunk", 0) not in main_spk
            or w["speaker"] == main_spk[w.get("chunk", 0)]
        ]

    segments = []
    if words:
        max_chars = 60
        max_gap = 0.45
        used_silences = set()

        def has_audio_pause(prev_end, next_start):
            lo = prev_end - 0.12
            hi = next_start + 0.12
            for idx, (s0, s1) in enumerate(silences):
                if idx in used_silences:
                    continue
                if s0 <= hi and s1 >= lo:
                    used_silences.add(idx)
                    return True
            return False

        groups = []
        cur = []
        cur_len = 0
        for w in words:
            if not cur:
                cur = [w]
                cur_len = len(w["word"])
                continue
            gap = w["start"] - cur[-1]["end"]
            wt = w["word"]
            # Never split before Thai repetition/abbreviation marks or tiny syllable fragments unless there is a real pause
            is_attached_frag = wt.startswith("ๆ") or wt.startswith("ฯ")
            audio_pause = has_audio_pause(cur[-1]["end"], w["start"])
            if not is_attached_frag and (
                (audio_pause and cur_len >= 10)
                or (gap > max_gap and cur_len >= 10)
                or (cur_len >= 28 and gap >= 0.20)
                or ((cur_len + len(wt)) > max_chars and (gap >= 0.05 or len(wt) >= 3 or audio_pause))
            ):
                groups.append(cur)
                cur = [w]
                cur_len = len(w["word"])
            else:
                cur.append(w)
                cur_len += len(w["word"])
        if cur:
            groups.append(cur)

        # Merge very short trailing/isolated fragments (<= 8 chars, e.g. "อดทน") into the previous cue if close.
        merged_groups = []
        for g in groups:
            g_txt = "".join(item["word"] for item in g).strip()
            if (
                merged_groups
                and len(g_txt) <= 8
                and (float(g[0]["start"]) - float(merged_groups[-1][-1]["end"])) <= 0.50
            ):
                prev_txt = "".join(item["word"] for item in merged_groups[-1]).strip()
                if len(prev_txt) + len(g_txt) <= max_chars:
                    merged_groups[-1].extend(g)
                    continue
            merged_groups.append(g)

        for g in merged_groups:
            st = float(g[0]["start"])
            en = max(st + 0.1, float(g[-1]["end"]))
            txt = "".join(item["word"] for item in g).strip()
            if txt:
                segments.append({"text": txt, "start": round(st, 3), "end": round(en, 3)})
    elif fallback_texts:
        for off, txt in fallback_texts:
            segments.append({"text": txt, "start": round(off, 3), "end": round(off + 5.0, 3)})

    dur = float(segments[-1]["end"]) if segments else 0.0
    clean_words = [{"word": w["word"], "start": w["start"], "end": w["end"]} for w in words]
    print(json.dumps({
        "language": lang_code,
        "durationSec": dur,
        "segments": segments,
        "words": clean_words,
    }, ensure_ascii=True), flush=True)
finally:
    pass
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
                &chunks_json,
                api_key.trim(),
                &vocab_json,
                language.trim(),
                &silences_json,
                &ctc_wav_str,
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "gemini-transcribe-1 stdout was not captured".to_string())?;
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
                Ok(None) => thread::sleep(Duration::from_millis(150)),
                Err(e) => return Err(format!("wait for gemini-transcribe-1 failed: {e}")),
            }
        };

        let out_bytes = stdout_handle.join().unwrap_or_default();
        let err_lines = stderr_handle
            .map(|h| h.join().unwrap_or_default())
            .unwrap_or_default();

        if !status.success() {
            return Err(format!(
                "gemini-transcribe-1 failed: {}",
                err_lines.join(" | ")
            ));
        }

        let stdout_str = String::from_utf8_lossy(&out_bytes);
        let line = stdout_str
            .lines()
            .rev()
            .find(|l| l.trim_start().starts_with('{'))
            .ok_or_else(|| "gemini-transcribe-1 returned no JSON output".to_string())?;
        let parsed: WhisperOutput = serde_json::from_str(line)
            .map_err(|e| format!("failed to parse gemini-transcribe-1 JSON: {e}"))?;
        Ok(parsed)
    })
    .await
    .map_err(|e| format!("gemini-transcribe-1 task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_verbose_json_words_and_segments() {
        let json = r#"{
            "language": "en",
            "duration": 4.2,
            "segments": [{"text": " Hello world ", "start": 0.5, "end": 1.4}],
            "words": [
                {"word": "Hello", "start": 0.5, "end": 0.9},
                {"word": "world", "start": 0.95, "end": 1.4}
            ]
        }"#;
        let out = parse_whisper_verbose_json(json).unwrap();
        assert_eq!(out.language.as_deref(), Some("en"));
        assert_eq!(out.duration_sec, 4.2);
        assert_eq!(out.segments.len(), 1);
        assert_eq!(out.segments[0].text, "Hello world");
        assert_eq!(out.words.len(), 2);
        assert_eq!(out.words[1].word, "world");
    }

    #[test]
    fn parses_mean_volume_and_merges_silences() {
        let vol_err = "[Parsed_volumedetect_0] mean_volume: -27.8 dB\n";
        assert_eq!(parse_mean_volume_db(vol_err), Some(-27.8));

        let sil_err = "\
[silencedetect] silence_start: 1.73
[silencedetect] silence_end: 3.38 | silence_duration: 1.65
[silencedetect] silence_start: 3.39
[silencedetect] silence_end: 4.09 | silence_duration: 0.70
[silencedetect] silence_start: 18.19
[silencedetect] silence_end: 18.33 | silence_duration: 0.14
";
        let merged = parse_silence_ranges(sil_err);
        assert_eq!(merged.len(), 1);
        assert!((merged[0].0 - 1.73).abs() < 1e-6);
        assert!((merged[0].1 - 4.09).abs() < 1e-6);
    }

    #[test]
    fn plans_audio_chunks_under_limit_at_silences() {
        assert_eq!(plan_audio_chunks(500.0, &[], 840.0), vec![(0.0, 500.0)]);
        let silences = vec![(810.0, 812.0), (1650.0, 1652.0)];
        let chunks = plan_audio_chunks(2000.0, &silences, 840.0);
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0], (0.0, 811.0));
        assert_eq!(chunks[1], (811.0, 1651.0));
        assert_eq!(chunks[2], (1651.0, 2000.0));
    }
}
