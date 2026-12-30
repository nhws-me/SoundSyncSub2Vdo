use super::gemini_prep::{
    clear_chunk_cache_dir, fnv1a_64_hex, is_onedrive_cloud_error, prepare_gemini_audio,
    PreparedGeminiAudio, ONEDRIVE_NOT_RUNNING_MSG,
};
use super::{resolve_python, TempDirGuard, WhisperOutput, ALIGN_CANCELLED};
use serde::Deserialize;
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::Ordering;
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const GEMINI_TRANSCRIBE_SCRIPT: &str = include_str!("gemini_transcribe_script.py");
const WORKER_RESULT_PREFIX: &str = "__GEMINI_WORKER_RESULT__";

#[derive(Deserialize)]
struct WorkerResponse {
    ok: bool,
    result: Option<WhisperOutput>,
    error: Option<String>,
}

struct PersistentGeminiWorker {
    py: String,
    _script_guard: TempDirGuard,
    child: Child,
    stdin: BufWriter<ChildStdin>,
    stdout_rx: mpsc::Receiver<String>,
    active_app: Arc<Mutex<Option<AppHandle>>>,
    err_lines: Arc<Mutex<Vec<String>>>,
}

impl PersistentGeminiWorker {
    fn spawn(py: &str, app: AppHandle) -> Result<Self, String> {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir()
            .join("soundsyncsub2vdo")
            .join(format!("gemini-worker-{stamp}"));
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("cannot create worker temp dir: {e}"))?;
        let script_guard = TempDirGuard(dir.clone());
        let script_path = dir.join("gemini_transcribe_script.py");
        std::fs::write(&script_path, GEMINI_TRANSCRIBE_SCRIPT)
            .map_err(|e| format!("failed to write worker script: {e}"))?;

        let mut cmd = Command::new(py);
        crate::no_window(&mut cmd);
        let mut child = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .arg(&script_path)
            .arg("--worker")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot launch gemini worker {py}: {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "gemini worker stdin was not captured".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "gemini worker stdout was not captured".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "gemini worker stderr was not captured".to_string())?;

