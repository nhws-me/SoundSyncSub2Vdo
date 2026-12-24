use super::{resolve_python, CtcEnvStatus, WhisperCheckResult};
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[tauri::command]
pub async fn check_ctc_env(python_path: String) -> Result<CtcEnvStatus, String> {
    let py = resolve_python(&python_path);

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
                    python_detail: v
                        .get("pythonDetail")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    cuda: v.get("cuda").and_then(|x| x.as_bool()).unwrap_or(false),
                    model_ready: v
                        .get("modelReady")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false),
                    model_path: v
                        .get("modelPath")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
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
pub async fn download_ctc_model(
    app: AppHandle,
    python_path: String,
) -> Result<CtcEnvStatus, String> {
    let py = resolve_python(&python_path);

    let py_dl = py.clone();
    tokio::task::spawn_blocking(move || {
        let _ = app.emit(
            "ctc-download-progress",
            "กำลังเตรียมดาวน์โหลดโมเดล CTC Forced Aligner (~1.17 GB)…",
        );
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
    let py = resolve_python(&python_path);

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
