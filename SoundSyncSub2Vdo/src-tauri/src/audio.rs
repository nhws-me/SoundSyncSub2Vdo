use futures_util::StreamExt;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const WINDOWS_FFMPEG_ZIP_URL: &str =
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";

static MANAGED_BIN_DIR: OnceLock<PathBuf> = OnceLock::new();
static FFMPEG_DOWNLOADING: AtomicBool = AtomicBool::new(false);

struct DownloadFlagGuard;
impl Drop for DownloadFlagGuard {
    fn drop(&mut self) {
        FFMPEG_DOWNLOADING.store(false, Ordering::SeqCst);
    }
}

/// Register the app-managed sidecar directory (`<app_data_dir>/bin`) at boot
/// so every synchronous `resolve_bin` caller automatically discovers downloaded
/// `ffmpeg`/`ffprobe` binaries.
pub fn init_ffmpeg_dir(app: &AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = MANAGED_BIN_DIR.set(dir.join("bin"));
    }
}

pub fn managed_bin_dir() -> Option<PathBuf> {
    MANAGED_BIN_DIR.get().cloned()
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub available: bool,
    pub version: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_available: bool,
    pub source: String,
    pub can_auto_download: bool,
    pub managed_dir: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegDownloadProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<f64>,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChunkInfo {
    pub path: String,
    pub start_sec: f64,
    pub duration_sec: f64,
}

fn resolve_bin_with_source(name: &str) -> (String, &'static str) {
    let exe_ext = if cfg!(windows) { ".exe" } else { "" };
    let file = format!("{name}{exe_ext}");

    // 1. Explicit override via environment variable.
    if let Ok(dir) = std::env::var("SRT_FFMPEG_DIR") {
        let candidate = PathBuf::from(dir).join(&file);
        if candidate.exists() {
            return (candidate.to_string_lossy().into_owned(), "env");
        }
    }

    // 2. App-managed first-run sidecar directory (`<app_data_dir>/bin`).
    if let Some(dir) = managed_bin_dir() {
        let candidate = dir.join(&file);
        if candidate.exists() {
            return (candidate.to_string_lossy().into_owned(), "managed");
        }
    }

    // 3. Next to the running executable (legacy bundled sidecar or portable drop-in).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join(&file);
            if candidate.exists() {
                return (candidate.to_string_lossy().into_owned(), "bundled");
            }
        }
    }

    // 4. Common system install locations (GUI apps on macOS don't inherit shell PATH).
    let mut candidates = vec![
        format!("/opt/homebrew/bin/{name}"),
        format!("/usr/local/bin/{name}"),
        format!("/usr/bin/{name}"),
    ];
    if cfg!(windows) {
        candidates.push(format!("C:\\ffmpeg\\bin\\{file}"));
        candidates.push(format!("C:\\Program Files\\ffmpeg\\bin\\{file}"));
    }
    for c in &candidates {
        if Path::new(c).exists() {
            return (c.clone(), "system");
        }
    }

    // 5. Fallback to bare name so PATH-installed system binaries are used seamlessly.
    (name.to_string(), "system")
}

/// Locate `ffmpeg`/`ffprobe`, preferring an explicit override, then our
/// first-run managed sidecar directory, then a bundled copy beside the
/// executable, and finally a system installation on PATH.
pub fn resolve_bin(name: &str) -> String {
    resolve_bin_with_source(name).0
}

fn probe_binary_version(bin: &str) -> Option<String> {
    let mut cmd = Command::new(bin);
    crate::no_window(&mut cmd);
    let out = cmd.arg("-version").output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .next()
            .unwrap_or("ffmpeg")
            .trim()
            .to_string(),
    )
}