        let (tx, rx) = mpsc::channel::<String>();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });

        let active_app = Arc::new(Mutex::new(Some(app)));
        let err_lines = Arc::new(Mutex::new(Vec::<String>::new()));
        let app_ref = Arc::clone(&active_app);
        let err_ref = Arc::clone(&err_lines);
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let trimmed = line.trim().to_string();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(guard) = app_ref.lock() {
                    if let Some(a) = guard.as_ref() {
                        let _ = a.emit("align-progress", trimmed.clone());
                    }
                }
                if let Ok(mut buf) = err_ref.lock() {
                    buf.push(trimmed);
                }
            }
        });

        Ok(Self {
            py: py.to_string(),
            _script_guard: script_guard,
            child,
            stdin: BufWriter::new(stdin),
            stdout_rx: rx,
            active_app,
            err_lines,
        })
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn run_job(&mut self, app: &AppHandle, job_path: &std::path::Path) -> Result<WhisperOutput, String> {
        if let Ok(mut guard) = self.active_app.lock() {
            *guard = Some(app.clone());
        }
        if let Ok(mut buf) = self.err_lines.lock() {
            buf.clear();
        }
        let req = serde_json::json!({
            "job_path": job_path.to_string_lossy().into_owned(),
        });
        let req_line = format!("{req}\n");
        self.stdin
            .write_all(req_line.as_bytes())
            .and_then(|_| self.stdin.flush())
            .map_err(|e| format!("failed to send job to gemini worker: {e}"))?;

        loop {
            if ALIGN_CANCELLED.load(Ordering::SeqCst) {
                self.kill_now();
                return Err("Stopped by user".to_string());
            }
            match self.stdout_rx.recv_timeout(Duration::from_millis(150)) {
                Ok(line) => {
                    let Some(payload) = line.strip_prefix(WORKER_RESULT_PREFIX) else {
                        continue;
                    };
                    let resp: WorkerResponse = serde_json::from_str(payload)
                        .map_err(|e| format!("failed to parse gemini worker JSON: {e}"))?;
                    if resp.ok {
                        return resp
                            .result
                            .ok_or_else(|| "gemini worker returned empty result".to_string());
                    }
                    let err_msg = resp.error.unwrap_or_else(|| "unknown error".to_string());
                    if is_onedrive_cloud_error(&err_msg) {
                        return Err(ONEDRIVE_NOT_RUNNING_MSG.to_string());
                    }
                    return Err(format!("gemini-transcribe-1 failed: {err_msg}"));
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if !self.is_alive() {
                        let joined = self.take_err_lines().join(" | ");
                        if is_onedrive_cloud_error(&joined) {
                            return Err(ONEDRIVE_NOT_RUNNING_MSG.to_string());
                        }
                        return Err(format!("gemini worker exited unexpectedly: {joined}"));
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    let joined = self.take_err_lines().join(" | ");
                    if is_onedrive_cloud_error(&joined) {
                        return Err(ONEDRIVE_NOT_RUNNING_MSG.to_string());
                    }
                    return Err(format!("gemini worker disconnected: {joined}"));
                }
            }
        }
    }

    fn take_err_lines(&self) -> Vec<String> {
        self.err_lines
            .lock()
            .map(|mut buf| std::mem::take(&mut *buf))
            .unwrap_or_default()
    }

    fn shutdown(mut self) {
        if let Ok(mut guard) = self.active_app.lock() {
            *guard = None;
        }
        let _ = self.stdin.write_all(b"{\"cmd\":\"shutdown\"}\n");
        let _ = self.stdin.flush();
        for _ in 0..10 {
            if !self.is_alive() {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        self.kill_now();
    }

    fn kill_now(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct PrefetchSlot {
    key: String,
    handle: thread::JoinHandle<Result<PreparedGeminiAudio, String>>,
}

static WORKER_STATE: OnceLock<Mutex<Option<PersistentGeminiWorker>>> = OnceLock::new();
static PREFETCH_STATE: OnceLock<Mutex<Option<PrefetchSlot>>> = OnceLock::new();

fn worker_mutex() -> &'static Mutex<Option<PersistentGeminiWorker>> {
    WORKER_STATE.get_or_init(|| Mutex::new(None))
}

fn prefetch_mutex() -> &'static Mutex<Option<PrefetchSlot>> {
    PREFETCH_STATE.get_or_init(|| Mutex::new(None))
}

fn prefetch_key(media_path: &str, language: &str, vocabulary: &[String]) -> String {
    let lang = language.trim().to_lowercase();
    let vocab = vocabulary.join("|");
    fnv1a_64_hex(&[media_path, &lang, &vocab])
}

fn take_prefetched_or_prepare(
    media_path: &str,
    vocabulary: &[String],
    language: &str,
    app: &AppHandle,
) -> Result<PreparedGeminiAudio, String> {
    let key = prefetch_key(media_path, language, vocabulary);
    let matching_slot = prefetch_mutex()
        .lock()
        .ok()
        .and_then(|mut guard| {
            if guard.as_ref().map(|s| s.key.as_str()) == Some(key.as_str()) {
                guard.take()
            } else {
                None
            }
        });

    if let Some(slot) = matching_slot {
        let _ = app.emit("align-progress", "กำลังเตรียมไฟล์เสียง…");
        if let Ok(Ok(prepared)) = slot.handle.join() {
            if ALIGN_CANCELLED.load(Ordering::SeqCst) {
                return Err("Stopped by user".to_string());
            }
            let _ = app.emit("align-progress", "เตรียมไฟล์เสียงล่วงหน้าเสร็จแล้ว");
            return Ok(prepared);
        }
    }

    prepare_gemini_audio(media_path, vocabulary, language, Some(app))
}

fn start_next_prefetch(next_media_path: Option<String>, vocabulary: Vec<String>, language: String) {
    let Some(next_path) = next_media_path.filter(|p| !p.trim().is_empty()) else {
        return;
    };
    if ALIGN_CANCELLED.load(Ordering::SeqCst) {
        return;
    }
    let key = prefetch_key(&next_path, &language, &vocabulary);
    if let Ok(mut guard) = prefetch_mutex().lock() {
        if guard.as_ref().map(|s| s.key.as_str()) == Some(key.as_str()) {
            return;
        }
        let handle = thread::spawn(move || {
            prepare_gemini_audio(&next_path, &vocabulary, &language, None)
        });
        *guard = Some(PrefetchSlot { key, handle });
    }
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
        let prepared = prepare_gemini_audio(&media_path, &vocabulary, &language, Some(&app))?;
        let script_path = prepared.tmp_dir.join("gemini_transcribe_script.py");
        std::fs::write(&script_path, GEMINI_TRANSCRIBE_SCRIPT)
            .map_err(|e| format!("failed to write gemini_transcribe_script.py: {e}"))?;
        let job_path = prepared.write_job_file(&api_key, &vocabulary, &language)?;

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
        clear_chunk_cache_dir(&prepared.chunk_cache_dir);
        Ok(parsed)
    })
    .await
    .map_err(|e| format!("gemini-transcribe-1 task failed: {e}"))?
}

