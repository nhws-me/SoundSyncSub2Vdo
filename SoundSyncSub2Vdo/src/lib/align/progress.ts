import { formatDuration } from "../srt/time";

export interface PercentProgress {
  pct: number;
  label: string;
}

export type MediaApiStepStatus = "pending" | "active" | "done";

export interface MediaApiStepItem {
  step: 1 | 2 | 3 | 4;
  label: string;
  status: MediaApiStepStatus;
}

export interface MediaApiChecklist {
  fileName: string;
  batchIndex?: number;
  batchTotal?: number;
  activeStep: 1 | 2 | 3 | 4;
  steps: MediaApiStepItem[];
}

export interface AlignProgressState extends PercentProgress {
  checklist?: MediaApiChecklist;
}

export const ONEDRIVE_CLOUD_ERROR_TH =
  'อ่านไฟล์ไม่ได้เพราะ OneDrive ยังไม่ได้เปิดหรือไฟล์ยังอยู่ในคลาวด์ กรุณาเปิด OneDrive หรือคลิกขวาที่ไฟล์แล้วเลือก "Always keep on this device" (โหลดไฟล์ลงเครื่องก่อน) แล้วลองใหม่อีกครั้ง';

const ONEDRIVE_ERROR_RE =
  /winerror\s*362|os error\s*362|cloud file provider is not running|the cloud file provider/i;

const STEP_BASE_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: "ขั้นตอน 1/4: เตรียมไฟล์เสียง",
  2: "ขั้นตอน 2/4: ส่งไฟล์เสียง",
  3: "ขั้นตอน 3/4: ถอดเสียงพูด",
  4: "ขั้นตอน 4/4: จับเวลาซับให้ตรงเสียง",
};

/** Detect OneDrive placeholder / cloud-provider-not-running errors and return plain Thai text. */
export function humanizeAlignError(message: string): string {
  if (ONEDRIVE_ERROR_RE.test(message)) {
    return ONEDRIVE_CLOUD_ERROR_TH;
  }
  return message;
}

export function getBaseFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function createMediaApiChecklist(
  fileName: string,
  batchIndex?: number,
  batchTotal?: number,
): MediaApiChecklist {
  return {
    fileName,
    batchIndex,
    batchTotal,
    activeStep: 1,
    steps: [
      { step: 1, label: `${STEP_BASE_LABELS[1]}…`, status: "active" },
      { step: 2, label: STEP_BASE_LABELS[2], status: "pending" },
      { step: 3, label: STEP_BASE_LABELS[3], status: "pending" },
      { step: 4, label: STEP_BASE_LABELS[4], status: "pending" },
    ],
  };
}

export function formatMediaApiChecklistHeader(
  checklist: MediaApiChecklist,
): string {
  if (
    checklist.batchIndex !== undefined &&
    checklist.batchTotal !== undefined &&
    checklist.batchTotal > 0
  ) {
    return `กำลังทำไฟล์ที่ ${checklist.batchIndex} จาก ${checklist.batchTotal} ไฟล์ — ${checklist.fileName}`;
  }
  return checklist.fileName;
}

function detectMediaApiStep(raw: string): (1 | 2 | 3 | 4) | null {
  if (/CTC|ซิงค์เวลา/i.test(raw)) return 4;
  if (/รอ\s*\d+\s*วินาที.*?\(\d+\s*\/\s*\d+\)|ถอดเสียง/.test(raw)) return 3;
  if (/บีบอัด|ย่อขนาด|แปลง|ffmpeg|เตรียม/i.test(raw)) return 1;
  if (/อัปโหลด|ส่งไฟล์/.test(raw)) return 2;
  return null;
}

/**
 * Update the 4-step checklist from a raw `align-progress` message while keeping
 * per-step live chunk info (`(ท่อน X/Y)`) and clear done/active/pending states.
 */
export function updateMediaApiChecklist(
  prev: MediaApiChecklist,
  payload: string,
): MediaApiChecklist {
  const raw = payload.trim();
  const detectedStep = detectMediaApiStep(raw);
  const activeStep: 1 | 2 | 3 | 4 = detectedStep ?? prev.activeStep;
  const liveLabel = humanizeMediaApiStatus(raw);
  const chunkMatch = /ท่อน\s+(\d+)\s*\/\s*(\d+)/.exec(raw);
  const chunkSuffix = chunkMatch ? ` (ท่อน ${chunkMatch[1]}/${chunkMatch[2]})` : "";

  const steps: MediaApiStepItem[] = prev.steps.map((item) => {
    const status: MediaApiStepStatus =
      item.step < activeStep
        ? "done"
        : item.step === activeStep
          ? "active"
          : "pending";

    if (item.step === activeStep) {
      return {
        ...item,
        status,
        label: detectedStep !== null ? liveLabel : item.label,
      };
    }

    if (status === "done") {
      if (item.step === 2 || item.step === 3) {
        const existingChunk = /\(ท่อน\s+\d+\/\d+\)/.exec(item.label)?.[0] ?? "";
        const suffix = chunkSuffix && item.step === 2 ? chunkSuffix : existingChunk;
        return {
          ...item,
          status,
          label: `${STEP_BASE_LABELS[item.step]}${suffix ? ` ${suffix.trim()}` : ""}`,
        };
      }
      return { ...item, status, label: STEP_BASE_LABELS[item.step] };
    }

    return {
      ...item,
      status,
      label:
        item.step === 2 || item.step === 3
          ? `${STEP_BASE_LABELS[item.step]}${chunkSuffix}`
          : STEP_BASE_LABELS[item.step],
    };
  });

  return {
    ...prev,
    activeStep,
    steps,
  };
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
  if (/บีบอัด|ย่อขนาด|แปลง|ffmpeg|เตรียม/i.test(payload)) {
    return Math.max(safePrev, 10);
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
  if (/บีบอัด|ย่อขนาด|แปลง|ffmpeg|เตรียม/i.test(raw)) {
    return "ขั้นตอน 1/4: กำลังเตรียมไฟล์เสียง…";
  }
  if (/อัปโหลด|ส่งไฟล์/.test(raw)) {
    return `ขั้นตอน 2/4: กำลังส่งไฟล์เสียง${chunkSuffix}…`;
  }
  if (/ถอดเสียง/.test(raw)) {
    return `ขั้นตอน 3/4: กำลังถอดเสียงพูด${chunkSuffix}…`;
  }
  return raw;
}
