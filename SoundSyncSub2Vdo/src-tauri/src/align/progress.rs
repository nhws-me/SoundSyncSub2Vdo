//! Plain-language 5-step progress and error formatting helpers for the
//! automated AI/alignment environment setup (`uv`, Python 3.12, PyTorch,
//! supporting libraries, and MMS-300M model).

pub(crate) fn format_step(step: u8, title: &str, detail: &str) -> String {
    if detail.trim().is_empty() {
        format!("ขั้นที่ {step}/5 · {title}")
    } else {
        format!("ขั้นที่ {step}/5 · {title} — {detail}")
    }
}

pub(crate) fn classify_install_substate(raw_line: &str) -> &'static str {
    let lower = raw_line.to_ascii_lowercase();
    if lower.contains("download")
        || lower.contains("fetching")
        || raw_line.contains("กำลังดาวน์โหลด")
    {
        "กำลังดาวน์โหลด…"
    } else if lower.contains("extract")
        || lower.contains("unpack")
        || raw_line.contains("กำลังแตกไฟล์")
    {
        "กำลังแตกไฟล์…"
    } else if lower.contains("install")
        || lower.contains("building")
        || lower.contains("prepared")
        || lower.contains("preparing")
        || lower.contains("uninstalling")
        || raw_line.contains("กำลังติดตั้ง")
    {
        "กำลังติดตั้ง…"
    } else if lower.contains("resolv")
        || lower.contains("check")
        || lower.contains("verif")
        || lower.contains("auditing")
        || raw_line.contains("กำลังตรวจ")
    {
        "กำลังตรวจสอบ…"
    } else if lower.contains("creating")
        || lower.contains("using cpython")
        || lower.contains("venv")
        || raw_line.contains("กำลังสร้าง")
    {
        "กำลังเตรียมพื้นที่…"
    } else if lower.contains("complete")
        || raw_line.contains("เสร็จสมบูรณ์")
        || raw_line.contains("เสร็จแล้ว")
    {
        "เสร็จแล้ว"
    } else {
        "กำลังดำเนินการ…"
    }
}

fn parse_size_token_to_mb(tok: &str) -> Option<f64> {
    let s = tok.trim().trim_matches(|c: char| {
        c == '(' || c == ')' || c == '[' || c == ']' || c == ',' || c == '|'
    });
    let num_end = s
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(s.len());
    if num_end == 0 {
        return None;
    }
    let val: f64 = s[..num_end].parse().ok()?;
    let unit = s[num_end..].trim().to_ascii_lowercase();
    match unit.as_str() {
        "b" => Some(val / (1024.0 * 1024.0)),
        "kb" | "kib" | "k" => Some(val / 1024.0),
        "mb" | "mib" | "m" => Some(val),
        "gb" | "gib" | "g" => Some(val * 1024.0),
        _ => None,
    }
}

fn extract_percent(raw_line: &str) -> Option<u8> {
    for part in raw_line.split(|c: char| c.is_whitespace() || c == '|' || c == '(' || c == '[') {
        let cleaned = part.trim_end_matches(|c: char| c == ')' || c == ']' || c == ',');
        if let Some(num) = cleaned.strip_suffix('%') {
            if let Ok(v) = num.trim().parse::<f64>() {
                if (0.0..=100.0).contains(&v) {
                    return Some(v.round() as u8);
                }
            }
        }
    }
    None
}

fn extract_ratio_mb(raw_line: &str) -> Option<(f64, f64)> {
    // Handles both "120MB/1.17GB" and "120.5 MiB / 2.3 GiB".
    let tokens: Vec<&str> = raw_line.split_whitespace().collect();
    for tok in &tokens {
        if let Some((left, right)) = tok.split_once('/') {
            if let (Some(a), Some(b)) = (
                parse_size_token_to_mb(left),
                parse_size_token_to_mb(right),
            ) {
                if b > 0.0 && a <= b * 1.05 {
                    return Some((a, b));
                }
            }
        }
    }
    for w in tokens.windows(3) {
        if w[1] == "/" {
            if let (Some(a), Some(b)) = (parse_size_token_to_mb(w[0]), parse_size_token_to_mb(w[2]))
            {
                if b > 0.0 && a <= b * 1.05 {
                    return Some((a, b));
                }
            }
        }
    }
    // Two-token pairs like "120.5 MB" / "2.3 GB" separated by "/"
    for w in tokens.windows(5) {
        if w[2] == "/" {
            let left = format!("{}{}", w[0], w[1]);
            let right = format!("{}{}", w[3], w[4]);
            if let (Some(a), Some(b)) = (
                parse_size_token_to_mb(&left),
                parse_size_token_to_mb(&right),
            ) {
                if b > 0.0 && a <= b * 1.05 {
                    return Some((a, b));
                }
            }
        }
    }
    None
}

