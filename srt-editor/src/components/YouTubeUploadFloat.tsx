import { CheckCircle2, ExternalLink, Loader2, Square, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useYouTubeQueueStore } from "../state/youtubeQueue";
import { formatUploadEta } from "../lib/youtube/schedule";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";

export function YouTubeUploadFloat() {
  const uiLanguage = useAppStore((s) => s.settings.uiLanguage);
  const t = useT();
  const items = useYouTubeQueueStore((s) => s.items);
  const activeId = useYouTubeQueueStore((s) => s.activeId);
  const progress = useYouTubeQueueStore((s) => s.progress);
  const startedAt = useYouTubeQueueStore((s) => s.startedAt);
  const running = useYouTubeQueueStore((s) => s.running);
  const cancelActiveOrAll = useYouTubeQueueStore((s) => s.cancelActiveOrAll);
  const clearFinished = useYouTubeQueueStore((s) => s.clearFinished);

  if (items.length === 0) return null;

  const activeIdx = activeId
    ? items.findIndex((it) => it.id === activeId)
    : -1;
  const activeItem = activeIdx >= 0 ? items[activeIdx] : null;
  const doneCount = items.filter((it) => it.status === "done").length;
  const lastDone = [...items].reverse().find((it) => it.status === "done" && it.url);
  const pct = progress?.pct ?? 0;
  const eta =
    running && startedAt ? formatUploadEta(pct, Date.now() - startedAt, uiLanguage) : "";

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 1300,
        width: 340,
        maxWidth: "calc(100vw - 32px)",
        padding: "var(--space-3) var(--space-4)",
        borderRadius: "var(--radius-lg)",
        border: `1px solid ${running ? "var(--accent)" : "var(--ok)"}`,
        background: "var(--bg-raised)",
        boxShadow: "var(--shadow)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        fontSize: "var(--fs-sm)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {running ? (
          <Loader2 size={15} className="spin" style={{ color: "var(--accent)", flexShrink: 0 }} />
        ) : (
          <CheckCircle2 size={15} style={{ color: "var(--ok)", flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {running && activeItem
              ? `YouTube (${activeIdx + 1}/${items.length}): ${activeItem.title}`
              : t("ytFloat.done", { done: doneCount, total: items.length })}
          </div>
          {running && (
            <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
              {pct}%{eta ? ` · ${eta}` : ""}{progress?.label ? ` · ${progress.label}` : ""}
            </div>
          )}
        </div>
        {running ? (
          <button
            type="button"
            className="danger"
            onClick={() => void cancelActiveOrAll()}
            title={t("ytFloat.cancelTitle")}
            style={{ padding: "var(--space-1) var(--space-2)", fontSize: "var(--fs-xs)" }}
          >
            <Square size={11} /> {t("ytFloat.cancel")}
          </button>
        ) : (
          <button
            type="button"
            onClick={clearFinished}
            title={t("ytFloat.closeTitle")}
            style={{ padding: "3px 6px" }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {running && (
        <div className="pct-progress-bar" style={{ height: 6 }}>
          <div className="pct-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      )}

      {!running && lastDone?.url && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={() => void openUrl(lastDone.url!)}
            style={{ fontSize: "var(--fs-xs)", padding: "var(--space-1) var(--space-3)" }}
          >
            <ExternalLink size={12} /> {t("ytFloat.openOnYt")}
          </button>
        </div>
      )}
    </div>
  );
}