pub fn probe_ffmpeg_status() -> FfmpegStatus {
    let (ffmpeg_path, ffmpeg_source) = resolve_bin_with_source("ffmpeg");
    let (ffprobe_path, _) = resolve_bin_with_source("ffprobe");
    let ffmpeg_ver = probe_binary_version(&ffmpeg_path);
    let ffprobe_ok = probe_binary_version(&ffprobe_path).is_some();
    let available = ffmpeg_ver.is_some() && ffprobe_ok;

    FfmpegStatus {
        available,
        version: ffmpeg_ver,
        ffmpeg_path: available.then_some(ffmpeg_path),
        ffprobe_available: ffprobe_ok,
        source: if available {
            ffmpeg_source.to_string()
        } else {
            "missing".to_string()
        },
        can_auto_download: cfg!(target_os = "windows"),
        managed_dir: managed_bin_dir().map(|p| p.to_string_lossy().into_owned()),
    }
}

fn emit_ffmpeg_progress(
    app: &AppHandle,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: Option<f64>,
    message: impl Into<String>,
) {
    let _ = app.emit(
        "ffmpeg-download-progress",
        FfmpegDownloadProgress {
            stage: stage.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            message: message.into(),
        },
    );
}

fn replace_file(tmp: &Path, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        std::fs::remove_file(dest)
            .map_err(|e| format!("cannot replace {}: {e}", dest.display()))?;
    }
    std::fs::rename(tmp, dest)
        .map_err(|e| format!("cannot finalize {}: {e}", dest.display()))
}

/// Extract `ffmpeg.exe` and `ffprobe.exe` from a downloaded BtbN zip archive
/// into `target_dir` using temporary files + atomic rename.
pub fn extract_ffmpeg_binaries(zip_path: &Path, target_dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(target_dir)
        .map_err(|e| format!("cannot create bin dir {}: {e}", target_dir.display()))?;
    let file = std::fs::File::open(zip_path)
        .map_err(|e| format!("cannot open downloaded archive: {e}"))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("invalid ffmpeg zip archive: {e}"))?;

    let mut found_ffmpeg = false;
    let mut found_ffprobe = false;
    let ffmpeg_tmp = target_dir.join("ffmpeg.exe.tmp");
    let ffprobe_tmp = target_dir.join("ffprobe.exe.tmp");

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("cannot read archive entry: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let file_name = entry
            .name()
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        let tmp_dest = match file_name.as_str() {
            "ffmpeg.exe" => {
                found_ffmpeg = true;
                &ffmpeg_tmp
            }
            "ffprobe.exe" => {
                found_ffprobe = true;
                &ffprobe_tmp
            }
            _ => continue,
        };

        let mut out = std::fs::File::create(tmp_dest)
            .map_err(|e| format!("cannot create {}: {e}", tmp_dest.display()))?;
        std::io::copy(&mut entry, &mut out)
            .map_err(|e| format!("failed to extract {file_name}: {e}"))?;
        out.flush()
            .map_err(|e| format!("failed to flush {file_name}: {e}"))?;
    }

    if !found_ffmpeg || !found_ffprobe {
        let _ = std::fs::remove_file(&ffmpeg_tmp);
        let _ = std::fs::remove_file(&ffprobe_tmp);
        return Err("downloaded archive is missing ffmpeg.exe or ffprobe.exe".to_string());
    }

    replace_file(&ffmpeg_tmp, &target_dir.join("ffmpeg.exe"))?;
    replace_file(&ffprobe_tmp, &target_dir.join("ffprobe.exe"))?;
    Ok(())
}

#[tauri::command]
pub async fn check_ffmpeg_status() -> Result<FfmpegStatus, String> {
    tokio::task::spawn_blocking(probe_ffmpeg_status)
        .await
        .map_err(|e| format!("ffmpeg check task failed: {e}"))
}