/// Extract clean transfer progress (`X.X / Y.Y MB (Z%)` or `Z%`) from a raw
/// downloader stderr line without leaking sub-package names.
pub(crate) fn extract_transfer_progress(raw_line: &str) -> Option<String> {
    let pct = extract_percent(raw_line);
    if let Some((done_mb, total_mb)) = extract_ratio_mb(raw_line) {
        let computed_pct = pct.unwrap_or_else(|| {
            ((done_mb / total_mb) * 100.0).clamp(0.0, 100.0).round() as u8
        });
        return Some(format!("{done_mb:.1} / {total_mb:.1} MB ({computed_pct}%)"));
    }
    pct.map(|p| format!("{p}%"))
}

pub(crate) fn format_friendly_line(step: u8, title: &str, raw_line: &str) -> String {
    let sub = classify_install_substate(raw_line);
    match extract_transfer_progress(raw_line) {
        Some(xfer) => format_step(step, title, &format!("{sub} ({xfer})")),
        None => format_step(step, title, sub),
    }
}

/// Prepend a plain-language Thai cause summary before brief technical details.
pub(crate) fn summarize_setup_error(stage_label: &str, raw_detail: &str) -> String {
    let lower = raw_detail.to_ascii_lowercase();
    let cause = if lower.contains("no space left")
        || lower.contains("disk full")
        || lower.contains("enospc")
        || lower.contains("not enough space")
    {
        "พื้นที่ว่างในเครื่องไม่เพียงพอ กรุณาลบไฟล์ที่ไม่ใช้แล้วลองใหม่อีกครั้ง"
    } else if lower.contains("permission denied")
        || lower.contains("access is denied")
        || lower.contains("eacces")
        || lower.contains("eperm")
    {
        "ไม่มีสิทธิ์เขียนไฟล์ในโฟลเดอร์นี้ กรุณาปิดโปรแกรมที่ใช้งานอยู่หรือลองเปิดแอปใหม่"
    } else if lower.contains("being used by another process")
        || lower.contains("os error 32")
        || lower.contains("text file busy")
    {
        "มีไฟล์กำลังถูกใช้งานโดยโปรแกรมอื่น กรุณาปิดโปรแกรมที่เกี่ยวข้องแล้วลองใหม่"
    } else if lower.contains("certificate") || lower.contains("ssl") || lower.contains("tls") {
        "ตรวจสอบใบรับรองความปลอดภัย (SSL) ไม่ผ่าน กรุณาตรวจสอบวัน-เวลาของเครื่องหรือเครือข่าย"
    } else if lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("failed to connect")
        || lower.contains("connection refused")
        || lower.contains("connection reset")
        || lower.contains("network")
        || lower.contains("dns")
        || lower.contains("name or service not known")
        || lower.contains("temporary failure")
        || lower.contains("could not resolve")
        || lower.contains("http")
        || lower.contains("status 4")
        || lower.contains("status 5")
    {
        "เชื่อมต่ออินเทอร์เน็ตหรือเซิร์ฟเวอร์ดาวน์โหลดไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่"
    } else if lower.contains("cuda") || lower.contains("driver") || lower.contains("no kernel image")
    {
        "การ์ดจอหรือไดรเวอร์ยังไม่รองรับชุดประมวลผลที่ติดตั้ง กรุณาอัปเดตไดรเวอร์การ์ดจอแล้วลองใหม่"
    } else if lower.contains("not found") || lower.contains("no such file") || lower.contains("os error 2")
    {
        "ไม่พบไฟล์ที่จำเป็นสำหรับการติดตั้ง กรุณากดติดตั้งใหม่อีกครั้ง"
    } else {
        "เกิดข้อผิดพลาดระหว่างติดตั้ง กรุณาลองใหม่อีกครั้ง"
    };

    let brief: String = raw_detail
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .trim()
        .chars()
        .take(220)
        .collect();

    if brief.is_empty() {
        format!("{stage_label} ไม่สำเร็จ: {cause}")
    } else {
        format!("{stage_label} ไม่สำเร็จ: {cause}\n(รายละเอียดทางเทคนิค: {brief})")
    }
}

