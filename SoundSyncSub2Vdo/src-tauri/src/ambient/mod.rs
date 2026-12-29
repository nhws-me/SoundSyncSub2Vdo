mod args;
mod preview;

pub use args::AmbientJobSpec;
pub use preview::*;

use args::{
    append_intro_args, append_job_style_args, prepend_ffmpeg_path, resolve_job_title,
    resolve_make_video_script,
};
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
static ACTIVE_OUTPUT_PATHS: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
static LAST_PHOTO_ORDER: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn active_output_paths_lock() -> &'static Mutex<Vec<String>> {
    ACTIVE_OUTPUT_PATHS.get_or_init(|| Mutex::new(Vec::new()))
}

fn last_photo_order_lock() -> &'static Mutex<Vec<String>> {
    LAST_PHOTO_ORDER.get_or_init(|| Mutex::new(Vec::new()))
}

fn parse_output_path_line(line: &str) -> Option<String> {
    line.split("Output: ")
        .nth(1)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_saved_path_line(line: &str) -> Option<String> {
    line.split("Saved to: ")
        .nth(1)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn remove_partial_output_files(paths: &[String]) -> usize {
    let mut removed = 0;
    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = PathBuf::from(trimmed);
        let is_mp4 = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("mp4"))
            .unwrap_or(false);
        if !is_mp4 || !path.is_file() {
            continue;
        }
        // On Windows, ffmpeg may release the handle a few ms after taskkill.
        for attempt in 0..5 {
            if std::fs::remove_file(&path).is_ok() {
                removed += 1;
                break;
            }
            if !path.exists() {
                break;
            }
            if attempt < 4 {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        }
    }
    removed
}

fn register_active_output_path(path: &str) {
    if let Ok(mut guard) = active_output_paths_lock().lock() {
        if !guard.iter().any(|p| p == path) {
            guard.push(path.to_string());
        }
    }
}

fn unmark_active_output_path(path: &str) {
    if let Ok(mut guard) = active_output_paths_lock().lock() {
        guard.retain(|p| p != path);
    }
}

fn take_active_output_paths() -> Vec<String> {
    if let Ok(mut guard) = active_output_paths_lock().lock() {
        std::mem::take(&mut *guard)
    } else {
        Vec::new()
    }
}

fn incomplete_output_paths(started: &[String], completed: &[String]) -> Vec<String> {
    started
        .iter()
        .filter(|p| !completed.iter().any(|done| done == *p))
        .cloned()
        .collect()
}

pub(super) struct TempDirGuard(pub(super) PathBuf);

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
    let active_paths = take_active_output_paths();
    if !active_paths.is_empty() {
        let _ = remove_partial_output_files(&active_paths);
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
                let active_paths = take_active_output_paths();
                let _ = remove_partial_output_files(&active_paths);
                let _ = std::fs::remove_dir_all(&temp_dir);
                return Err("Stopped by user".to_string());
            }
            let _ = take_active_output_paths();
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
                    let mut started_files = Vec::new();
                    let mut saved_files = Vec::new();
                    let mut job_photo_order = Vec::new();
                    for line in BufReader::new(out).lines().map_while(Result::ok) {
                        let trimmed = line.trim().to_string();
                        if !trimmed.is_empty() {
                            let _ = app_clone.emit("ambient-progress", trimmed.clone());
                            if let Some(out_path) = parse_output_path_line(&trimmed) {
                                register_active_output_path(&out_path);
                                if !started_files.iter().any(|p| p == &out_path) {
                                    started_files.push(out_path);
                                }
                            }
                            if let Some(saved_path) = parse_saved_path_line(&trimmed) {
                                unmark_active_output_path(&saved_path);
                                saved_files.push(saved_path);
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
                    (started_files, saved_files, job_photo_order)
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

            let (started_files, files, job_photo_order) = stdout_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let stderr_lines = stderr_handle.and_then(|h| h.join().ok()).unwrap_or_default();
            let remaining_active = take_active_output_paths();

            if AMBIENT_CANCELLED.load(Ordering::SeqCst) {
                let mut to_remove = incomplete_output_paths(&started_files, &files);
                for p in remaining_active {
                    if !files.iter().any(|done| done == &p)
                        && !to_remove.iter().any(|x| x == &p)
                    {
                        to_remove.push(p);
                    }
                }
                let _ = remove_partial_output_files(&to_remove);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_output_and_saved_paths_from_make_video_logs() {
        assert_eq!(
            parse_output_path_line("[long] Output: D:\\Out\\EP.001_16x9.mp4").as_deref(),
            Some("D:\\Out\\EP.001_16x9.mp4")
        );
        assert_eq!(
            parse_saved_path_line("[long] Done! Saved to: D:\\Out\\EP.001_16x9.mp4").as_deref(),
            Some("D:\\Out\\EP.001_16x9.mp4")
        );
        assert_eq!(parse_output_path_line("[long] Progress: 10/100"), None);
    }

    #[test]
    fn removes_only_incomplete_mp4_files_on_cancel() {
        let dir = std::env::temp_dir().join(format!(
            "soundsync-cancel-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let partial = dir.join("ep02_16x9.mp4");
        let completed = dir.join("ep01_16x9.mp4");
        std::fs::write(&partial, b"partial-bytes").unwrap();
        std::fs::write(&completed, b"done-bytes").unwrap();

        let started = vec![
            completed.to_string_lossy().into_owned(),
            partial.to_string_lossy().into_owned(),
        ];
        let finished = vec![completed.to_string_lossy().into_owned()];
        let targets = incomplete_output_paths(&started, &finished);
        assert_eq!(targets, vec![partial.to_string_lossy().into_owned()]);

        let removed = remove_partial_output_files(&targets);
        assert_eq!(removed, 1);
        assert!(!partial.exists());
        assert!(completed.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
