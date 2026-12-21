import {
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Wrench,
  X,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { startFfmpegSidecarDownload } from "../lib/audio/ffmpegSetup";
import { formatBytes } from "../lib/updater/version";

export function FfmpegSetupModal() {
  const open = useAppStore((s) => s.ffmpegSetupOpen);
  const status = useAppStore((s) => s.ffmpegStatus);
  const downloading = useAppStore((s) => s.ffmpegDownloading);
  const progress = useAppStore((s) => s.ffmpegDownloadProgress);
  const error = useAppStore((s) => s.ffmpegDownloadError);
  const setOpen = useAppStore((s) => s.setFfmpegSetupOpen);
  const t = useT();

  if (!open) return null;

  const isDone = Boolean(status?.available) && !downloading && !error;
  const stage = progress?.stage ?? "connecting";
  const pct = progress?.percent ?? null;

  const stageLabel = (() => {
    switch (stage) {
      case "connecting":
        return t("ffmpeg.stageConnecting");
      case "downloading":
        return t("ffmpeg.stageDownloading");
      case "extracting":
        return t("ffmpeg.stageExtracting");
      case "verifying":
        return t("ffmpeg.stageVerifying");
      case "done":
        return t("ffmpeg.stageDone");
      default:
        return progress?.message || t("ffmpeg.stageDownloading");
    }
  })();

  const indeterminate =
    downloading &&
    (pct == null || stage === "connecting" || stage === "extracting" || stage === "verifying");

  return (
    <div className="modal-backdrop" onClick={() => !downloading && setOpen(false)}>
      <div
        className="modal modal-narrow ffmpeg-setup-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>
          <Wrench size={16} /> {t("ffmpeg.setupTitle")}
          <span className="spacer" />
          <button
            type="button"
            className="icon-only"
            disabled={downloading}
            title={t("settings.close")}
            aria-label={t("settings.close")}
            onClick={() => setOpen(false)}
          >
            <X size={14} />
          </button>
        </h2>

        <p className="muted ffmpeg-setup-desc">{t("ffmpeg.setupDesc")}</p>

        {downloading && (
          <div className="update-progress-section">
            <div className="update-progress-meta">
              <span className="update-progress-label">
                <Loader2 size={13} className="spin" /> {stageLabel}
              </span>
              <span className="update-progress-stats">
                {stage === "downloading" && pct != null
                  ? `${Math.round(pct)}%`
                  : ""}
                {stage === "downloading" && progress?.totalBytes
                  ? ` · ${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}`
                  : stage === "downloading" && (progress?.downloadedBytes ?? 0) > 0
                    ? ` · ${formatBytes(progress?.downloadedBytes)}`
                    : ""}
              </span>
            </div>
            <div className="setup-progress-track">
              <div
                className={
                  indeterminate
                    ? "setup-progress-fill is-indeterminate"
                    : "setup-progress-fill"
                }
                style={!indeterminate && pct != null ? { width: `${pct}%` } : undefined}
              />
            </div>
          </div>
        )}

        {isDone && (
          <div className="ffmpeg-done-banner">
            <CheckCircle2 size={16} />
            <div>
              <strong>{t("ffmpeg.stageDone")}</strong>
              {status?.version && (
                <div className="muted ffmpeg-done-ver">{status.version}</div>
              )}
            </div>
          </div>
        )}

        {error && <p className="form-error">{error}</p>}

        <div className="modal-actions">
          <span className="spacer" />
          {!isDone && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => setOpen(false)}
            >
              {t("ffmpeg.laterBtn")}
            </button>
          )}
          {isDone ? (
            <button
              type="button"
              className="primary"
              onClick={() => setOpen(false)}
            >
              {t("ffmpeg.doneBtn")}
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={downloading}
              onClick={() => void startFfmpegSidecarDownload()}
            >
              {downloading ? (
                <>
                  <Loader2 size={14} className="spin" /> {stageLabel}
                </>
              ) : error ? (
                <>
                  <RefreshCw size={14} /> {t("ffmpeg.retryBtn")}
                </>
              ) : (
                <>
                  <Download size={14} /> {t("ffmpeg.downloadBtn")}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
