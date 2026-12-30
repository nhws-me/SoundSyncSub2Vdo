mod ctc;
mod env;
mod gemini_prep;
mod gemini_transcribe;
mod progress;
mod silence;
mod uv_setup;
mod whisper;

use crate::audio;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub use ctc::*;
pub use env::*;
pub use gemini_transcribe::*;
pub use whisper::*;

pub(crate) const HTTP_TIMEOUT: Duration = Duration::from_secs(900);
pub(crate) static ALIGN_CANCELLED: AtomicBool = AtomicBool::new(false);
static MANAGED_ENV_ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Register the app data directory at boot so `resolve_python` and the
/// all-in-one `uv` setup know where the managed venv and `uv` binary live.
pub fn init_env_dir(app: &AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = MANAGED_ENV_ROOT.set(dir);
    }
}

pub(crate) fn managed_env_root() -> Option<PathBuf> {
    MANAGED_ENV_ROOT.get().cloned()
}

pub(crate) fn managed_venv_dir_from(root: &Path) -> PathBuf {
    root.join("align-venv")
}

pub(crate) fn managed_venv_python_from(root: &Path) -> PathBuf {
    let venv = managed_venv_dir_from(root);
    if cfg!(windows) {
        venv.join("Scripts").join("python.exe")
    } else {
        venv.join("bin").join("python")
    }
}

pub(crate) fn managed_venv_python() -> Option<PathBuf> {
    managed_env_root().map(|root| managed_venv_python_from(&root))
}

pub(crate) fn is_default_python_spec(python_path: &str) -> bool {
    let trimmed = python_path.trim();
    trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("python")
        || trimmed.eq_ignore_ascii_case("python3")
        || trimmed.eq_ignore_ascii_case("python.exe")
}

pub(crate) fn resolve_python_with_managed(
    python_path: &str,
    managed_py: Option<&Path>,
) -> String {
    let trimmed = python_path.trim();
    if is_default_python_spec(trimmed) {
        if let Some(mp) = managed_py {
            if mp.is_file() {
                return mp.to_string_lossy().into_owned();
            }
        }
        return if trimmed.is_empty() {
            "python".to_string()
        } else {
            trimmed.to_string()
        };
    }
    trimmed.to_string()
}

#[tauri::command]
pub fn cancel_alignment() {
    ALIGN_CANCELLED.store(true, Ordering::SeqCst);
}

pub(crate) async fn wait_for_alignment_cancel() {
    loop {
        if ALIGN_CANCELLED.load(Ordering::SeqCst) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

pub(crate) fn resolve_python(python_path: &str) -> String {
    let managed = managed_venv_python();
    resolve_python_with_managed(python_path, managed.as_deref())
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

pub(crate) struct TempDirGuard(pub(crate) PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub(crate) fn extract_wav_16k(media_path: &str) -> Result<(TempDirGuard, PathBuf, f64), String> {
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