#[tauri::command]
pub async fn download_ffmpeg_sidecar(app: AppHandle) -> Result<FfmpegStatus, String> {
    if !cfg!(target_os = "windows") {
        return Err("Automatic FFmpeg download is only supported on Windows".to_string());
    }
    if FFMPEG_DOWNLOADING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("FFmpeg download is already in progress".to_string());
    }
    let _guard = DownloadFlagGuard;

    let target_dir = managed_bin_dir()
        .or_else(|| app.path().app_data_dir().ok().map(|d| d.join("bin")))
        .ok_or_else(|| "cannot resolve app data directory for ffmpeg".to_string())?;
    let _ = MANAGED_BIN_DIR.set(target_dir.clone());
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("cannot create {}: {e}", target_dir.display()))?;

    emit_ffmpeg_progress(&app, "connecting", 0, None, None, "Connecting to FFmpeg download server…");
    emit_log(&app, "Downloading FFmpeg sidecar (first-run setup)…");

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(1800))
        .user_agent("SoundSyncSub2Vdo-Updater")
        .build()
        .map_err(|e| format!("cannot create HTTP client: {e}"))?;

    let resp = client
        .get(WINDOWS_FFMPEG_ZIP_URL)
        .send()
        .await
        .map_err(|e| format!("network error downloading FFmpeg: {e}"))?
        .error_for_status()
        .map_err(|e| format!("FFmpeg download server returned error: {e}"))?;

    let total_bytes = resp.content_length();
    let part_path = target_dir.join("ffmpeg-sidecar.zip.part");
    let _ = std::fs::remove_file(&part_path);

    let download_result: Result<u64, String> = async {
        let mut out = std::io::BufWriter::new(
            std::fs::File::create(&part_path)
                .map_err(|e| format!("cannot create temp zip: {e}"))?,
        );
        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| format!("download interrupted: {e}"))?;
            out.write_all(&bytes)
                .map_err(|e| format!("failed to write downloaded bytes: {e}"))?;
            downloaded += bytes.len() as u64;

            if last_emit.elapsed() >= Duration::from_millis(120) {
                let pct = total_bytes.and_then(|tot| {
                    if tot > 0 {
                        Some(((downloaded as f64 / tot as f64) * 100.0).clamp(0.0, 100.0))
                    } else {
                        None
                    }
                });
                emit_ffmpeg_progress(
                    &app,
                    "downloading",
                    downloaded,
                    total_bytes,
                    pct,
                    "Downloading FFmpeg…",
                );
                last_emit = Instant::now();
            }
        }
        out.flush().map_err(|e| format!("failed to flush zip file: {e}"))?;
        Ok(downloaded)
    }
    .await;

    let downloaded = match download_result {
        Ok(bytes) => bytes,
        Err(err) => {
            let _ = std::fs::remove_file(&part_path);
            emit_ffmpeg_progress(&app, "error", 0, total_bytes, None, err.clone());
            return Err(err);
        }
    };

    emit_ffmpeg_progress(
        &app,
        "extracting",
        downloaded,
        total_bytes.or(Some(downloaded)),
        Some(100.0),
        "Extracting ffmpeg.exe and ffprobe.exe…",
    );
    emit_log(&app, "Extracting FFmpeg binaries…");

    let zip_clone = part_path.clone();
    let dir_clone = target_dir.clone();
    let extract_res =
        tokio::task::spawn_blocking(move || extract_ffmpeg_binaries(&zip_clone, &dir_clone))
            .await
            .map_err(|e| format!("extract task failed: {e}"))?;

    let _ = std::fs::remove_file(&part_path);

    if let Err(err) = extract_res {
        emit_ffmpeg_progress(&app, "error", downloaded, total_bytes, None, err.clone());
        return Err(err);
    }

    emit_ffmpeg_progress(
        &app,
        "verifying",
        downloaded,
        total_bytes.or(Some(downloaded)),
        Some(100.0),
        "Verifying FFmpeg installation…",
    );

    let status = tokio::task::spawn_blocking(probe_ffmpeg_status)
        .await
        .map_err(|e| format!("verify task failed: {e}"))?;

    if !status.available {
        let err = "FFmpeg was extracted but failed verification".to_string();
        emit_ffmpeg_progress(&app, "error", downloaded, total_bytes, None, err.clone());
        return Err(err);
    }

    emit_ffmpeg_progress(
        &app,
        "done",
        downloaded,
        total_bytes.or(Some(downloaded)),
        Some(100.0),
        status
            .version
            .clone()
            .unwrap_or_else(|| "FFmpeg ready".to_string()),
    );
    emit_log(
        &app,
        &format!(
            "FFmpeg installed: {}",
            status.version.as_deref().unwrap_or("OK")
        ),
    );
    Ok(status)
}