/// Format `check_ctc_env`'s `pythonDetail` string in plain Thai language.
pub(crate) fn format_python_error_detail(raw_err: &str) -> String {
    let brief: String = raw_err
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .trim()
        .chars()
        .take(160)
        .collect();
    if brief.is_empty() {
        "ยังไม่พร้อมใช้งาน — กรุณากด “ติดตั้งทั้งหมดอัตโนมัติ”".to_string()
    } else {
        let lower = brief.to_ascii_lowercase();
        let hint = if lower.contains("modulenotfounderror") || lower.contains("no module named") {
            "ยังติดตั้งชุดคำสั่งเสริมไม่ครบ — กรุณากด “ติดตั้งทั้งหมดอัตโนมัติ”"
        } else if lower.contains("cuda") || lower.contains("kernel image") {
            "การ์ดจอหรือไดรเวอร์ไม่เข้ากับระบบประมวลผลปัจจุบัน — กรุณากดติดตั้งใหม่หรืออัปเดตไดรเวอร์"
        } else {
            "ยังไม่พร้อมใช้งาน — กรุณากด “ติดตั้งทั้งหมดอัตโนมัติ”"
        };
        format!("{hint} ({brief})")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_substates_without_leaking_package_names() {
        assert_eq!(
            classify_install_substate("Downloading sympy (6.2MiB)"),
            "กำลังดาวน์โหลด…"
        );
        assert_eq!(
            classify_install_substate("Installed 42 packages in 3.1s (cublas, triton)"),
            "กำลังติดตั้ง…"
        );
        assert_eq!(
            classify_install_substate("Resolving dependencies..."),
            "กำลังตรวจสอบ…"
        );
        assert_eq!(
            classify_install_substate("Creating virtual environment at align-venv"),
            "กำลังเตรียมพื้นที่…"
        );

        let line = format_friendly_line(
            3,
            "ระบบประมวลผลด้วยการ์ดจอ (PyTorch GPU)",
            "Downloading nvidia-cublas-cu12 125.0 MiB / 500.0 MiB 25%",
        );
        assert!(line.starts_with("ขั้นที่ 3/5 · "));
        assert!(line.contains("กำลังดาวน์โหลด…"));
        assert!(line.contains("125.0 / 500.0 MB (25%)"));
        assert!(!line.contains("cublas"));
        assert!(!line.contains("sympy"));
    }

    #[test]
    fn extracts_percent_and_ratio_progress() {
        assert_eq!(
            extract_transfer_progress("Fetching 3 files:  60%|██████    | 3/5"),
            Some("60%".to_string())
        );
        assert_eq!(
            extract_transfer_progress("model.safetensors: 45%|████ | 520MB/1.17GB"),
            Some("520.0 / 1198.1 MB (45%)".to_string())
        );
        assert_eq!(extract_transfer_progress("sympy==1.13.1"), None);
    }

    #[test]
    fn summarizes_common_errors_in_plain_thai() {
        let net = summarize_setup_error("ขั้นที่ 3/5", "error: Connection timed out");
        assert!(net.contains("อินเทอร์เน็ต"));
        assert!(net.contains("รายละเอียดทางเทคนิค:"));

        let disk = summarize_setup_error("ขั้นที่ 5/5", "OSError: [Errno 28] No space left on device");
        assert!(disk.contains("พื้นที่ว่าง"));

        let perm = summarize_setup_error("ขั้นที่ 2/5", "Access is denied (os error 5)");
        assert!(perm.contains("ไม่มีสิทธิ์เขียนไฟล์"));
    }
}
