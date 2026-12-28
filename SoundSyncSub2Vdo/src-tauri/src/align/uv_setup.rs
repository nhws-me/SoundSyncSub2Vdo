use super::{managed_venv_dir_from, managed_venv_python_from};
use futures_util::StreamExt;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(all(target_os = "windows", target_arch = "aarch64"))]
const WINDOWS_UV_ZIP_URL: &str =
    "https://github.com/astral-sh/uv/releases/latest/download/uv-aarch64-pc-windows-msvc.zip";

#[cfg(not(all(target_os = "windows", target_arch = "aarch64")))]
const WINDOWS_UV_ZIP_URL: &str =
    "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip";

const PYTORCH_CUDA_INDEX: &str = "https://download.pytorch.org/whl/cu128";
const PYTORCH_CPU_INDEX: &str = "https://download.pytorch.org/whl/cpu";

pub(crate) fn emit_progress(app: &AppHandle, msg: impl Into<String>) {
    let _ = app.emit("ctc-download-progress", msg.into());
}

fn uv_exe_name() -> &'static str {
    if cfg!(windows) {
        "uv.exe"
    } else {
        "uv"
    }
}

fn verify_command_runs(bin: &Path, args: &[&str]) -> bool {
    let mut cmd = Command::new(bin);
    crate::no_window(&mut cmd);
    cmd.args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn find_existing_uv(bin_dir: &Path) -> Option<PathBuf> {
    let managed = bin_dir.join(uv_exe_name());
    if managed.is_file() && verify_command_runs(&managed, &["--version"]) {
        return Some(managed);
    }
    let system = PathBuf::from("uv");
    if verify_command_runs(&system, &["--version"]) {
        return Some(system);
    }
    None
}

fn replace_file(tmp: &Path, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        std::fs::remove_file(dest)
            .map_err(|e| format!("cannot replace {}: {e}", dest.display()))?;
    }
    std::fs::rename(tmp, dest).map_err(|e| format!("cannot finalize {}: {e}", dest.display()))
}

/// Extract `uv.exe` (or `uv` on Unix) from a downloaded Astral uv zip archive
/// into `target_dir` using a temp file + atomic rename.
pub(crate) fn extract_uv_binary(zip_path: &Path, target_dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(target_dir)
        .map_err(|e| format!("cannot create bin dir {}: {e}", target_dir.display()))?;
    let file = std::fs::File::open(zip_path)
        .map_err(|e| format!("cannot open uv archive {}: {e}", zip_path.display()))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("invalid uv zip archive: {e}"))?;

    let expected = uv_exe_name();
    let tmp_path = target_dir.join(format!("{expected}.tmp"));
    let dest_path = target_dir.join(expected);
    let mut found = false;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("cannot read uv archive entry: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let file_name = entry
            .name()
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        if file_name != expected {
            continue;
        }
        let mut out = std::fs::File::create(&tmp_path)
            .map_err(|e| format!("cannot create {}: {e}", tmp_path.display()))?;
        std::io::copy(&mut entry, &mut out)
            .map_err(|e| format!("failed to extract {expected}: {e}"))?;
        out.flush()
            .map_err(|e| format!("failed to flush {expected}: {e}"))?;
        found = true;
        break;
    }

    if !found {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("downloaded uv archive is missing {expected}"));
    }

    replace_file(&tmp_path, &dest_path)?;
    Ok(dest_path)
}

