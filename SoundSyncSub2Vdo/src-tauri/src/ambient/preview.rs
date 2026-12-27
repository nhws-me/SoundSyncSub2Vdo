use super::args::{
    append_intro_args, append_job_style_args, resolve_job_title, resolve_make_video_script,
    AmbientJobSpec,
};
use super::TempDirGuard;
use base64::Engine;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

fn sanitize_cover_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
                || (c as u32) < 0x20
            {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        "output".to_string()
    } else {
        trimmed.to_string()
    }
}

fn mode_to_ratio_suffix(mode: &str) -> &str {
    match mode.trim() {
        "long" => "16x9",
        "short" => "1x1",
        "vertical" => "9x16",
        other => other,
    }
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

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn export_ambient_cover(
    app: AppHandle,
    python_path: String,
    photo_path: String,
    out_dir: String,
    out_name: String,
    jobs: Vec<AmbientJobSpec>,
    font_family: String,
    title: String,
    speaker: String,
    cycle_secs: u32,
    intro_card: Option<bool>,
) -> Result<Vec<String>, String> {
    if jobs.is_empty() {
        return Err("No aspect ratio selected".to_string());
    }
    if out_dir.trim().is_empty() {
        return Err("No output folder selected".to_string());
    }
    let script_path = resolve_make_video_script(&app)?;
    let py = if python_path.trim().is_empty() {
        "python".to_string()
    } else {
        python_path.trim().to_string()
    };

    tokio::task::spawn_blocking(move || {
        let out_dir_path = PathBuf::from(out_dir.trim());
        std::fs::create_dir_all(&out_dir_path)
            .map_err(|e| format!("cannot create output dir: {e}"))?;
        let stem = sanitize_cover_stem(&out_name);
        let mut saved_files = Vec::with_capacity(jobs.len());

        for job in &jobs {
            let effective_photo = if !photo_path.trim().is_empty() {
                photo_path.trim().to_string()
            } else {
                job.intro_photo
                    .as_deref()
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string()
            };
            if effective_photo.is_empty() {
                return Err("No photo selected for cover export".to_string());
            }

            let ratio_suffix = mode_to_ratio_suffix(&job.mode);
            let out_jpg = out_dir_path.join(format!("{stem}_cover_{ratio_suffix}.jpg"));

            let mut cmd = Command::new(&py);
            crate::no_window(&mut cmd);
            cmd.arg(&script_path)
                .args(["--photo", &effective_photo])
                .args(["--preview-frame", &out_jpg.to_string_lossy()]);
            append_job_style_args(&mut cmd, job, &font_family, cycle_secs);

            let effective_title = resolve_job_title(job, &title);
            if !effective_title.is_empty() {
                cmd.args(["--title", effective_title]);
            }
            if !speaker.trim().is_empty() {
                cmd.args(["--speaker", speaker.trim()]);
            }
            append_intro_args(&mut cmd, job, intro_card, None, None, None, None, None, false);

            cmd.env("PYTHONUNBUFFERED", "1")
                .env("PYTHONUTF8", "1")
                .env("PYTHONIOENCODING", "utf-8");

            let out = cmd
                .output()
                .map_err(|e| format!("cannot launch {py}: {e}"))?;
            if !out.status.success() {
                return Err(format!(
                    "export cover ({ratio_suffix}) failed: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
            saved_files.push(out_jpg.to_string_lossy().into_owned());
        }

        Ok(saved_files)
    })
    .await
    .map_err(|e| format!("export cover task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_cover_stem_strips_illegal_chars() {
        assert_eq!(sanitize_cover_stem("EP01: Test/Name?"), "EP01_ Test_Name_");
        assert_eq!(sanitize_cover_stem("   ...  "), "output");
    }

    #[test]
    fn mode_to_ratio_suffix_maps_all_modes() {
        assert_eq!(mode_to_ratio_suffix("long"), "16x9");
        assert_eq!(mode_to_ratio_suffix("short"), "1x1");
        assert_eq!(mode_to_ratio_suffix("vertical"), "9x16");
    }
}