fn emit_log(app: &AppHandle, message: &str) {
    let _ = app.emit("process-log", message.to_string());
}

pub fn ffprobe_duration(path: &str) -> Result<f64, String> {
    let mut cmd = Command::new(resolve_bin("ffprobe"));
    crate::no_window(&mut cmd);
    let out = cmd
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ])
        .output()
        .map_err(|e| format!("failed to run ffprobe: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "ffprobe error: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<f64>()
        .map_err(|e| format!("cannot parse media duration: {e}"))
}

#[tauri::command]
pub fn check_ffmpeg() -> Result<String, String> {
    let (bin, _) = resolve_bin_with_source("ffmpeg");
    probe_binary_version(&bin).ok_or_else(|| {
        "ffmpeg not found — install it first (macOS: `brew install ffmpeg`)".to_string()
    })
}

/// Waveform envelope for the player, one value per bucket in the range 0..1.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Waveform {
    pub peaks: Vec<f32>,
    pub duration_sec: f64,
}

/// Sample rate the envelope is decoded at — far below audible, but 2 kHz still
/// puts ~130 samples in the shortest bucket we produce.
const PEAK_SAMPLE_RATE: u32 = 2000;

/// Which bucket a sample index belongs to, clamped to the last bucket so a
/// stream that runs longer than `ffprobe` predicted cannot go out of range.
fn bucket_of(sample: u64, total: u64, buckets: usize) -> usize {
    if total == 0 || buckets == 0 {
        return 0;
    }
    ((sample * buckets as u64) / total).min(buckets as u64 - 1) as usize
}

/// Decode the audio track with ffmpeg and fold it into a peak envelope.
///
/// The webview cannot do this itself: wavesurfer decodes with the browser's
/// `decodeAudioData`, which rejects most video containers (mkv, avi, opus in
/// webm), leaving the waveform empty. ffmpeg reads all of them.
#[tauri::command]
pub fn waveform_peaks(
    app: AppHandle,
    input_path: String,
    buckets: u32,
) -> Result<Waveform, String> {
    let wave = decode_peaks(&input_path, buckets, |m| emit_log(&app, m))?;
    emit_log(&app, "Waveform ready");
    Ok(wave)
}

