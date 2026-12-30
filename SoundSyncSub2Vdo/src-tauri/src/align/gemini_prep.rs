use super::silence::{detect_audio_silences, plan_audio_chunks};
use super::{TempDirGuard, ALIGN_CANCELLED};
use crate::audio;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

pub(crate) const ONEDRIVE_NOT_RUNNING_MSG: &str = "อ่านไฟล์ไม่ได้เพราะ OneDrive ยังไม่ได้เปิดหรือไฟล์ยังอยู่ในคลาวด์ กรุณาเปิด OneDrive หรือคลิกขวาที่ไฟล์แล้วเลือก \"Always keep on this device\" (โหลดไฟล์ลงเครื่องก่อน) แล้วลองใหม่อีกครั้ง";

const STALE_CACHE_MAX_AGE_SECS: u64 = 24 * 60 * 60;

pub(crate) fn is_onedrive_cloud_error(msg: &str) -> bool {
    let lower = msg.to_lowercase();
    lower.contains("winerror 362")
        || lower.contains("os error 362")
        || lower.contains("cloud file provider is not running")
        || lower.contains("the cloud file provider")
}

pub(crate) fn friendly_ffmpeg_read_error(stderr: &str) -> Option<String> {
    if is_onedrive_cloud_error(stderr) {
        return Some(ONEDRIVE_NOT_RUNNING_MSG.to_string());
    }
    let lower = stderr.to_lowercase();
    if lower.contains("error opening input")
        || lower.contains("no such file or directory")
        || lower.contains("permission denied")
        || lower.contains("invalid argument")
    {
        let last = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("ffmpeg error")
            .trim();
        return Some(format!(
            "ไม่สามารถอ่านไฟล์เสียง/วิดีโอได้ (หากไฟล์อยู่บน OneDrive กรุณาเปิด OneDrive หรือโหลดไฟล์ลงเครื่องก่อน): {last}"
        ));
    }
    None
}

fn user_home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let primary = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    #[cfg(not(windows))]
    let primary = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    primary.filter(|v| !v.is_empty()).map(PathBuf::from)
}

pub(crate) fn local_ctc_model_dir() -> Option<PathBuf> {
    user_home_dir().map(|home| {
        home.join(".cache")
            .join("huggingface")
            .join("mms-300m-1130-forced-aligner")
    })
}

pub(crate) fn ctc_model_dir_exists() -> bool {
    local_ctc_model_dir()
        .map(|p| p.is_dir())
        .unwrap_or(false)
}

