import { formatDuration } from "../srt/time";

export interface PercentProgress {
  pct: number;
  label: string;
}

export function humanizeAlignProgressLine(line: string): string {
  return line
    .replace(/duration\s+(\d+(?:\.\d+)?)s/i, (_match, value: string) =>
      `duration ${formatDuration(Number(value))}`,
    )
    .replace(/Aligned up to\s+(\d+(?:\.\d+)?)s/i, (_match, value: string) =>
      `Aligned up to ${formatDuration(Number(value))}`,
    );
}

/**
 * Parse `align-progress` stderr lines from faster-whisper into a 0-100% progress state.
 * Returns updated `{ durationSec, progress }`.
 */
export function parseAlignProgressLine(
  line: string,
  prevDurationSec: number,
): { durationSec: number; progress: PercentProgress | null } {
  const durMatch = /duration\s+(\d+(?:\.\d+)?)s/i.exec(line);
  if (durMatch) {
    const durationSec = Number(durMatch[1]) || prevDurationSec;
    const language = /Detected language:\s*([^\s(]+)/i.exec(line)?.[1];
    return {
      durationSec,
      progress: {
        pct: 5,
        label: language
          ? `${language} · ${formatDuration(durationSec)}`
          : formatDuration(durationSec),
      },
    };
  }

  const upToMatch = /Aligned up to\s+(\d+(?:\.\d+)?)s/i.exec(line);
  if (upToMatch && prevDurationSec > 0) {
    const cur = Number(upToMatch[1]) || 0;
    const pct = Math.min(99, Math.max(5, Math.round((cur / prevDurationSec) * 100)));
    return {
      durationSec: prevDurationSec,
      progress: {
        pct,
        label: `${formatDuration(cur)} / ${formatDuration(prevDurationSec)}`,
      },
    };
  }

  return { durationSec: prevDurationSec, progress: null };
}

/**
 * Parse `ambient-progress` stdout lines from `make_video.py`, e.g.
 * `[long] Progress: 450/900 (50.0%)`.
 */
export function parseAmbientProgressLine(line: string): PercentProgress | null {
  const m = /Progress:\s*(\d+)\/(\d+)\s*\((\d+(?:\.\d+)?)%\)/i.exec(line);
  if (!m) return null;
  const pct = Math.min(100, Math.max(0, Math.round(Number(m[3]))));
  return {
    pct,
    label: `${m[1]}/${m[2]} (${m[3]}%)`,
  };
}

/**
 * Estimate a monotonic 0–95% progress value from `align-progress` messages emitted
 * during `gemini_transcribe_1` (`Media>txt&srt`) runs.
 */
export function estimateMediaApiProgressPct(
  payload: string,
  prevPct = 0,
): number {
  const safePrev = Math.max(0, Math.min(95, Math.round(prevPct)));
  if (/CTC|ซิงค์เวลา/i.test(payload)) {
    return Math.max(safePrev, 90);
  }
  const chunkMatch = /ท่อน\s+(\d+)\s*\/\s*(\d+)/.exec(payload);
  if (chunkMatch) {
    const cur = Math.max(1, Number(chunkMatch[1]) || 1);
    const total = Math.max(cur, Number(chunkMatch[2]) || 1);
    const stepOffset = /ถอดเสียง/.test(payload) ? 0.5 : 0;
    const est = 15 + Math.round(((cur - 1 + stepOffset) / total) * 70);
    return Math.min(88, Math.max(safePrev, est));
  }
  if (/ถอดเสียง/.test(payload)) {
    return Math.max(safePrev, 55);
  }
  if (/อัปโหลด/.test(payload)) {
    return Math.max(safePrev, 25);
  }
  if (/รอ|ลองใหม่|429|503/.test(payload)) {
    return Math.max(safePrev, 20);
  }
  return Math.max(safePrev, 10);
}

/**
 * Convert raw `align-progress` stderr lines from `gemini_transcribe_1` into
 * concise plain-language Thai status messages with step numbers (X/4).
 */
export function humanizeMediaApiStatus(payload: string): string {
  const raw = payload.trim();
  if (/CTC alignment skipped/i.test(raw)) {
    return "ขั้นตอน 4/4: จับเวลาเสริมไม่สำเร็จ ใช้เวลาจากระบบถอดเสียงแทน";
  }
  if (/CTC|ซิงค์เวลา/i.test(raw)) {
    return "ขั้นตอน 4/4: กำลังจับเวลาซับให้ตรงเสียง…";
  }
  const retryMatch = /รอ\s*(\d+)\s*วินาที.*?\((\d+)\s*\/\s*(\d+)\)/.exec(raw);
  if (retryMatch) {
    return `ขั้นตอน 3/4: Google กำลังแน่น รอ ${retryMatch[1]} วิ แล้วลองใหม่ (ครั้งที่ ${retryMatch[2]}/${retryMatch[3]})…`;
  }
  const chunkMatch = /ท่อน\s+(\d+)\s*\/\s*(\d+)/.exec(raw);
  const chunkSuffix = chunkMatch ? ` (ท่อน ${chunkMatch[1]}/${chunkMatch[2]})` : "";
  if (/อัปโหลด|ส่งไฟล์/.test(raw)) {
    return `ขั้นตอน 2/4: กำลังส่งไฟล์เสียง${chunkSuffix}…`;
  }
  if (/ถอดเสียง/.test(raw)) {
    return `ขั้นตอน 3/4: กำลังถอดเสียงพูด${chunkSuffix}…`;
  }
  if (/บีบอัด|แปลง|ffmpeg|เตรียม/i.test(raw)) {
    return "ขั้นตอน 1/4: กำลังเตรียมไฟล์เสียง…";
  }
  return raw;
}