/// The body of `waveform_peaks`, free of the Tauri handle so it can be tested.
pub fn decode_peaks(
    input_path: &str,
    buckets: u32,
    log: impl Fn(&str),
) -> Result<Waveform, String> {
    use std::io::Read;

    let buckets = buckets.clamp(200, 40_000) as usize;
    let duration_sec = ffprobe_duration(input_path)?;
    log(&format!(
        "Reading waveform ({duration_sec:.1}s, {buckets} buckets)…"
    ));

    let mut cmd = Command::new(resolve_bin("ffmpeg"));
    crate::no_window(&mut cmd);
    let mut child = cmd
        .args([
            "-hide_banner",
            "-v",
            "error",
            "-i",
            input_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            &PEAK_SAMPLE_RATE.to_string(),
            "-f",
            "f32le",
            "-",
        ])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to run ffmpeg: {e}"))?;

    let mut stdout = child.stdout.take().expect("stdout piped above");
    let total_samples = (duration_sec * PEAK_SAMPLE_RATE as f64).max(1.0) as u64;
    let mut peaks = vec![0f32; buckets];
    // Read the raw stream rather than collecting it: an hour of audio is tens of
    // megabytes, and only the running maximum per bucket is ever needed.
    let mut buf = [0u8; 16 * 1024];
    let mut carry: Vec<u8> = Vec::with_capacity(4);
    let mut index: u64 = 0;

    loop {
        let read = stdout
            .read(&mut buf)
            .map_err(|e| format!("cannot read ffmpeg output: {e}"))?;
        if read == 0 {
            break;
        }
        carry.extend_from_slice(&buf[..read]);
        let usable = carry.len() - carry.len() % 4;
        for frame in carry[..usable].chunks_exact(4) {
            let value = f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]).abs();
            let bucket = bucket_of(index, total_samples, buckets);
            if value > peaks[bucket] {
                peaks[bucket] = value;
            }
            index += 1;
        }
        carry.drain(..usable);
    }

    let status = child
        .wait()
        .map_err(|e| format!("ffmpeg did not exit cleanly: {e}"))?;
    if !status.success() || index == 0 {
        let mut stderr = String::new();
        if let Some(mut pipe) = child.stderr.take() {
            let _ = pipe.read_to_string(&mut stderr);
        }
        let tail: Vec<&str> = stderr.lines().rev().take(3).collect();
        return Err(format!(
            "no audio track to draw: {}",
            tail.into_iter().rev().collect::<Vec<_>>().join(" | ")
        ));
    }

    Ok(Waveform {
        peaks,
        duration_sec,
    })
}

/// Extract the audio track as mono 16 kHz WAV and split it into fixed-length chunks.
#[tauri::command]
pub fn extract_audio_chunks(
    app: AppHandle,
    input_path: String,
    chunk_secs: u32,
) -> Result<Vec<ChunkInfo>, String> {
    let chunk_secs = chunk_secs.clamp(30, 1800);
    let total = ffprobe_duration(&input_path)?;
    emit_log(&app, &format!("Media duration: {total:.1}s"));

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let dir: PathBuf = std::env::temp_dir().join("soundsyncsub2vdo").join(stamp.to_string());
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create temp dir: {e}"))?;

    emit_log(
        &app,
        &format!("Extracting audio → mono 16 kHz WAV, {chunk_secs}s chunks (ffmpeg)…"),
    );
    let pattern = dir.join("chunk-%04d.wav");
    let mut cmd = Command::new(resolve_bin("ffmpeg"));
    crate::no_window(&mut cmd);
    let out = cmd
        .args([
            "-hide_banner",
            "-y",
            "-i",
            &input_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "segment",
            "-segment_time",
            &chunk_secs.to_string(),
            "-reset_timestamps",
            "1",
        ])
        .arg(&pattern)
        .output()
        .map_err(|e| format!("failed to run ffmpeg: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let tail: Vec<&str> = stderr.lines().rev().take(4).collect();
        return Err(format!(
            "ffmpeg failed: {}",
            tail.into_iter().rev().collect::<Vec<_>>().join(" | ")
        ));
    }

    let mut paths: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "wav"))
        .collect();
    paths.sort();
    if paths.is_empty() {
        return Err("ffmpeg produced no audio chunks (no audio track?)".to_string());
    }

    let mut chunks = Vec::with_capacity(paths.len());
    for (i, p) in paths.iter().enumerate() {
        let path_str = p.to_string_lossy().to_string();
        let duration_sec = ffprobe_duration(&path_str)?;
        let start_sec = i as f64 * chunk_secs as f64;
        emit_log(
            &app,
            &format!(
                "Chunk {}/{}: {:.1}s → {:.1}s",
                i + 1,
                paths.len(),
                start_sec,
                start_sec + duration_sec
            ),
        );
        chunks.push(ChunkInfo {
            path: path_str,
            start_sec,
            duration_sec,
        });
    }
    Ok(chunks)
}