async fn ensure_uv(app: &AppHandle, root: &Path) -> Result<PathBuf, String> {
    let bin_dir = root.join("bin");
    let bin_dir_check = bin_dir.clone();
    if let Some(existing) = tokio::task::spawn_blocking(move || find_existing_uv(&bin_dir_check))
        .await
        .map_err(|e| format!("uv check task failed: {e}"))?
    {
        return Ok(existing);
    }

    if !cfg!(target_os = "windows") {
        return Err(
            "ไม่พบคำสั่ง uv บนระบบ กรุณาติดตั้ง uv (https://docs.astral.sh/uv/) หรือระบุตำแหน่ง Python เอง"
                .to_string(),
        );
    }

    std::fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("cannot create {}: {e}", bin_dir.display()))?;

    emit_progress(app, "กำลังดาวน์โหลดตัวจัดการ Python (uv)…");

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(600))
        .user_agent("SoundSyncSub2Vdo-Setup")
        .build()
        .map_err(|e| format!("cannot create HTTP client: {e}"))?;

    let resp = client
        .get(WINDOWS_UV_ZIP_URL)
        .send()
        .await
        .map_err(|e| format!("ดาวน์โหลด uv ไม่สำเร็จ (เครือข่าย): {e}"))?
        .error_for_status()
        .map_err(|e| format!("เซิร์ฟเวอร์ดาวน์โหลด uv ส่งข้อผิดพลาด: {e}"))?;

    let total_bytes = resp.content_length();
    let part_path = bin_dir.join("uv-download.zip.part");
    let _ = std::fs::remove_file(&part_path);

    let dl_res: Result<(), String> = async {
        let mut out = std::io::BufWriter::new(
            std::fs::File::create(&part_path)
                .map_err(|e| format!("cannot create temp uv zip: {e}"))?,
        );
        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| format!("ดาวน์โหลด uv ถูกขัดจังหวะ: {e}"))?;
            out.write_all(&bytes)
                .map_err(|e| format!("เขียนไฟล์ uv ไม่สำเร็จ: {e}"))?;
            downloaded += bytes.len() as u64;

            if last_emit.elapsed() >= Duration::from_millis(200) {
                let mb = downloaded as f64 / (1024.0 * 1024.0);
                if let Some(tot) = total_bytes.filter(|&t| t > 0) {
                    let tot_mb = tot as f64 / (1024.0 * 1024.0);
                    let pct = ((downloaded as f64 / tot as f64) * 100.0).clamp(0.0, 100.0);
                    emit_progress(
                        app,
                        format!("กำลังดาวน์โหลด uv… {mb:.1} / {tot_mb:.1} MB ({pct:.0}%)"),
                    );
                } else {
                    emit_progress(app, format!("กำลังดาวน์โหลด uv… {mb:.1} MB"));
                }
                last_emit = Instant::now();
            }
        }
        out.flush()
            .map_err(|e| format!("บันทึกไฟล์ uv ไม่สำเร็จ: {e}"))?;
        Ok(())
    }
    .await;

    if let Err(err) = dl_res {
        let _ = std::fs::remove_file(&part_path);
        return Err(err);
    }

    emit_progress(app, "กำลังแตกไฟล์ uv.exe…");
    let zip_clone = part_path.clone();
    let dir_clone = bin_dir.clone();
    let extracted = tokio::task::spawn_blocking(move || extract_uv_binary(&zip_clone, &dir_clone))
        .await
        .map_err(|e| format!("uv extract task failed: {e}"))?;
    let _ = std::fs::remove_file(&part_path);
    let uv_path = extracted?;

    let verify_path = uv_path.clone();
    let ok = tokio::task::spawn_blocking(move || verify_command_runs(&verify_path, &["--version"]))
        .await
        .map_err(|e| format!("uv verify task failed: {e}"))?;
    if !ok {
        return Err("แตกไฟล์ uv.exe แล้วแต่ไม่สามารถรันตรวจสอบเวอร์ชันได้".to_string());
    }
    Ok(uv_path)
}

