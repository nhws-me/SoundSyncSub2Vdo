use super::silence::{detect_audio_silences, plan_audio_chunks};
use super::{resolve_python, TempDirGuard, WhisperOutput, ALIGN_CANCELLED};
use crate::audio;
use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const GEMINI_TRANSCRIBE_SCRIPT: &str = include_str!("gemini_transcribe_script.py");

const ONEDRIVE_NOT_RUNNING_MSG: &str = "อ่านไฟล์ไม่ได้เพราะ OneDrive ยังไม่ได้เปิดหรือไฟล์ยังอยู่ในคลาวด์ กรุณาเปิด OneDrive หรือคลิกขวาที่ไฟล์แล้วเลือก \"Always keep on this device\" (โหลดไฟล์ลงเครื่องก่อน) แล้วลองใหม่อีกครั้ง";

fn is_onedrive_cloud_error(msg: &str) -> bool {
    let lower = msg.to_lowercase();
    lower.contains("winerror 362")
        || lower.contains("os error 362")
        || lower.contains("cloud file provider is not running")
        || lower.contains("the cloud file provider")
}

fn friendly_ffmpeg_read_error(stderr: &str) -> Option<String> {
    if is_onedrive_cloud_error(stderr) {
        return Some(ONEDRIVE_NOT_RUNNING_MSG.to_string());
    }
    let lower = stderr.to_lowercase();
    if lower.contains("error opening input")
        || lower.contains("no such file or directory")
        || lower.contains("permission denied")
        || lower.contains("invalid argument")
    {
        let last = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("ffmpeg error").trim();
        return Some(format!(
            "ไม่สามารถอ่านไฟล์เสียง/วิดีโอได้ (หากไฟล์อยู่บน OneDrive กรุณาเปิด OneDrive หรือโหลดไฟล์ลงเครื่องก่อน): {last}"
        ));
    }
    None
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
    let py = resolve_python(&python_path);
    super::uv_setup::ensure_google_genai(&app, &py).await?;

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
            let ff_err = String::from_utf8_lossy(&ff_out.stderr);
            if let Some(friendly) = friendly_ffmpeg_read_error(&ff_err) {
                return Err(friendly);
            }
            media_path.clone()
        };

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
        let ctc_wav_str = match wav_out {
            Ok(o) if o.status.success() && ctc_wav.exists() => {
                ctc_wav.to_string_lossy().into_owned()
            }
            _ => String::new(),
        };

        let script_path = tmp_dir.join("gemini_transcribe_script.py");
        std::fs::write(&script_path, GEMINI_TRANSCRIBE_SCRIPT)
            .map_err(|e| format!("failed to write gemini_transcribe_script.py: {e}"))?;
        let job_path = tmp_dir.join("job.json");
        let job_payload = serde_json::json!({
            "chunks": chunk_entries,
            "api_key": api_key.trim(),
            "vocabulary": vocabulary,
            "language": language.trim(),
            "silences": silences,
            "ctc_wav_path": ctc_wav_str,
        });
        let job_bytes = serde_json::to_vec(&job_payload)
            .map_err(|e| format!("failed to serialize gemini job payload: {e}"))?;
        std::fs::write(&job_path, job_bytes)
            .map_err(|e| format!("failed to write gemini job payload: {e}"))?;

        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let mut child = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .arg(&script_path)
            .arg(&job_path)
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
            let joined = err_lines.join(" | ");
            if is_onedrive_cloud_error(&joined) {
                return Err(ONEDRIVE_NOT_RUNNING_MSG.to_string());
            }
            return Err(format!("gemini-transcribe-1 failed: {joined}"));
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
}
