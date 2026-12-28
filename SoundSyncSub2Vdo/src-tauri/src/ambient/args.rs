use crate::audio;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

#[derive(serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AmbientJobSpec {
    pub mode: String,
    pub layout: String,
    pub theme: String,
    #[serde(default)]
    pub subtitle_mode: Option<String>,
    #[serde(default)]
    pub text_align: Option<String>,
    #[serde(default)]
    pub font_size: Option<u32>,
    #[serde(default)]
    pub lyrics_block_backdrop: Option<bool>,
    pub active_color: String,
    pub active_opacity: f64,
    pub inactive_color: String,
    pub inactive_opacity: f64,
    pub portrait_opacity: f64,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub intro_photo: Option<String>,
    #[serde(default)]
    pub intro_cover_mode: Option<String>,
    #[serde(default)]
    pub intro_title_pos: Option<String>,
    #[serde(default)]
    pub intro_scrim: Option<bool>,
    #[serde(default)]
    pub intro_hide_title: Option<bool>,
    #[serde(default)]
    pub intro_title_size: Option<u32>,
    #[serde(default)]
    pub intro_speaker_size: Option<u32>,
}

pub fn resolve_make_video_script(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidates = [
            res_dir.join("scripts").join("make_video.py"),
            res_dir.join("_up_").join("scripts").join("make_video.py"),
        ];
        for candidate in candidates {
            if candidate.exists() {
                return Ok(candidate);
            }
        }
    }
    let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("scripts")
        .join("make_video.py");
    if dev_candidate.exists() {
        return Ok(dev_candidate);
    }
    Err("scripts/make_video.py not found".to_string())
}

pub fn append_job_style_args(cmd: &mut Command, job: &AmbientJobSpec, font_family: &str, cycle_secs: u32) {
    cmd.args(["--mode", &job.mode])
        .args(["--layout", &job.layout])
        .args(["--theme", &job.theme])
        .args(["--font-family", font_family])
        .args(["--active-color", &job.active_color])
        .args(["--active-opacity", &format!("{:.2}", job.active_opacity)])
        .args(["--inactive-color", &job.inactive_color])
        .args(["--inactive-opacity", &format!("{:.2}", job.inactive_opacity)])
        .args(["--portrait-opacity", &format!("{:.2}", job.portrait_opacity)])
        .args(["--cycle-secs", &cycle_secs.max(5).to_string()]);

    if let Some(sub_mode) = job.subtitle_mode.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["--subtitle-mode", sub_mode]);
    }
    if let Some(align) = job.text_align.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["--text-align", align]);
    }
    if let Some(fs) = job.font_size.filter(|&v| v > 0) {
        cmd.args(["--font-size", &fs.clamp(32, 96).to_string()]);
    }
    if job.lyrics_block_backdrop == Some(true) {
        cmd.arg("--lyrics-block-backdrop");
    }
}

pub fn resolve_job_title<'a>(job: &'a AmbientJobSpec, fallback_title: &'a str) -> &'a str {
    job.title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_title.trim())
}

#[allow(clippy::too_many_arguments)]
pub fn append_intro_args(
    cmd: &mut Command,
    job: &AmbientJobSpec,
    intro_card: Option<bool>,
    intro_cue: Option<u32>,
    fallback_cover_mode: Option<&str>,
    fallback_title_pos: Option<&str>,
    fallback_scrim: Option<bool>,
    fallback_hide_title: Option<bool>,
    include_cue: bool,
) {
    if !intro_card.unwrap_or(false) {
        return;
    }
    cmd.arg("--intro-card");
    if include_cue {
        let cue = intro_cue.unwrap_or(1).clamp(1, 3);
        cmd.args(["--intro-cue", &cue.to_string()]);
    }
    let cover_mode_raw = job
        .intro_cover_mode
        .as_deref()
        .or(fallback_cover_mode)
        .map(str::trim);
    let cover_mode = match cover_mode_raw {
        Some("card") => "card",
        Some("full") => "full",
        _ => "auto",
    };
    cmd.args(["--intro-cover-mode", cover_mode]);

    let title_pos_raw = job
        .intro_title_pos
        .as_deref()
        .or(fallback_title_pos)
        .map(str::trim);
    let title_pos = match title_pos_raw {
        Some("top") => "top",
        Some("center") => "center",
        _ => "bottom",
    };
    cmd.args(["--intro-title-pos", title_pos]);

    let scrim = job.intro_scrim.or(fallback_scrim);
    if scrim == Some(false) {
        cmd.arg("--no-intro-scrim");
    }
    let hide_title = job.intro_hide_title.or(fallback_hide_title).unwrap_or(false);
    if hide_title {
        cmd.arg("--intro-hide-title");
    }
    if let Some(intro_photo) = job.intro_photo.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["--intro-photo", intro_photo]);
    }
    if let Some(title_size) = job.intro_title_size.filter(|&v| v > 0) {
        cmd.args(["--intro-title-size", &title_size.clamp(40, 180).to_string()]);
    }
    if let Some(speaker_size) = job.intro_speaker_size.filter(|&v| v > 0) {
        cmd.args([
            "--intro-speaker-size",
            &speaker_size.clamp(20, 110).to_string(),
        ]);
    }
}