/// Remove the temporary directory holding a run's WAV chunks.
/// Only deletes directories directly inside `<temp_dir>/soundsyncsub2vdo` so arbitrary
/// paths can never be removed.
#[tauri::command]
pub fn cleanup_chunk_dir(chunk_paths: Vec<String>) -> Result<(), String> {
    let base = std::env::temp_dir().join("soundsyncsub2vdo");
    let Some(first) = chunk_paths.first() else {
        return Ok(());
    };
    let Some(parent) = Path::new(first).parent() else {
        return Ok(());
    };
    if parent.parent() != Some(base.as_path()) {
        return Ok(());
    }
    if parent.exists() {
        std::fs::remove_dir_all(parent).map_err(|e| format!("cannot remove temp chunks: {e}"))?;
    }
    Ok(())
}

/// Purge any leftover `<temp_dir>/soundsyncsub2vdo/*` chunk directories from previous runs.
pub fn purge_old_temp_chunks() {
    let base = std::env::temp_dir().join("soundsyncsub2vdo");
    let Ok(entries) = std::fs::read_dir(&base) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{bucket_of, extract_ffmpeg_binaries};
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn spreads_samples_evenly_across_buckets() {
        assert_eq!(bucket_of(0, 100, 10), 0);
        assert_eq!(bucket_of(9, 100, 10), 0);
        assert_eq!(bucket_of(10, 100, 10), 1);
        assert_eq!(bucket_of(99, 100, 10), 9);
    }

    #[test]
    fn clamps_a_stream_longer_than_ffprobe_predicted() {
        assert_eq!(bucket_of(250, 100, 10), 9);
    }

    #[test]
    fn survives_degenerate_input() {
        assert_eq!(bucket_of(5, 0, 10), 0);
        assert_eq!(bucket_of(5, 100, 0), 0);
    }

    fn temp_test_dir(tag: &str) -> std::path::PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("srt-audio-test-{tag}-{stamp}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn extracts_only_ffmpeg_and_ffprobe_from_archive() {
        let dir = temp_test_dir("extract-ok");
        let zip_path = dir.join("sample.zip");
        {
            let f = std::fs::File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("ffmpeg-master/bin/ffmpeg.exe", opts).unwrap();
            zw.write_all(b"fake-ffmpeg-binary").unwrap();
            zw.start_file("ffmpeg-master/bin/ffprobe.exe", opts).unwrap();
            zw.write_all(b"fake-ffprobe-binary").unwrap();
            zw.start_file("ffmpeg-master/bin/ffplay.exe", opts).unwrap();
            zw.write_all(b"ignored-ffplay").unwrap();
            zw.finish().unwrap();
        }

        let out_dir = dir.join("bin");
        extract_ffmpeg_binaries(&zip_path, &out_dir).unwrap();
        assert_eq!(
            std::fs::read(out_dir.join("ffmpeg.exe")).unwrap(),
            b"fake-ffmpeg-binary"
        );
        assert_eq!(
            std::fs::read(out_dir.join("ffprobe.exe")).unwrap(),
            b"fake-ffprobe-binary"
        );
        assert!(!out_dir.join("ffplay.exe").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn errors_when_archive_misses_ffprobe() {
        let dir = temp_test_dir("extract-missing");
        let zip_path = dir.join("bad.zip");
        {
            let f = std::fs::File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("ffmpeg-master/bin/ffmpeg.exe", opts).unwrap();
            zw.write_all(b"only-ffmpeg").unwrap();
            zw.finish().unwrap();
        }

        let out_dir = dir.join("bin");
        let err = extract_ffmpeg_binaries(&zip_path, &out_dir).unwrap_err();
        assert!(err.contains("missing ffmpeg.exe or ffprobe.exe"));
        assert!(!out_dir.join("ffmpeg.exe").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
