/**
 * Compute an ISO-8601 UTC `publishAt` timestamp for a scheduled YouTube upload.
 * `startLocalDatetime` is an HTML `datetime-local` value (e.g. "2026-12-20T09:00").
 */
export function buildScheduleIso(
  startLocalDatetime: string,
  index: number,
  intervalDays: number,
): string | undefined {
  const trimmed = startLocalDatetime.trim();
  if (!trimmed) return undefined;
  const base = new Date(trimmed);
  if (Number.isNaN(base.getTime())) return undefined;
  const offsetMs = Math.max(0, index) * Math.max(0, intervalDays) * 24 * 60 * 60 * 1000;
  return new Date(base.getTime() + offsetMs).toISOString();
}

/**
 * Format estimated remaining time (ETA) from current percentage and elapsed ms.
 */
export function formatUploadEta(
  pct: number,
  elapsedMs: number,
  lang: "en" | "th" = "th",
): string {
  if (pct <= 1 || pct >= 100 || elapsedMs < 1500) return "";
  const totalEstMs = (elapsedMs / pct) * 100;
  const remSec = Math.max(1, Math.round((totalEstMs - elapsedMs) / 1000));
  if (lang === "en") {
    if (remSec < 60) return `~${remSec}s left`;
    const mins = Math.floor(remSec / 60);
    const secs = remSec % 60;
    if (mins < 60) return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `~${hrs}h ${remMins}m left`;
  }
  if (remSec < 60) return `เหลือ ~${remSec} วิ`;
  const mins = Math.floor(remSec / 60);
  const secs = remSec % 60;
  if (mins < 60) return secs > 0 ? `เหลือ ~${mins} น. ${secs} วิ` : `เหลือ ~${mins} น.`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `เหลือ ~${hrs} ชม. ${remMins} น.`;
}