/// Deterministic 64-bit FNV-1a hash so cache keys stay stable across runs.
pub(crate) fn fnv1a_64_hex(parts: &[&str]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for part in parts {
        for &b in part.as_bytes() {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub(crate) fn compute_chunk_cache_key(
    media_path: &str,
    file_size: u64,
    mtime_secs: u64,
    language: &str,
    vocabulary: &[String],
    chunk_spans: &[(f64, f64)],
) -> String {
    let size_s = file_size.to_string();
    let mtime_s = mtime_secs.to_string();
    let lang_s = language.trim().to_lowercase();
    let mut vocab_sorted: Vec<&str> = vocabulary
        .iter()
        .map(|v| v.trim())
        .filter(|v| !v.is_empty())
        .collect();
    vocab_sorted.sort_unstable();
    let vocab_s = vocab_sorted.join("|");
    let spans_s: String = chunk_spans
        .iter()
        .map(|(st, en)| format!("{st:.2}-{en:.2}"))
        .collect::<Vec<_>>()
        .join(",");
    fnv1a_64_hex(&[media_path, &size_s, &mtime_s, &lang_s, &vocab_s, &spans_s])
}

fn chunk_cache_root() -> PathBuf {
    std::env::temp_dir()
        .join("soundsyncsub2vdo")
        .join("gemini-chunk-cache")
}

pub(crate) fn purge_stale_chunk_caches() {
    let root = chunk_cache_root();
    let Ok(entries) = std::fs::read_dir(&root) else {
        return;
    };
    let cutoff = SystemTime::now()
        .checked_sub(Duration::from_secs(STALE_CACHE_MAX_AGE_SECS))
        .unwrap_or(UNIX_EPOCH);
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let modified = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(UNIX_EPOCH);
        if modified < cutoff {
            let _ = std::fs::remove_dir_all(&path);
        }
    }
}

pub(crate) fn resolve_chunk_cache_dir(
    media_path: &str,
    language: &str,
    vocabulary: &[String],
    chunk_spans: &[(f64, f64)],
) -> PathBuf {
    let (file_size, mtime_secs) = std::fs::metadata(media_path)
        .map(|m| {
            let secs = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            (m.len(), secs)
        })
        .unwrap_or((0, 0));
    let key = compute_chunk_cache_key(
        media_path,
        file_size,
        mtime_secs,
        language,
        vocabulary,
        chunk_spans,
    );
    chunk_cache_root().join(key)
}

pub(crate) struct PreparedGeminiAudio {
    pub(crate) tmp_dir: PathBuf,
    pub(crate) _guard: TempDirGuard,
    pub(crate) chunk_entries: Vec<serde_json::Value>,
    pub(crate) silences: Vec<(f64, f64)>,
    pub(crate) ctc_wav_str: String,
    pub(crate) chunk_cache_dir: PathBuf,
}

impl PreparedGeminiAudio {
    pub(crate) fn write_job_file(
        &self,
        api_key: &str,
        vocabulary: &[String],
        language: &str,
    ) -> Result<PathBuf, String> {
        let job_path = self.tmp_dir.join("job.json");
        let job_payload = serde_json::json!({
            "chunks": self.chunk_entries,
            "api_key": api_key.trim(),
            "vocabulary": vocabulary,
            "language": language.trim(),
            "silences": self.silences,
            "ctc_wav_path": self.ctc_wav_str,
            "chunk_cache_dir": self.chunk_cache_dir.to_string_lossy().into_owned(),
        });
        let job_bytes = serde_json::to_vec(&job_payload)
            .map_err(|e| format!("failed to serialize gemini job payload: {e}"))?;
        std::fs::write(&job_path, job_bytes)
            .map_err(|e| format!("failed to write gemini job payload: {e}"))?;
        Ok(job_path)
    }
}

pub(crate) fn prepare_gemini_audio(
    media_path: &str,
    vocabulary: &[String],
    language: &str,
    emit_app: Option<&AppHandle>,
) -> Result<PreparedGeminiAudio, String> {
    if ALIGN_CANCELLED.load(Ordering::SeqCst) {
        return Err("Stopped by user".to_string());
    }
    if let Some(app) = emit_app {
        let _ = app.emit("align-progress", "กำลังย่อขนาดไฟล์เสียงก่อนอัปโหลด…");
    }
    purge_stale_chunk_caches();

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_dir = std::env::temp_dir()
        .join("soundsyncsub2vdo")
        .join(format!("gemini-up-{stamp}"));
    std::fs::create_dir_all(&tmp_dir)
        .map_err(|e| format!("cannot create temp dir: {e}"))?;
    let guard = TempDirGuard(tmp_dir.clone());

    let compact_mp3 = tmp_dir.join("upload.mp3");
    let mut cmd = Command::new(audio::resolve_bin("ffmpeg"));
    crate::no_window(&mut cmd);
    let ff_out = cmd
        .args([
            "-y",
            "-i",
            media_path,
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
        let ff_err = String::from_utf8_lossy(&ff_out.stderr);
        if let Some(friendly) = friendly_ffmpeg_read_error(&ff_err) {
            return Err(friendly);
        }
        media_path.to_string()
    };

    if ALIGN_CANCELLED.load(Ordering::SeqCst) {
        return Err("Stopped by user".to_string());
    }

    let silences = detect_audio_silences(&upload_path);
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
            if ALIGN_CANCELLED.load(Ordering::SeqCst) {
                return Err("Stopped by user".to_string());
            }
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

    if ALIGN_CANCELLED.load(Ordering::SeqCst) {
        return Err("Stopped by user".to_string());
    }

    // Only spend ffmpeg time creating ctc_16k.wav when the local CTC model directory actually exists.
    let ctc_wav_str = if ctc_model_dir_exists() {
        let ctc_wav = tmp_dir.join("ctc_16k.wav");
        let mut cmd = Command::new(audio::resolve_bin("ffmpeg"));
        crate::no_window(&mut cmd);
        let wav_out = cmd
            .args([
                "-y",
                "-i",
                &upload_path,
                "-ar",
                "16000",
                "-ac",
                "1",
                "-f",
                "wav",
            ])
            .arg(&ctc_wav)
            .output();
        match wav_out {
            Ok(o) if o.status.success() && ctc_wav.exists() => {
                ctc_wav.to_string_lossy().into_owned()
            }
            _ => String::new(),
        }
    } else {
        String::new()
    };

    let chunk_cache_dir = resolve_chunk_cache_dir(media_path, language, vocabulary, &chunk_spans);
    let _ = std::fs::create_dir_all(&chunk_cache_dir);

    Ok(PreparedGeminiAudio {
        tmp_dir,
        _guard: guard,
        chunk_entries,
        silences,
        ctc_wav_str,
        chunk_cache_dir,
    })
}

pub(crate) fn clear_chunk_cache_dir(dir: &Path) {
    if dir.exists() {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_onedrive_cloud_errors() {
        assert!(is_onedrive_cloud_error(
            "[WinError 362] The cloud file provider is not running"
        ));
        assert!(is_onedrive_cloud_error("os error 362"));
        assert!(!is_onedrive_cloud_error("503 Service Unavailable"));
    }

    #[test]
    fn maps_ffmpeg_unreadable_input_to_thai_message() {
        let onedrive = friendly_ffmpeg_read_error(
            "Error opening input: The cloud file provider is not running",
        );
        assert_eq!(onedrive.as_deref(), Some(ONEDRIVE_NOT_RUNNING_MSG));

        let missing = friendly_ffmpeg_read_error(
            "C:\\OneDrive\\foo.mp3: No such file or directory",
        );
        assert!(missing.unwrap().contains("OneDrive"));
    }

    #[test]
    fn chunk_cache_key_is_deterministic_and_sensitive_to_inputs() {
        let spans = vec![(0.0, 840.0), (840.0, 1600.0)];
        let vocab_a = vec!["Alpha".to_string(), "Beta".to_string()];
        let vocab_b = vec!["Beta".to_string(), "Alpha".to_string()];
        let k1 = compute_chunk_cache_key("a.mp3", 1024, 500, "th", &vocab_a, &spans);
        let k2 = compute_chunk_cache_key("a.mp3", 1024, 500, "TH ", &vocab_b, &spans);
        let k3 = compute_chunk_cache_key("a.mp3", 1025, 500, "th", &vocab_a, &spans);
        let k4 = compute_chunk_cache_key("b.mp3", 1024, 500, "th", &vocab_a, &spans);
        assert_eq!(k1, k2);
        assert_ne!(k1, k3);
        assert_ne!(k1, k4);
        assert_eq!(k1.len(), 16);
    }
}
