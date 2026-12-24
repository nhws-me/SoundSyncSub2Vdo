use serde::Serialize;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::thread;
use tauri::{AppHandle, Emitter, Manager};

static YOUTUBE_UPLOAD_PID: AtomicU32 = AtomicU32::new(0);
static YOUTUBE_UPLOAD_CANCELLED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn youtube_cancel_upload() {
    YOUTUBE_UPLOAD_CANCELLED.store(true, Ordering::SeqCst);
    let pid = YOUTUBE_UPLOAD_PID.swap(0, Ordering::SeqCst);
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeAuthStatus {
    pub connected: bool,
    pub channel_title: String,
    pub channel_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeUploadResult {
    pub video_id: String,
    pub url: String,
    pub thumbnail_applied: bool,
    pub thumbnail_warning: Option<String>,
    pub playlist_added: bool,
    pub playlist_warning: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubePlaylist {
    pub id: String,
    pub title: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeUploadProgress {
    pub pct: u32,
    pub label: String,
}

fn token_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("cannot resolve app data dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create app data dir: {e}"))?;
    Ok(dir.join("youtube_token.json"))
}

fn resolve_python(python_path: &str) -> String {
    if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    }
}

const PY_HTTP_HELPER: &str = r#"
import http.client as _http_client, ssl as _ssl, sys as _sys, time as _time, urllib.error as _urllib_error, urllib.request as _urllib_request

def _make_ssl_ctx(tls_max_12=False):
    ctx = _ssl.create_default_context()
    if hasattr(_ssl, "OP_IGNORE_UNEXPECTED_EOF"):
        ctx.options |= _ssl.OP_IGNORE_UNEXPECTED_EOF
    if tls_max_12 and hasattr(_ssl, "TLSVersion"):
        ctx.maximum_version = _ssl.TLSVersion.TLSv1_2
    return ctx

def _is_retryable_net_err(exc):
    return isinstance(
        exc,
        (_ssl.SSLError, _urllib_error.URLError, _http_client.HTTPException, ConnectionError, TimeoutError, OSError),
    )

def _urlopen_retry(req, timeout=30, attempts=4, progress_pct=None, on_retry_label=None):
    last_err = None
    for i in range(1, attempts + 1):
        # First 2 attempts use default TLS; later attempts fall back to TLS 1.2
        # to avoid handshake UNEXPECTED_EOF_WHILE_READING with proxies/ISPs/AV SSL inspection.
        ctx = _make_ssl_ctx(tls_max_12=(i >= 3))
        try:
            return _urllib_request.urlopen(req, timeout=timeout, context=ctx)
        except _urllib_error.HTTPError as he:
            if he.code in (429, 500, 502, 503, 504) and i < attempts:
                last_err = he
            else:
                raise
        except Exception as exc:
            if _is_retryable_net_err(exc) and i < attempts:
                last_err = exc
            else:
                if _is_retryable_net_err(exc):
                    msg = str(exc)
                    if "UNEXPECTED_EOF_WHILE_READING" in msg or isinstance(exc, _ssl.SSLError):
                        raise RuntimeError(
                            f"เชื่อมต่อ SSL/TLS ไปยัง Google/YouTube ไม่สำเร็จหลังลองซ้ำ {attempts} ครั้ง "
                            f"(อาจเกิดจากเน็ตสะดุด, VPN/Proxy หรือ Antivirus/Firewall ตัดการเชื่อมต่อ TLS): {exc}"
                        )
                    raise RuntimeError(
                        f"เชื่อมต่อเครือข่ายไปยัง Google/YouTube ไม่สำเร็จหลังลองซ้ำ {attempts} ครั้ง: {exc}"
                    )
                raise
        if progress_pct is not None:
            mode = " (TLS 1.2)" if (i + 1) >= 3 else ""
            label = on_retry_label or "การเชื่อมต่อสะดุด"
            _sys.stderr.write(f"PROGRESS|{progress_pct}|{label} — กำลังลองใหม่ {i + 1}/{attempts}{mode}…\n")
            _sys.stderr.flush()
        _time.sleep(min(8, 2 ** (i - 1)))
    if last_err is not None:
        raise last_err
"#;

fn with_py_http_helper(script: &str) -> String {
    format!("{PY_HTTP_HELPER}\n{script}")
}

#[tauri::command]
pub async fn youtube_auth_status(app: AppHandle) -> Result<YouTubeAuthStatus, String> {
    let path = token_file_path(&app)?;
    if !path.exists() {
        return Ok(YouTubeAuthStatus {
            connected: false,
            channel_title: String::new(),
            channel_id: String::new(),
        });
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("read token failed: {e}"))?;
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
    let has_refresh = v
        .get("refresh_token")
        .and_then(|x| x.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    Ok(YouTubeAuthStatus {
        connected: has_refresh,
        channel_title: v
            .get("channel_title")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        channel_id: v
            .get("channel_id")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
    })
}

#[tauri::command]
pub async fn youtube_auth_logout(app: AppHandle) -> Result<(), String> {
    let path = token_file_path(&app)?;
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("remove token failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn youtube_auth_start(
    app: AppHandle,
    python_path: String,
    client_id: String,
    client_secret: String,
) -> Result<YouTubeAuthStatus, String> {
    if client_id.trim().is_empty() || client_secret.trim().is_empty() {
        return Err("กรุณากรอก Google OAuth Client ID และ Client Secret ก่อนเชื่อมต่อ".to_string());
    }
    let token_path = token_file_path(&app)?;
    let py = resolve_python(&python_path);
    let token_str = token_path.to_string_lossy().into_owned();
    let cid = client_id.trim().to_string();
    let csec = client_secret.trim().to_string();

    tokio::task::spawn_blocking(move || {
        YOUTUBE_UPLOAD_CANCELLED.store(false, Ordering::SeqCst);
        let script = r#"
import http.server, json, os, sys, threading, urllib.parse, urllib.request, webbrowser

token_path, client_id, client_secret = sys.argv[1:4]

auth_code = None
auth_error = None
done_evt = threading.Event()

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass
    def do_GET(self):
        global auth_code, auth_error
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        if "code" in q:
            auth_code = q["code"][0]
            body = "<html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>เชื่อมต่อ YouTube สำเร็จแล้ว</h2><p>คุณสามารถปิดหน้าต่างนี้และกลับไปที่โปรแกรม SoundSyncSub2Vdo ได้เลยครับ</p></body></html>".encode("utf-8")
        else:
            auth_error = q.get("error", ["cancelled"])[0]
            body = f"<html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>เชื่อมต่อไม่สำเร็จ ({auth_error})</h2></body></html>".encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        done_evt.set()

srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
port = srv.server_address[1]
redirect_uri = f"http://127.0.0.1:{port}"
t = threading.Thread(target=srv.serve_forever, daemon=True)
t.start()

params = urllib.parse.urlencode({
    "client_id": client_id,
    "redirect_uri": redirect_uri,
    "response_type": "code",
    "scope": "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube",
    "access_type": "offline",
    "prompt": "consent",
})
webbrowser.open(f"https://accounts.google.com/o/oauth2/v2/auth?{params}")

if not done_evt.wait(timeout=180):
    srv.shutdown()
    raise RuntimeError("หมดเวลารอการยืนยันตัวตนจากเบราว์เซอร์ (3 นาที)")
srv.shutdown()

if auth_error or not auth_code:
    raise RuntimeError(f"ไม่ได้รับอนุญาตจาก Google ({auth_error or 'cancelled'})")

token_data = urllib.parse.urlencode({
    "code": auth_code,
    "client_id": client_id,
    "client_secret": client_secret,
    "redirect_uri": redirect_uri,
    "grant_type": "authorization_code",
}).encode("utf-8")

req = urllib.request.Request("https://oauth2.googleapis.com/token", data=token_data, method="POST")
with _urlopen_retry(req, timeout=30) as resp:
    tok = json.loads(resp.read().decode("utf-8"))

if "refresh_token" not in tok:
    raise RuntimeError("Google ไม่ได้ส่ง refresh_token กลับมา กรุณาลองกดยืนยันสิทธิ์ใหม่อีกครั้ง")

channel_title = ""
channel_id = ""
try:
    ch_req = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        headers={"Authorization": f"Bearer {tok['access_token']}"},
    )
    with _urlopen_retry(ch_req, timeout=20, attempts=3) as ch_resp:
        ch_json = json.loads(ch_resp.read().decode("utf-8"))
        items = ch_json.get("items") or []
        if items:
            channel_id = items[0].get("id", "")
            channel_title = (items[0].get("snippet") or {}).get("title", "")
except Exception:
    pass

saved = {
    "client_id": client_id,
    "client_secret": client_secret,
    "refresh_token": tok["refresh_token"],
    "access_token": tok.get("access_token", ""),
    "channel_title": channel_title,
    "channel_id": channel_id,
}
with open(token_path, "w", encoding="utf-8") as f:
    json.dump(saved, f, ensure_ascii=False, indent=2)

print(json.dumps({
    "connected": True,
    "channelTitle": channel_title,
    "channelId": channel_id,
}, ensure_ascii=True), flush=True)
"#;
        let script = with_py_http_helper(script);
        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let out = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args(["-c", &script, &token_str, &cid, &csec])
            .output()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;

        if !out.status.success() {
            return Err(format!(
                "เชื่อมต่อ YouTube ไม่สำเร็จ: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let line = stdout.lines().last().unwrap_or("").trim();
        serde_json::from_str::<serde_json::Value>(line)
            .ok()
            .map(|v| YouTubeAuthStatus {
                connected: v.get("connected").and_then(|x| x.as_bool()).unwrap_or(false),
                channel_title: v
                    .get("channelTitle")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string(),
                channel_id: v
                    .get("channelId")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string(),
            })
            .ok_or_else(|| format!("unexpected auth output: {line}"))
    })
    .await
    .map_err(|e| format!("youtube auth task failed: {e}"))?
}

#[tauri::command]
pub async fn youtube_list_playlists(
    app: AppHandle,
    python_path: String,
) -> Result<Vec<YouTubePlaylist>, String> {
    let token_path = token_file_path(&app)?;
    if !token_path.exists() {
        return Ok(Vec::new());
    }
    let py = resolve_python(&python_path);
    let token_str = token_path.to_string_lossy().into_owned();

    tokio::task::spawn_blocking(move || {
        YOUTUBE_UPLOAD_CANCELLED.store(false, Ordering::SeqCst);
        let script = r#"
import json, sys, urllib.parse, urllib.request

token_path = sys.argv[1]
with open(token_path, "r", encoding="utf-8") as f:
    tok = json.load(f)

refresh_data = urllib.parse.urlencode({
    "client_id": tok["client_id"],
    "client_secret": tok["client_secret"],
    "refresh_token": tok["refresh_token"],
    "grant_type": "refresh_token",
}).encode("utf-8")
req = urllib.request.Request(
    "https://oauth2.googleapis.com/token",
    data=refresh_data,
    method="POST",
    headers={"Content-Type": "application/x-www-form-urlencoded"},
)
with _urlopen_retry(req, timeout=25) as resp:
    access_token = json.loads(resp.read().decode("utf-8"))["access_token"]

pl_req = urllib.request.Request(
    "https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50",
    headers={"Authorization": f"Bearer {access_token}"},
)
with _urlopen_retry(pl_req, timeout=25) as pl_resp:
    data = json.loads(pl_resp.read().decode("utf-8"))

items = []
for it in data.get("items") or []:
    pid = it.get("id", "")
    title = (it.get("snippet") or {}).get("title", "")
    if pid and title:
        items.append({"id": pid, "title": title})

print(json.dumps(items, ensure_ascii=True), flush=True)
"#;
        let script = with_py_http_helper(script);
        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let out = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args(["-c", &script, &token_str])
            .output()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let line = stdout.lines().last().unwrap_or("[]").trim();
        let arr: Vec<serde_json::Value> = serde_json::from_str(line).unwrap_or_default();
        Ok(arr
            .into_iter()
            .filter_map(|v| {
                let id = v.get("id")?.as_str()?.to_string();
                let title = v.get("title")?.as_str()?.to_string();
                Some(YouTubePlaylist { id, title })
            })
            .collect())
    })
    .await
    .map_err(|e| format!("youtube list playlists failed: {e}"))?
}

#[tauri::command]
pub async fn youtube_upload_video(
    app: AppHandle,
    python_path: String,
    video_path: String,
    title: String,
    description: String,
    tags: Vec<String>,
    privacy_status: String,
    category_id: Option<String>,
    default_language: Option<String>,
    made_for_kids: Option<bool>,
    auto_thumbnail: Option<bool>,
    playlist_id: Option<String>,
    publish_at: Option<String>,
) -> Result<YouTubeUploadResult, String> {
    let token_path = token_file_path(&app)?;
    if !token_path.exists() {
        return Err("ยังไม่ได้เชื่อมต่อบัญชี YouTube — กรุณาไปที่ตั้งค่า (⚙) → เชื่อมต่อบัญชี เพื่อเชื่อมต่อก่อน".to_string());
    }
    if !std::path::Path::new(&video_path).exists() {
        return Err(format!("ไม่พบไฟล์วิดีโอ: {video_path}"));
    }

    let py = resolve_python(&python_path);
    let token_str = token_path.to_string_lossy().into_owned();
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    let privacy = match privacy_status.trim() {
        "public" | "unlisted" | "private" => privacy_status.trim().to_string(),
        _ => "private".to_string(),
    };
    let cat_id = category_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("22")
        .to_string();
    let lang = default_language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("th")
        .to_string();
    let for_kids = if made_for_kids.unwrap_or(false) { "1" } else { "0" }.to_string();
    let auto_thumb = if auto_thumbnail.unwrap_or(true) { "1" } else { "0" }.to_string();
    let ffmpeg_bin = crate::audio::resolve_bin("ffmpeg");
    let pl_id = playlist_id.unwrap_or_default().trim().to_string();
    let pub_at = publish_at.unwrap_or_default().trim().to_string();

    tokio::task::spawn_blocking(move || {
        YOUTUBE_UPLOAD_CANCELLED.store(false, Ordering::SeqCst);
        let script = r#"
import json, os, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request

token_path, video_path, title, description, tags_json, privacy, cat_id, lang, for_kids, auto_thumb, ffmpeg_bin, pl_id, pub_at = sys.argv[1:14]
with open(token_path, "r", encoding="utf-8") as f:
    tok = json.load(f)

refresh_data = urllib.parse.urlencode({
    "client_id": tok["client_id"],
    "client_secret": tok["client_secret"],
    "refresh_token": tok["refresh_token"],
    "grant_type": "refresh_token",
}).encode("utf-8")
req = urllib.request.Request(
    "https://oauth2.googleapis.com/token",
    data=refresh_data,
    method="POST",
    headers={"Content-Type": "application/x-www-form-urlencoded"},
)
try:
    with _urlopen_retry(req, timeout=30, attempts=4, progress_pct=0, on_retry_label="รีเฟรชสิทธิ์ YouTube สะดุด") as resp:
        refreshed = json.loads(resp.read().decode("utf-8"))
except urllib.error.HTTPError as he:
    err_txt = he.read().decode("utf-8", errors="replace")
    if he.code in (400, 401):
        raise RuntimeError(
            f"สิทธิ์เชื่อมต่อ YouTube หมดอายุหรือ Client ID/Secret ไม่ตรง ({he.code}) — กรุณาไปที่ ตั้งค่า → ตั้งค่าขั้นสูง กด 'ยกเลิกการเชื่อมต่อ' แล้ว 'เชื่อมต่อบัญชี YouTube' ใหม่อีกครั้ง ({err_txt})"
        )
    raise RuntimeError(f"รีเฟรช Token ไม่สำเร็จ ({he.code}): {err_txt}")
access_token = refreshed["access_token"]

file_size = os.path.getsize(video_path)
meta = {
    "snippet": {
        "title": title[:100],
        "description": description[:5000],
        "tags": [t.strip() for t in json.loads(tags_json) if t.strip()],
        "categoryId": cat_id or "22",
        "defaultLanguage": lang or "th",
        "defaultAudioLanguage": lang or "th",
    },
    "status": {
        "privacyStatus": "private" if pub_at else privacy,
        "selfDeclaredMadeForKids": for_kids == "1",
        **({"publishAt": pub_at} if pub_at else {}),
    },
}
meta_bytes = json.dumps(meta, ensure_ascii=False).encode("utf-8")

init_req = urllib.request.Request(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    data=meta_bytes,
    method="POST",
    headers={
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": str(file_size),
        "X-Upload-Content-Type": "video/mp4",
    },
)
with _urlopen_retry(init_req, timeout=30, attempts=4, progress_pct=1, on_retry_label="เริ่มอัปโหลด YouTube สะดุด") as init_resp:
    upload_url = init_resp.headers.get("Location")
if not upload_url:
    raise RuntimeError("ไม่ได้รับ Upload URL จาก YouTube")

chunk_size = 2 * 1024 * 1024
sent = 0
video_id = ""
with open(video_path, "rb") as vf:
    while sent < file_size:
        buf = vf.read(chunk_size)
        if not buf:
            break
        end_byte = sent + len(buf) - 1
        put_req = urllib.request.Request(
            upload_url,
            data=buf,
            method="PUT",
            headers={
                "Content-Length": str(len(buf)),
                "Content-Range": f"bytes {sent}-{end_byte}/{file_size}",
                "Content-Type": "video/mp4",
            },
        )
        try:
            cur_pct = min(99, int((sent / max(1, file_size)) * 100))
            with _urlopen_retry(put_req, timeout=120, attempts=4, progress_pct=cur_pct, on_retry_label="อัปโหลดช่วงข้อมูลสะดุด") as put_resp:
                body = json.loads(put_resp.read().decode("utf-8"))
                video_id = body.get("id", "")
                sent = file_size
                pct = 100
                sys.stderr.write(f"PROGRESS|{pct}|อัปโหลดสำเร็จ 100%\n")
                sys.stderr.flush()
        except urllib.error.HTTPError as he:
            if he.code == 308:
                sent += len(buf)
                pct = min(99, int((sent / file_size) * 100))
                sys.stderr.write(f"PROGRESS|{pct}|กำลังอัปโหลด {pct}% ({sent // (1024*1024)}/{max(1, file_size // (1024*1024))} MB)\n")
                sys.stderr.flush()
            else:
                err_body = he.read().decode("utf-8", errors="replace")
                raise RuntimeError(f"YouTube API HTTP {he.code}: {err_body}")

if not video_id:
    raise RuntimeError("อัปโหลดจบแล้วแต่ไม่ได้รับ Video ID จาก YouTube")

thumb_applied = False
thumb_warning = None
if auto_thumb == "1":
    sys.stderr.write("PROGRESS|99|กำลังสร้างและอัปโหลดภาพปก (Thumbnail)…\n")
    sys.stderr.flush()
    tmp_jpg = None
    try:
        fd, tmp_jpg = tempfile.mkstemp(prefix="yt_thumb_", suffix=".jpg")
        os.close(fd)
        for qv in ("3", "8"):
            proc = subprocess.run(
                [
                    ffmpeg_bin or "ffmpeg",
                    "-y",
                    "-i",
                    video_path,
                    "-vframes",
                    "1",
                    "-q:v",
                    qv,
                    "-vf",
                    "scale='min(1280,iw)':-2",
                    tmp_jpg,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=30,
            )
            if proc.returncode == 0 and os.path.exists(tmp_jpg) and os.path.getsize(tmp_jpg) <= 2 * 1024 * 1024:
                break
        if os.path.exists(tmp_jpg) and os.path.getsize(tmp_jpg) > 0:
            with open(tmp_jpg, "rb") as tf:
                thumb_bytes = tf.read()
            if len(thumb_bytes) <= 2 * 1024 * 1024:
                t_req = urllib.request.Request(
                    f"https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={urllib.parse.quote(video_id)}&uploadType=media",
                    data=thumb_bytes,
                    method="POST",
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "Content-Type": "image/jpeg",
                        "Content-Length": str(len(thumb_bytes)),
                    },
                )
                with _urlopen_retry(t_req, timeout=45, attempts=3, progress_pct=99, on_retry_label="อัปโหลดภาพปกสะดุด"):
                    thumb_applied = True
            else:
                thumb_warning = "ขนาดภาพปกเกิน 2 MB — ข้ามการตั้งภาพปกอัตโนมัติ"
        else:
            thumb_warning = "ดึงเฟรมแรกด้วย FFmpeg ไม่สำเร็จ — ข้ามการตั้งภาพปกอัตโนมัติ"
    except urllib.error.HTTPError as te:
        if te.code == 403:
            thumb_warning = "ช่อง YouTube ยังไม่ได้ยืนยันเบอร์โทรสำหรับภาพปกแบบกำหนดเอง — ข้ามการตั้งภาพปกอย่างปลอดภัย"
        else:
            thumb_warning = f"ตั้งภาพปกไม่สำเร็จ (HTTP {te.code})"
    except Exception as te:
        thumb_warning = f"ตั้งภาพปกไม่สำเร็จ: {te}"
    finally:
        if tmp_jpg and os.path.exists(tmp_jpg):
            try:
                os.remove(tmp_jpg)
            except Exception:
                pass

playlist_added = False
playlist_warning = None
if pl_id:
    try:
        pl_body = json.dumps({
            "snippet": {
                "playlistId": pl_id,
                "resourceId": {
                    "kind": "youtube#video",
                    "videoId": video_id,
                },
            }
        }).encode("utf-8")
        pl_req = urllib.request.Request(
            "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet",
            data=pl_body,
            method="POST",
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json; charset=UTF-8",
            },
        )
        with _urlopen_retry(pl_req, timeout=30, attempts=3, progress_pct=99, on_retry_label="เพิ่มเข้า Playlist สะดุด"):
            playlist_added = True
    except urllib.error.HTTPError as pe:
        if pe.code == 403:
            playlist_warning = "สิทธิ์เชื่อมต่อเดิมยังไม่รองรับการเพิ่มเข้า Playlist — กรุณากดยกเลิกแล้วเชื่อมต่อบัญชี YouTube ใหม่"
        else:
            playlist_warning = f"เพิ่มเข้า Playlist ไม่สำเร็จ (HTTP {pe.code})"
    except Exception as pe:
        playlist_warning = f"เพิ่มเข้า Playlist ไม่สำเร็จ: {pe}"

print(json.dumps({
    "videoId": video_id,
    "url": f"https://youtu.be/{video_id}",
    "thumbnailApplied": thumb_applied,
    "thumbnailWarning": thumb_warning,
    "playlistAdded": playlist_added,
    "playlistWarning": playlist_warning,
}, ensure_ascii=True), flush=True)
"#;
        let script = with_py_http_helper(script);
        let mut cmd = Command::new(&py);
        crate::no_window(&mut cmd);
        let mut child = cmd
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .args([
                "-c",
                &script,
                &token_str,
                &video_path,
                &title,
                &description,
                &tags_json,
                &privacy,
                &cat_id,
                &lang,
                &for_kids,
                &auto_thumb,
                &ffmpeg_bin,
                &pl_id,
                &pub_at,
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot launch {py}: {e}"))?;
        YOUTUBE_UPLOAD_PID.store(child.id(), Ordering::SeqCst);

        let stdout = child.stdout.take().ok_or("missing stdout")?;
        let out_handle = thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = BufReader::new(stdout).read_to_end(&mut buf);
            buf
        });

        let stderr_handle = child.stderr.take().map(|err| {
            let app_clone = app.clone();
            thread::spawn(move || {
                let mut lines = Vec::new();
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    let trimmed = line.trim().to_string();
                    if let Some(rest) = trimmed.strip_prefix("PROGRESS|") {
                        let mut parts = rest.splitn(2, '|');
                        let pct = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
                        let label = parts.next().unwrap_or("").to_string();
                        let _ = app_clone.emit(
                            "youtube-upload-progress",
                            YouTubeUploadProgress { pct, label },
                        );
                    } else if !trimmed.is_empty() {
                        lines.push(trimmed);
                    }
                }
                lines
            })
        });

        let status = child.wait().map_err(|e| format!("wait failed: {e}"))?;
        YOUTUBE_UPLOAD_PID.store(0, Ordering::SeqCst);
        let out_bytes = out_handle.join().unwrap_or_default();
        let err_lines = stderr_handle.map(|h| h.join().unwrap_or_default()).unwrap_or_default();
        if YOUTUBE_UPLOAD_CANCELLED.load(Ordering::SeqCst) {
            return Err("ยกเลิกการอัปโหลด YouTube แล้ว".to_string());
        }
        if !status.success() {
            return Err(format!("อัปโหลด YouTube ไม่สำเร็จ: {}", err_lines.join(" | ")));
        }
        let stdout_str = String::from_utf8_lossy(&out_bytes);
        let line = stdout_str.lines().last().unwrap_or("").trim();
        let v: serde_json::Value = serde_json::from_str(line)
            .map_err(|e| format!("parse upload result failed: {e} ({line})"))?;
        Ok(YouTubeUploadResult {
            video_id: v.get("videoId").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            url: v.get("url").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            thumbnail_applied: v
                .get("thumbnailApplied")
                .and_then(|x| x.as_bool())
                .unwrap_or(false),
            thumbnail_warning: v
                .get("thumbnailWarning")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()),
            playlist_added: v
                .get("playlistAdded")
                .and_then(|x| x.as_bool())
                .unwrap_or(false),
            playlist_warning: v
                .get("playlistWarning")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()),
        })
    })
    .await
    .map_err(|e| format!("youtube upload task failed: {e}"))?
}
