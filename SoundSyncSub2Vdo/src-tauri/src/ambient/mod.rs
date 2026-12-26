mod args;

pub use args::AmbientJobSpec;

use args::{
    append_intro_args, append_job_style_args, prepend_ffmpeg_path, resolve_job_title,
    resolve_make_video_script,
};
use base64::Engine;
use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

static AMBIENT_CHILD_PID: AtomicU32 = AtomicU32::new(0);
static AMBIENT_CANCELLED: AtomicBool = AtomicBool::new(false);
static LAST_PHOTO_ORDER: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn last_photo_order_lock() -> &'static Mutex<Vec<String>> {
    LAST_PHOTO_ORDER.get_or_init(|| Mutex::new(Vec::new()))
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[tauri::command]
pub fn cleanup_temp_files(paths: Vec<String>) -> usize {
    let mut removed = 0;
    for p in paths {
        let path = PathBuf::from(p.trim());
        if path.is_file() {
            if std::fs::remove_file(&path).is_ok() {
                removed += 1;
            }
        } else if path.is_dir() && std::fs::remove_dir_all(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Remove any leftover `ambient-*` or `preview-*` temp directories from previous
/// runs (e.g. if the app was force-closed mid-render). Safe to call on startup.
pub fn purge_old_ambient_temp_dirs() {
    let root = std::env::temp_dir().join("soundsyncsub2vdo");
    let Ok(entries) = std::fs::read_dir(&root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with("ambient-") || name_str.starts_with("preview-") {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[tauri::command]
pub fn cancel_ambient_video() {
    AMBIENT_CANCELLED.store(true, Ordering::SeqCst);
    let pid = AMBIENT_CHILD_PID.swap(0, Ordering::SeqCst);
    if pid != 0 {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        #[cfg(not(windows))]
        {
            let _ = Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .output();
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AmbientCheckResult {
    pub ok: bool,
    pub detail: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AmbientRenderResult {
    pub files: Vec<String>,
    pub last_photo_order: Vec<String>,
}

#[tauri::command]
pub async fn check_ambient_python(python_path: String) -> Result<AmbientCheckResult, String> {
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let script = r#"
import json
try:
    import PIL, numpy
    print(json.dumps({"ok": True, "detail": f"Pillow {PIL.__version__}, NumPy {numpy.__version__}"}))
except Exception as e:
    print(json.dumps({"ok": False, "detail": str(e)}))
"#;
        match crate::no_window(Command::new(&py).args(["-c", script])).output() {
            Ok(o) if o.status.success() => {
                let stdout = String::from_utf8_lossy(&o.stdout);
                let line = stdout.lines().last().unwrap_or("").trim();
                serde_json::from_str::<serde_json::Value>(line)
                    .ok()
                    .map(|v| AmbientCheckResult {
                        ok: v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false),
                        detail: v
                            .get("detail")
                            .and_then(|x| x.as_str())
                            .unwrap_or("unknown")
                            .to_string(),
                    })
                    .unwrap_or(AmbientCheckResult {
                        ok: false,
                        detail: format!("unexpected output: {line}"),
                    })
            }
            Ok(o) => AmbientCheckResult {
                ok: false,
                detail: String::from_utf8_lossy(&o.stderr).trim().to_string(),
            },
            Err(e) => AmbientCheckResult {
                ok: false,
                detail: format!("cannot launch {py}: {e}"),
            },
        }
    })
    .await
    .map_err(|e| format!("ambient check failed: {e}"))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn render_ambient_video(
    app: AppHandle,
    python_path: String,
    media_path: String,
    photo_path: String,
    srt_content: String,
    out_dir: String,
    out_name: String,
    jobs: Vec<AmbientJobSpec>,
    font_family: String,
    title: String,
    speaker: String,
    fps: u32,
    cycle_secs: u32,
    encoder: String,
    intro_card: Option<bool>,
    intro_cue: Option<u32>,
    intro_cover_mode: Option<String>,
    intro_title_pos: Option<String>,
    intro_scrim: Option<bool>,
    intro_hide_title: Option<bool>,
    prev_photo_order: Option<Vec<String>>,
) -> Result<AmbientRenderResult, String> {
    if jobs.is_empty() {
        return Err("No video aspect ratio selected".to_string());
    }
    let script_path = resolve_make_video_script(&app)?;
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        AMBIENT_CANCELLED.store(false, Ordering::SeqCst);
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let temp_dir = std::env::temp_dir()
            .join("soundsyncsub2vdo")
            .join(format!("ambient-{stamp}"));
        std::fs::create_dir_all(&temp_dir)
            .map_err(|e| format!("cannot create temp dir: {e}"))?;
        let _temp_guard = TempDirGuard(temp_dir.clone());
        let temp_srt = temp_dir.join("subtitles.srt");
        std::fs::write(&temp_srt, &srt_content)
            .map_err(|e| format!("cannot write temp srt: {e}"))?;

        let mut all_files = Vec::new();
        let mut current_prev_order: Vec<String> = prev_photo_order
            .unwrap_or_default()
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if current_prev_order.is_empty() {
            if let Ok(guard) = last_photo_order_lock().lock() {
                current_prev_order = guard.clone();
            }
        }
        for job in &jobs {
            if AMBIENT_CANCELLED.load(Ordering::SeqCst) {
                let _ = std::fs::remove_dir_all(&temp_dir);
                return Err("Stopped by user".to_string());
            }
            let mut cmd = Command::new(&py);
            crate::no_window(&mut cmd);
            cmd.arg(&script_path)
                .args(["--audio", &media_path])
                .args(["--photo", &photo_path])
                .args(["--srt", &temp_srt.to_string_lossy()])
                .args(["--out-dir", &out_dir])
                .args(["--fps", &fps.max(15).to_string()])
                .args(["--encoder", &encoder]);
            append_job_style_args(&mut cmd, job, &font_family, cycle_secs);

            if !out_name.trim().is_empty() {
                cmd.args(["--out-name", out_name.trim()]);
            }
            let effective_title = resolve_job_title(job, &title);
            if !effective_title.is_empty() {
                cmd.args(["--title", effective_title]);
            }
            if !speaker.trim().is_empty() {
                cmd.args(["--speaker", speaker.trim()]);
            }
            append_intro_args(
                &mut cmd,
                job,
                intro_card,
                intro_cue,
                intro_cover_mode.as_deref(),
                intro_title_pos.as_deref(),
                intro_scrim,
                intro_hide_title,
                true,
            );
            if !current_prev_order.is_empty() {
                cmd.args(["--prev-photo-order", &current_prev_order.join("|")]);
            }
            prepend_ffmpeg_path(&mut cmd);

            cmd.env("PYTHONUNBUFFERED", "1")
                .env("PYTHONUTF8", "1")
                .env("PYTHONIOENCODING", "utf-8")
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            let mut child = cmd
                .spawn()
                .map_err(|e| format!("cannot launch {py}: {e}"))?;
            AMBIENT_CHILD_PID.store(child.id(), Ordering::SeqCst);

            let stdout_handle = child.stdout.take().map(|out| {
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    let mut saved_files = Vec::new();
                    let mut job_photo_order = Vec::new();
                    for line in BufReader::new(out).lines().map_while(Result::ok) {
                        let trimmed = line.trim().to_string();
                        if !trimmed.is_empty() {
                            let _ = app_clone.emit("ambient-progress", trimmed.clone());
                            if let Some(rest) = trimmed.split("Saved to: ").nth(1) {
                                saved_files.push(rest.trim().to_string());
                            }
                            if let Some(rest) = trimmed.split("Photos order: ").nth(1) {
                                let names: Vec<String> = rest
                                    .split(" -> ")
                                    .map(|s| s.trim().to_string())
                                    .filter(|s| !s.is_empty())
                                    .collect();
                                if !names.is_empty() {
                                    job_photo_order = names;
                                }
                            }
                        }
                    }
                    (saved_files, job_photo_order)
                })
            });

            let stderr_handle = child.stderr.take().map(|err| {
                std::thread::spawn(move || {
                    BufReader::new(err)
                        .lines()
                        .map_while(Result::ok)
                        .collect::<Vec<_>>()
                })
            });

            let status = child
                .wait()
                .map_err(|e| format!("make_video.py failed: {e}"))?;
            AMBIENT_CHILD_PID.store(0, Ordering::SeqCst);

            let (files, job_photo_order) = stdout_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let stderr_lines = stderr_handle.and_then(|h| h.join().ok()).unwrap_or_default();

            if AMBIENT_CANCELLED.load(Ordering::SeqCst) {
                let _ = std::fs::remove_dir_all(&temp_dir);
                return Err("Stopped by user".to_string());
            }

            if !status.success() {
                let _ = std::fs::remove_dir_all(&temp_dir);
                let tail = stderr_lines
                    .into_iter()
                    .rev()
                    .take(10)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect::<Vec<_>>()
                    .join("\n");
                return Err(format!("make_video.py exited with error:\n{tail}"));
            }
            if !job_photo_order.is_empty() {
                current_prev_order = job_photo_order;
                if let Ok(mut guard) = last_photo_order_lock().lock() {
                    *guard = current_prev_order.clone();
                }
            }
            all_files.extend(files);
        }

        let _ = std::fs::remove_dir_all(&temp_dir);
        Ok(AmbientRenderResult {
            files: all_files,
            last_photo_order: current_prev_order,
        })
    })
    .await
    .map_err(|e| format!("ambient render task failed: {e}"))?
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn preview_ambient_frame(
    app: AppHandle,
    python_path: String,
    photo_path: String,
    job: AmbientJobSpec,
    font_family: String,
    title: String,
    speaker: String,
    cycle_secs: u32,
    intro_card: Option<bool>,
    intro_cover_mode: Option<String>,
    intro_title_pos: Option<String>,
    intro_scrim: Option<bool>,
    intro_hide_title: Option<bool>,
) -> Result<String, String> {
    let script_path = resolve_make_video_script(&app)?;
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let temp_dir = std::env::temp_dir()
            .join("soundsyncsub2vdo")
            .join(format!("preview-{stamp}"));
        std::fs::create_dir_all(&temp_dir)
            .map_err(|e| format!("cannot create temp dir: {e}"))?;
        let _temp_guard = TempDirGuard(temp_dir.clone());
        let out_png = temp_dir.join("preview.png");

        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        cmd.arg(&script_path)
            .args(["--photo", &photo_path])
            .args(["--preview-frame", &out_png.to_string_lossy()]);
        append_job_style_args(&mut cmd, &job, &font_family, cycle_secs);

        let effective_title = resolve_job_title(&job, &title);
        if !effective_title.is_empty() {
            cmd.args(["--title", effective_title]);
        }
        if !speaker.trim().is_empty() {
            cmd.args(["--speaker", speaker.trim()]);
        }
        append_intro_args(
            &mut cmd,
            &job,
            intro_card,
            None,
            intro_cover_mode.as_deref(),
            intro_title_pos.as_deref(),
            intro_scrim,
            intro_hide_title,
            false,
        );

        cmd.env("PYTHONUNBUFFERED", "1")
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8");

        let out = cmd
            .output()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "สร้างภาพตัวอย่างไม่สำเร็จ: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        let bytes = std::fs::read(&out_png)
            .map_err(|e| format!("cannot read preview image: {e}"))?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Ok(format!("data:image/png;base64,{b64}"))
    })
    .await
    .map_err(|e| format!("preview task failed: {e}"))?
}
