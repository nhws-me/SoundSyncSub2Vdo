import { ArrowDownToLine, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { installAppUpdate } from "../lib/updater/client";
import {
  formatBytes,
  summarizeReleaseNotes,
  type UpdaterErrorCode,
} from "../lib/updater/version";

function formatUpdaterError(
  t: ReturnType<typeof useT>,
  code: UpdaterErrorCode | null,
  message: string | null,
): string {
  if (code === "not-configured") return t("update.errNotConfigured");
  if (code === "not-tauri") return t("update.errNotTauri");
  if (code === "no-release") return t("update.errNoRelease");
  if (code === "network") return t("update.errNetwork");
  return t("update.errUnknown", { message: message ?? "" });
}

export function UpdateModal({ onClose }: { onClose: () => void }) {
  const updateState = useAppStore((s) => s.updateState);
  const t = useT();
  const info = updateState.info;

  if (!info) return null;

  const busy =
    updateState.phase === "downloading" || updateState.phase === "installing";
  const notes = summarizeReleaseNotes(info.body);
  const pct = updateState.percent;

  const formattedDate = info.date
    ? (() => {
        const d = new Date(info.date);
        return Number.isNaN(d.getTime())
          ? info.date
          : d.toLocaleDateString(undefined, {
              year: "numeric",
              month: "short",
              day: "numeric",
            });
      })()
    : null;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="modal modal-narrow update-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>
          <Sparkles size={16} /> {t("update.modalTitle")}
          <span className="spacer" />
          <button
            type="button"
            className="icon-only"
            disabled={busy}
            title={t("settings.close")}
            aria-label={t("settings.close")}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </h2>

        <div className="update-version-banner">
          <span className="update-version-pill">
            {t("update.versionLine", {
              current: info.currentVersion,
              next: info.version,
            })}
          </span>
          {formattedDate && (
            <span className="muted update-release-date">
              {t("update.releasedAt", { date: formattedDate })}
            </span>
          )}
        </div>

        <div className="update-notes-block">
          <div className="update-notes-label">{t("update.releaseNotes")}</div>
          <div className="update-notes-body">
            {notes.length > 0 ? (
              <ul>
                {notes.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t("update.noNotes")}</p>
            )}
          </div>
        </div>

        {busy && (
          <div className="update-progress-section">
            <div className="update-progress-meta">
              <span className="update-progress-label">
                <Loader2 size={13} className="spin" />
                {updateState.phase === "installing"
                  ? t("update.installing")
                  : t("update.downloading")}
              </span>
              <span className="update-progress-stats">
                {pct != null ? `${Math.round(pct)}%` : ""}
                {updateState.totalBytes
                  ? ` · ${formatBytes(updateState.downloadedBytes)} / ${formatBytes(updateState.totalBytes)}`
                  : updateState.downloadedBytes > 0
                    ? ` · ${formatBytes(updateState.downloadedBytes)}`
                    : ""}
              </span>
            </div>
            <div className="setup-progress-track">
              <div
                className={
                  pct == null
                    ? "setup-progress-fill is-indeterminate"
                    : "setup-progress-fill"
                }
                style={pct != null ? { width: `${pct}%` } : undefined}
              />
            </div>
          </div>
        )}

        {updateState.phase === "error" && (
          <p className="form-error">
            {formatUpdaterError(
              t,
              updateState.errorCode,
              updateState.errorMessage,
            )}
          </p>
        )}

        <div className="modal-actions">
          <span className="spacer" />
          <button type="button" disabled={busy} onClick={onClose}>
            {t("update.laterBtn")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void installAppUpdate()}
          >
            {busy ? (
              <>
                <Loader2 size={14} className="spin" />{" "}
                {updateState.phase === "installing"
                  ? t("update.installing")
                  : t("update.downloading")}
              </>
            ) : updateState.phase === "error" ? (
              <>
                <RefreshCw size={14} /> {t("update.retryBtn")}
              </>
            ) : (
              <>
                <ArrowDownToLine size={14} /> {t("update.nowBtn")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