pub fn prepend_ffmpeg_path(cmd: &mut Command) {
    if let Some(ff_dir) = Path::new(&audio::resolve_bin("ffmpeg")).parent() {
        if !ff_dir.as_os_str().is_empty() {
            let current_path = std::env::var_os("PATH").unwrap_or_default();
            let mut paths = std::env::split_paths(&current_path).collect::<Vec<_>>();
            paths.insert(0, ff_dir.to_path_buf());
            if let Ok(joined) = std::env::join_paths(paths) {
                cmd.env("PATH", joined);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_job() -> AmbientJobSpec {
        AmbientJobSpec {
            mode: "vertical".into(),
            layout: "blend".into(),
            theme: "procedural".into(),
            subtitle_mode: None,
            text_align: None,
            font_size: None,
            lyrics_block_backdrop: None,
            active_color: "#ffffff".into(),
            active_opacity: 0.72,
            inactive_color: "#605e60".into(),
            inactive_opacity: 0.78,
            portrait_opacity: 0.85,
            title: Some("Line 1\nLine 2".into()),
            intro_photo: Some("C:/covers/9x16.jpg".into()),
            intro_cover_mode: Some("full".into()),
            intro_title_pos: Some("top".into()),
            intro_scrim: Some(false),
            intro_hide_title: Some(true),
            intro_title_size: Some(132),
            intro_speaker_size: Some(54),
        }
    }

    #[test]
    fn resolve_job_title_prefers_job_override_and_falls_back() {
        let mut job = sample_job();
        assert_eq!(resolve_job_title(&job, "Main Title"), "Line 1\nLine 2");
        job.title = Some("   ".into());
        assert_eq!(resolve_job_title(&job, "Main Title"), "Main Title");
        job.title = None;
        assert_eq!(resolve_job_title(&job, "  Main Title  "), "Main Title");
    }

    #[test]
    fn append_intro_args_uses_per_job_overrides_and_intro_photo() {
        let job = sample_job();
        let mut cmd = Command::new("python");
        append_intro_args(
            &mut cmd,
            &job,
            Some(true),
            Some(2),
            Some("card"),
            Some("bottom"),
            Some(true),
            Some(false),
            true,
        );
        let args: Vec<String> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert!(args.contains(&"--intro-card".to_string()));
        assert!(args.windows(2).any(|w| w == ["--intro-cue", "2"]));
        assert!(args.windows(2).any(|w| w == ["--intro-cover-mode", "full"]));
        assert!(args.windows(2).any(|w| w == ["--intro-title-pos", "top"]));
        assert!(args.contains(&"--no-intro-scrim".to_string()));
        assert!(args.contains(&"--intro-hide-title".to_string()));
        assert!(args.windows(2).any(|w| w == ["--intro-photo", "C:/covers/9x16.jpg"]));
        assert!(args.windows(2).any(|w| w == ["--intro-title-size", "132"]));
        assert!(args.windows(2).any(|w| w == ["--intro-speaker-size", "54"]));
    }

    #[test]
    fn append_job_style_args_forwards_subtitle_mode_align_and_block_backdrop() {
        let mut job = sample_job();
        job.subtitle_mode = Some("lyrics-block".into());
        job.text_align = Some("right".into());
        job.font_size = Some(64);
        job.lyrics_block_backdrop = Some(true);

        let mut cmd = Command::new("python");
        append_job_style_args(&mut cmd, &job, "sarabun", 45);
        let args: Vec<String> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert!(args.windows(2).any(|w| w == ["--subtitle-mode", "lyrics-block"]));
        assert!(args.windows(2).any(|w| w == ["--text-align", "right"]));
        assert!(args.windows(2).any(|w| w == ["--font-size", "64"]));
        assert!(args.contains(&"--lyrics-block-backdrop".to_string()));
    }
}