#[tauri::command]
pub async fn gemini_transcribe_batch_run(
    app: AppHandle,
    media_path: String,
    next_media_path: Option<String>,
    python_path: String,
    api_key: String,
    vocabulary: Vec<String>,
    language: String,
) -> Result<WhisperOutput, String> {
    ALIGN_CANCELLED.store(false, Ordering::SeqCst);
    let py = resolve_python(&python_path);
    super::uv_setup::ensure_google_genai(&app, &py).await?;

    tokio::task::spawn_blocking(move || {
        let prepared = take_prefetched_or_prepare(&media_path, &vocabulary, &language, &app)?;
        let job_path = prepared.write_job_file(&api_key, &vocabulary, &language)?;

        // Overlap local ffmpeg prep for File N+1 while File N runs sequentially on the Gemini API.
        start_next_prefetch(next_media_path, vocabulary.clone(), language.clone());

        let mut guard = worker_mutex()
            .lock()
            .map_err(|_| "gemini worker mutex poisoned".to_string())?;
        let needs_spawn = match guard.as_mut() {
            Some(w) => w.py != py || !w.is_alive(),
            None => true,
        };
        if needs_spawn {
            if let Some(old) = guard.take() {
                old.shutdown();
            }
            *guard = Some(PersistentGeminiWorker::spawn(&py, app.clone())?);
        }

        let worker = guard
            .as_mut()
            .ok_or_else(|| "gemini worker unavailable".to_string())?;
        let res = worker.run_job(&app, &job_path);
        match res {
            Ok(parsed) => {
                clear_chunk_cache_dir(&prepared.chunk_cache_dir);
                Ok(parsed)
            }
            Err(err) => {
                if ALIGN_CANCELLED.load(Ordering::SeqCst) || !worker.is_alive() {
                    guard.take();
                }
                Err(err)
            }
        }
    })
    .await
    .map_err(|e| format!("gemini-transcribe-1 batch task failed: {e}"))?
}

#[tauri::command]
pub async fn gemini_transcribe_batch_stop() -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        if let Ok(mut guard) = worker_mutex().lock() {
            if let Some(worker) = guard.take() {
                worker.shutdown();
            }
        }
        let leftover = prefetch_mutex().lock().ok().and_then(|mut g| g.take());
        if let Some(slot) = leftover {
            // Join in a detached thread so any PreparedGeminiAudio TempDirGuard cleans up cleanly.
            thread::spawn(move || {
                let _ = slot.handle.join();
            });
        }
    })
    .await
    .map_err(|e| format!("gemini batch stop failed: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefetch_key_distinguishes_media_and_language() {
        let vocab = vec!["Dhamma".to_string()];
        let k1 = prefetch_key("C:\\a.mp3", "th", &vocab);
        let k2 = prefetch_key("C:\\a.mp3", "TH ", &vocab);
        let k3 = prefetch_key("C:\\b.mp3", "th", &vocab);
        assert_eq!(k1, k2);
        assert_ne!(k1, k3);
    }

    #[test]
    fn parses_worker_result_prefix_payload() {
        let raw = format!(
            "{WORKER_RESULT_PREFIX}{{\"ok\":true,\"result\":{{\"language\":\"th-TH\",\"durationSec\":1.2,\"segments\":[],\"words\":[]}}}}"
        );
        let payload = raw.strip_prefix(WORKER_RESULT_PREFIX).expect("prefix");
        let resp: WorkerResponse = serde_json::from_str(payload).expect("valid json");
        assert!(resp.ok);
        let out = resp.result.expect("result");
        assert_eq!(out.language.as_deref(), Some("th-TH"));
        assert!((out.duration_sec - 1.2).abs() < 1e-6);
    }
}
