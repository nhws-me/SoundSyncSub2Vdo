use crate::audio;
use std::process::Command;

pub(crate) fn parse_mean_volume_db(stderr: &str) -> Option<f64> {
    for line in stderr.lines() {
        if let Some(rest) = line.split("mean_volume:").nth(1) {
            if let Some(num) = rest.trim().split_whitespace().next() {
                if let Ok(val) = num.parse::<f64>() {
                    return Some(val);
                }
            }
        }
    }
    None
}

pub(crate) fn parse_silence_ranges(stderr: &str) -> Vec<(f64, f64)> {
    let mut raw: Vec<(f64, f64)> = Vec::new();
    let mut cur_start: Option<f64> = None;

    for line in stderr.lines() {
        if let Some(rest) = line.split("silence_start:").nth(1) {
            if let Some(num) = rest.trim().split_whitespace().next() {
                if let Ok(st) = num.parse::<f64>() {
                    cur_start = Some(st);
                }
            }
        } else if let Some(rest) = line.split("silence_end:").nth(1) {
            if let Some(num) = rest
                .trim()
                .split(|c: char| c.is_whitespace() || c == '|')
                .next()
            {
                if let Ok(en) = num.parse::<f64>() {
                    if let Some(st) = cur_start.take() {
                        if en > st {
                            raw.push((st, en));
                        }
                    }
                }
            }
        }
    }

    // Merge adjacent silence spans separated by <= 0.10s (micro-breaths / clicks),
    // then keep only clear breath pauses >= 0.35s so brief intra-phrase pauses don't over-split.
    let mut merged: Vec<(f64, f64)> = Vec::new();
    for (st, en) in raw {
        if let Some(last) = merged.last_mut() {
            if st - last.1 <= 0.10 {
                last.1 = last.1.max(en);
                continue;
            }
        }
        merged.push((st, en));
    }
    merged
        .into_iter()
        .filter(|(st, en)| (en - st) >= 0.35)
        .collect()
}

pub(crate) fn detect_audio_silences(media_path: &str) -> Vec<(f64, f64)> {
    let ffmpeg = audio::resolve_bin("ffmpeg");
    let noise_db = crate::no_window(
        Command::new(&ffmpeg).args(["-i", media_path, "-af", "volumedetect", "-f", "null", "-"]),
    )
    .output()
    .ok()
    .and_then(|out| parse_mean_volume_db(&String::from_utf8_lossy(&out.stderr)))
    .map(|mean| (mean - 5.5).clamp(-40.0, -24.0))
    .unwrap_or(-32.0);

    let filter = format!("silencedetect=noise={noise_db:.1}dB:d=0.12");
    let Ok(out) = crate::no_window(
        Command::new(&ffmpeg).args(["-i", media_path, "-af", &filter, "-f", "null", "-"]),
    )
    .output()
    else {
        return Vec::new();
    };
    parse_silence_ranges(&String::from_utf8_lossy(&out.stderr))
}

pub(crate) fn plan_audio_chunks(
    total_dur: f64,
    silences: &[(f64, f64)],
    max_chunk_sec: f64,
) -> Vec<(f64, f64)> {
    if total_dur <= 0.0 {
        return Vec::new();
    }
    if total_dur <= max_chunk_sec {
        return vec![(0.0, total_dur)];
    }

    let mut chunks = Vec::new();
    let mut cur = 0.0;
    while cur < total_dur - 0.5 {
        if total_dur - cur <= max_chunk_sec {
            chunks.push((cur, total_dur));
            break;
        }
        let target = cur + max_chunk_sec;
        let search_lo = (target - 60.0).max(cur + 60.0);
        let best_split = silences
            .iter()
            .map(|(s0, s1)| (s0 + s1) * 0.5)
            .filter(|&mid| mid >= search_lo && mid <= target)
            .max_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
            .unwrap_or(target);
        chunks.push((cur, best_split));
        cur = best_split;
    }
    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mean_volume_and_merges_silences() {
        let vol_err = "[Parsed_volumedetect_0] mean_volume: -27.8 dB\n";
        assert_eq!(parse_mean_volume_db(vol_err), Some(-27.8));

        let sil_err = "\
[silencedetect] silence_start: 1.73
[silencedetect] silence_end: 3.38 | silence_duration: 1.65
[silencedetect] silence_start: 3.39
[silencedetect] silence_end: 4.09 | silence_duration: 0.70
[silencedetect] silence_start: 18.19
[silencedetect] silence_end: 18.33 | silence_duration: 0.14
";
        let merged = parse_silence_ranges(sil_err);
        assert_eq!(merged.len(), 1);
        assert!((merged[0].0 - 1.73).abs() < 1e-6);
        assert!((merged[0].1 - 4.09).abs() < 1e-6);
    }

    #[test]
    fn plans_audio_chunks_under_limit_at_silences() {
        assert_eq!(plan_audio_chunks(500.0, &[], 840.0), vec![(0.0, 500.0)]);
        let silences = vec![(810.0, 812.0), (1650.0, 1652.0)];
        let chunks = plan_audio_chunks(2000.0, &silences, 840.0);
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0], (0.0, 811.0));
        assert_eq!(chunks[1], (811.0, 1651.0));
        assert_eq!(chunks[2], (1651.0, 2000.0));
    }
}
