use super::progress::{format_python_error_detail, format_step, summarize_setup_error};
use super::uv_setup::{emit_progress, run_step_streaming, setup_managed_python_env};
use super::{managed_env_root, resolve_python, CtcEnvStatus, WhisperCheckResult};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager};

static CTC_SETUP_RUNNING: AtomicBool = AtomicBool::new(false);

struct SetupFlagGuard;
impl Drop for SetupFlagGuard {
    fn drop(&mut self) {
        CTC_SETUP_RUNNING.store(false, Ordering::SeqCst);
    }
}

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
    import torch, torchaudio.functional, transformers, uroman, google.genai
    cuda = bool(torch.cuda.is_available())
    if cuda:
        _x = torch.zeros(1, 1, 16, device="cuda")
        _w = torch.zeros(1, 1, 3, device="cuda")
        _ = torch.nn.functional.conv1d(_x, _w)
    python_ok = True
    python_detail = (
        f"พร้อมใช้งาน · ระบบประมวลผลด้วยการ์ดจอ (PyTorch GPU {torch.__version__})"
        if cuda
        else f"พร้อมใช้งาน · ระบบประมวลผลด้วยซีพียู (PyTorch CPU {torch.__version__})"
    )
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
                let python_ok = v.get("pythonOk").and_then(|x| x.as_bool()).unwrap_or(false);
                let raw_detail = v
                    .get("pythonDetail")
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                let python_detail = if python_ok {
                    raw_detail.to_string()
                } else {
                    format_python_error_detail(raw_detail)
                };
                Ok(CtcEnvStatus {
                    python_ok,
                    python_detail,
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
                python_detail: format_python_error_detail(
                    &String::from_utf8_lossy(&o.stderr).trim().to_string(),
                ),
                cuda: false,
                model_ready: false,
                model_path: String::new(),
                model_size_mb: 0,
            }),
            Err(e) => Ok(CtcEnvStatus {
                python_ok: false,
                python_detail: format!(
                    "ไม่พบโปรแกรมประมวลผลในเครื่อง — กรุณากด “ติดตั้งทั้งหมดอัตโนมัติ” ({py}: {e})"
                ),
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

async fn download_ctc_model_with_python(app: &AppHandle, py: String) -> Result<(), String> {
    let app_c = app.clone();
    tokio::task::spawn_blocking(move || {
        let title = "ดาวน์โหลดโมเดลจับเวลาซับ (MMS-300M)";
        emit_progress(&app_c, format_step(5, title, "กำลังเตรียมดาวน์โหลด (~1.17 GB)…"));
        let script = r#"
import os, sys
from huggingface_hub import snapshot_download
local_dir = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
os.makedirs(local_dir, exist_ok=True)
sys.stderr.write("กำลังดาวน์โหลดโมเดลจากเซิร์ฟเวอร์…\n")
sys.stderr.flush()
snapshot_download(repo_id="MahmoudAshraf/mms-300m-1130-forced-aligner", local_dir=local_dir)
sys.stderr.write("ดาวน์โหลดเสร็จสมบูรณ์\n")
sys.stderr.flush()
"#;
        let mut cmd = Command::new(&py);
        cmd.args(["-c", script]);
        run_step_streaming(&app_c, &mut cmd, 5, title)?;
        emit_progress(&app_c, format_step(5, title, "เสร็จแล้ว"));
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| summarize_setup_error("ขั้นที่ 5/5 · ดาวน์โหลดโมเดลจับเวลาซับ (MMS-300M)", &e.to_string()))?
}

#[tauri::command]
pub async fn download_ctc_model(
    app: AppHandle,
    python_path: String,
) -> Result<CtcEnvStatus, String> {
    let py = resolve_python(&python_path);
    download_ctc_model_with_python(&app, py.clone()).await?;
    check_ctc_env(py).await
}

/// All-in-one setup: ensures `uv` + isolated Python 3.12 venv + PyTorch (auto CUDA/CPU)
/// + `transformers` / `uroman` / `huggingface_hub` AND downloads the CTC Forced Aligner
/// model in one command, skipping steps that are already ready.
#[tauri::command]
pub async fn setup_ctc_all_in_one(
    app: AppHandle,
    python_path: String,
) -> Result<CtcEnvStatus, String> {
    if CTC_SETUP_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("กำลังติดตั้งระบบอยู่แล้ว กรุณารอสักครู่".to_string());
    }
    let _guard = SetupFlagGuard;

    let root = managed_env_root()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or_else(|| "cannot resolve app data directory for managed Python env".to_string())?;

    emit_progress(&app, "กำลังตรวจสอบความพร้อมของระบบ…");
    let initial = check_ctc_env(python_path.clone()).await?;

    let active_py = if initial.python_ok {
        emit_progress(
            &app,
            format_step(1, "เตรียมระบบประมวลผล (ขั้นตอนที่ 1–4)", "พร้อมอยู่แล้ว — ข้ามไปขั้นตอนที่ 5"),
        );
        resolve_python(&python_path)
    } else {
        let venv_py = setup_managed_python_env(&app, &root).await?;
        venv_py.to_string_lossy().into_owned()
    };

    // Download the model if missing, or verify/re-download when user explicitly triggered
    // setup while both engine and model were already ready.
    if !initial.model_ready || (initial.python_ok && initial.model_ready) {
        download_ctc_model_with_python(&app, active_py.clone()).await?;
    } else {
        emit_progress(
            &app,
            format_step(5, "โมเดลจับเวลาซับ (MMS-300M)", "พร้อมอยู่แล้ว — ข้ามขั้นตอน"),
        );
    }

    emit_progress(&app, "กำลังตรวจสอบความพร้อมหลังติดตั้ง…");
    let final_status = check_ctc_env(active_py).await?;
    if !final_status.python_ok {
        return Err(summarize_setup_error(
            "ตรวจสอบระบบหลังติดตั้ง",
            &final_status.python_detail,
        ));
    }
    if !final_status.model_ready {
        return Err(
            "ติดตั้งโมเดลจับเวลาซับ (MMS-300M) ไม่สมบูรณ์ — ไม่พบไฟล์โมเดล กรุณากดลองใหม่อีกครั้ง"
                .to_string(),
        );
    }
    emit_progress(&app, "ติดตั้งเสร็จสมบูรณ์ — ระบบและโมเดลจับเวลาซับ (MMS-300M) พร้อมใช้งานแล้ว!");
    Ok(final_status)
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