pub(crate) fn detect_nvidia_gpu() -> bool {
    let probe = |bin: &str| -> bool {
        let mut cmd = Command::new(bin);
        crate::no_window(&mut cmd);
        cmd.args(["--query-gpu=name", "--format=csv,noheader"])
            .output()
            .map(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
            .unwrap_or(false)
    };
    if probe("nvidia-smi") {
        return true;
    }
    #[cfg(windows)]
    {
        if probe(r"C:\Windows\System32\nvidia-smi.exe") {
            return true;
        }
    }
    false
}

pub(crate) fn probe_python_modules(py: &str, modules: &[&str]) -> bool {
    let script = format!("import {}", modules.join(", "));
    let mut cmd = Command::new(py);
    crate::no_window(&mut cmd);
    cmd.args(["-c", &script])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub(crate) fn probe_torch_working(py: &str) -> bool {
    let script = r#"
import torch, torchaudio.functional
if torch.cuda.is_available():
    _x = torch.zeros(1, 1, 16, device="cuda")
    _w = torch.zeros(1, 1, 3, device="cuda")
    _ = torch.nn.functional.conv1d(_x, _w)
"#;
    let mut cmd = Command::new(py);
    crate::no_window(&mut cmd);
    cmd.args(["-c", script])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub(crate) fn run_streaming(
    app: &AppHandle,
    cmd: &mut Command,
    stage_label: &str,
) -> Result<(), String> {
    crate::no_window(cmd);
    let mut child = cmd
        .env("NO_COLOR", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("{stage_label}: ไม่สามารถเรียกโปรแกรมได้ ({e})"))?;

    let mut tail: VecDeque<String> = VecDeque::with_capacity(16);
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    if let Some(stderr) = child.stderr.take() {
        let reader = BufReader::new(stderr);
        for line_res in reader.lines() {
            let Ok(raw) = line_res else { break };
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            if tail.len() >= 15 {
                tail.pop_front();
            }
            tail.push_back(trimmed.to_string());

            if last_emit.elapsed() >= Duration::from_millis(200) {
                let short: String = trimmed.chars().take(120).collect();
                emit_progress(app, format!("{stage_label}: {short}"));
                last_emit = Instant::now();
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("{stage_label}: รอผลการทำงานล้มเหลว ({e})"))?;
    if !status.success() {
        let detail = tail.into_iter().collect::<Vec<_>>().join("\n");
        return Err(if detail.is_empty() {
            format!("{stage_label} ไม่สำเร็จ (exit {})", status)
        } else {
            format!("{stage_label} ไม่สำเร็จ:\n{detail}")
        });
    }
    Ok(())
}

/// Ensure `uv`, an isolated Python 3.12 venv, PyTorch (CUDA or CPU), and
/// alignment packages (`transformers`, `uroman`, `huggingface_hub`) are ready.
pub(crate) async fn setup_managed_python_env(
    app: &AppHandle,
    root: &Path,
) -> Result<PathBuf, String> {
    let uv_bin = ensure_uv(app, root).await?;
    let venv_dir = managed_venv_dir_from(root);
    let venv_py = managed_venv_python_from(root);
    let venv_py_str = venv_py.to_string_lossy().into_owned();

    // 1. Create isolated Python 3.12 venv if not already working.
    let venv_ready = {
        let vp = venv_py.clone();
        tokio::task::spawn_blocking(move || {
            vp.is_file() && verify_command_runs(&vp, &["--version"])
        })
        .await
        .map_err(|e| format!("venv check task failed: {e}"))?
    };

    if !venv_ready {
        emit_progress(app, "กำลังสร้างสภาพแวดล้อม Python 3.12 (uv venv)…");
        let app_c = app.clone();
        let uv_c = uv_bin.clone();
        let dir_c = venv_dir.clone();
        tokio::task::spawn_blocking(move || {
            let mut cmd = Command::new(&uv_c);
            cmd.args(["venv", "--python", "3.12", "--clear"]).arg(&dir_c);
            run_streaming(&app_c, &mut cmd, "สร้าง Python 3.12 venv")
        })
        .await
        .map_err(|e| format!("uv venv task failed: {e}"))??;
    } else {
        emit_progress(app, "พบ Python 3.12 venv เดิมอยู่แล้ว — ตรวจสอบไลบรารี…");
    }

    // 2. Install PyTorch + torchaudio (auto-detect NVIDIA CUDA vs CPU) if missing
    //    or if the installed PyTorch CUDA kernels are incompatible with the GPU (e.g. RTX 50-series sm_120).
    let torch_ready = {
        let py_c = venv_py_str.clone();
        tokio::task::spawn_blocking(move || probe_torch_working(&py_c))
            .await
            .map_err(|e| format!("torch probe task failed: {e}"))?
    };

    if !torch_ready {
        let has_cuda = tokio::task::spawn_blocking(detect_nvidia_gpu)
            .await
            .map_err(|e| format!("gpu detect task failed: {e}"))?;
        let (index_url, label) = if has_cuda {
            (
                PYTORCH_CUDA_INDEX,
                "ตรวจพบการ์ดจอ NVIDIA — กำลังติดตั้ง PyTorch (CUDA 12.8)",
            )
        } else {
            (PYTORCH_CPU_INDEX, "กำลังติดตั้ง PyTorch (CPU)")
        };
        emit_progress(app, format!("{label}…"));
        let app_c = app.clone();
        let uv_c = uv_bin.clone();
        let py_c = venv_py_str.clone();
        tokio::task::spawn_blocking(move || {
            let mut cmd = Command::new(&uv_c);
            cmd.args([
                "pip",
                "install",
                "--python",
                &py_c,
                "--upgrade",
                "--index-url",
                index_url,
                "torch",
                "torchaudio",
            ]);
            run_streaming(&app_c, &mut cmd, label)
        })
        .await
        .map_err(|e| format!("torch install task failed: {e}"))??;
    }

    // 3. Install transformers, uroman, huggingface_hub, google-genai if missing.
    let libs_ready = {
        let py_c = venv_py_str.clone();
        tokio::task::spawn_blocking(move || {
            probe_python_modules(
                &py_c,
                &["transformers", "uroman", "huggingface_hub", "google.genai"],
            )
        })
        .await
        .map_err(|e| format!("libs probe task failed: {e}"))?
    };

    if !libs_ready {
        let label = "กำลังติดตั้ง transformers, uroman, huggingface_hub, google-genai";
        emit_progress(app, format!("{label}…"));
        let app_c = app.clone();
        let uv_c = uv_bin.clone();
        let py_c = venv_py_str.clone();
        tokio::task::spawn_blocking(move || {
            let mut cmd = Command::new(&uv_c);
            cmd.args([
                "pip",
                "install",
                "--python",
                &py_c,
                "transformers",
                "uroman",
                "huggingface_hub",
                "google-genai",
            ]);
            run_streaming(&app_c, &mut cmd, label)
        })
        .await
        .map_err(|e| format!("libs install task failed: {e}"))??;
    }

    Ok(venv_py)
}

/// Ensure `google-genai` is importable in `py`. If `py` is the managed `uv`
/// venv and the package is missing (e.g. venv created before `google-genai`
/// was added), install it automatically via `uv pip install`.
pub(crate) async fn ensure_google_genai(app: &AppHandle, py: &str) -> Result<(), String> {
    let py_check = py.to_string();
    let has_genai = tokio::task::spawn_blocking(move || {
        probe_python_modules(&py_check, &["google.genai"])
    })
    .await
    .map_err(|e| format!("google-genai check failed: {e}"))?;

    if has_genai {
        return Ok(());
    }

    let is_managed = super::managed_venv_python()
        .map(|mp| mp == Path::new(py))
        .unwrap_or(false);

    if !is_managed {
        return Err(format!(
            "Python ({py}) ยังไม่ได้ติดตั้งแพ็กเกจ google-genai — กรุณารัน: \"{py}\" -m pip install google-genai"
        ));
    }

    let root = super::managed_env_root()
        .ok_or_else(|| "ไม่สามารถระบุโฟลเดอร์ AppData สำหรับติดตั้ง google-genai ได้".to_string())?;
    let _ = app.emit(
        "align-progress",
        "กำลังติดตั้งแพ็กเกจ Google Gemini (google-genai) เพิ่มเติม…",
    );
    let uv_bin = ensure_uv(app, &root).await?;
    let app_c = app.clone();
    let py_c = py.to_string();
    tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new(&uv_bin);
        cmd.args(["pip", "install", "--python", &py_c, "google-genai"]);
        run_streaming(&app_c, &mut cmd, "ติดตั้ง google-genai")
    })
    .await
    .map_err(|e| format!("google-genai install task failed: {e}"))??;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::align::{is_default_python_spec, resolve_python_with_managed};
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(tag: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir()
            .join("soundsyncsub2vdo-tests")
            .join(format!("{tag}-{stamp}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn resolve_python_prefers_managed_venv_for_default_specs() {
        let dir = unique_temp_dir("resolve-py");
        let fake_py = dir.join("python.exe");
        std::fs::write(&fake_py, b"fake").unwrap();

        assert!(is_default_python_spec(""));
        assert!(is_default_python_spec("  "));
        assert!(is_default_python_spec("python"));
        assert!(is_default_python_spec("PYTHON"));
        assert!(is_default_python_spec("python3"));
        assert!(!is_default_python_spec(r"C:\custom\python.exe"));

        // Uses managed venv when present and user left default spec.
        assert_eq!(
            resolve_python_with_managed("", Some(&fake_py)),
            fake_py.to_string_lossy()
        );
        assert_eq!(
            resolve_python_with_managed("python", Some(&fake_py)),
            fake_py.to_string_lossy()
        );

        // Respects explicit user override even when managed venv exists.
        assert_eq!(
            resolve_python_with_managed(r"D:\myenv\python.exe", Some(&fake_py)),
            r"D:\myenv\python.exe"
        );

        // Falls back cleanly to system python when managed venv does not exist.
        let missing = dir.join("missing.exe");
        assert_eq!(resolve_python_with_managed("", Some(&missing)), "python");
        assert_eq!(
            resolve_python_with_managed("python3", Some(&missing)),
            "python3"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_uv_binary_reads_nested_entry_and_writes_atomically() {
        let dir = unique_temp_dir("extract-uv");
        let zip_path = dir.join("uv.zip");
        let out_dir = dir.join("bin");

        {
            let file = std::fs::File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file(format!("uv-x86_64/{}", uv_exe_name()), opts)
                .unwrap();
            zw.write_all(b"UV-BINARY-PAYLOAD").unwrap();
            zw.start_file("uv-x86_64/uvx.exe", opts).unwrap();
            zw.write_all(b"OTHER").unwrap();
            zw.finish().unwrap();
        }

        let extracted = extract_uv_binary(&zip_path, &out_dir).unwrap();
        assert_eq!(extracted, out_dir.join(uv_exe_name()));
        assert_eq!(std::fs::read(&extracted).unwrap(), b"UV-BINARY-PAYLOAD");
        assert!(!out_dir.join(format!("{}.tmp", uv_exe_name())).exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
