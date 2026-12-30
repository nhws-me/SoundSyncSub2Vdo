import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronUp,
  ExternalLink,
  FolderOpen,
  Loader2,
  Maximize2,
  Square,
  Upload,
  X,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useYouTubeQueueStore } from "../state/youtubeQueue";
import { formatUploadEta } from "../lib/youtube/schedule";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { YouTubeQueuePanel } from "./YouTubeQueuePanel";

export function YouTubeUploadFloat() {
  const uiLanguage = useAppStore((s) => s.settings.uiLanguage);
  const t = useT();
  const items = useYouTubeQueueStore((s) => s.items);
  const activeId = useYouTubeQueueStore((s) => s.activeId);
  const progress = useYouTubeQueueStore((s) => s.progress);
  const startedAt = useYouTubeQueueStore((s) => s.startedAt);
  const running = useYouTubeQueueStore((s) => s.running);
  const minimizedSingle = useYouTubeQueueStore((s) => s.minimizedSingle);
  const recentRender = useYouTubeQueueStore((s) => s.recentRender);
  const cancelActiveOrAll = useYouTubeQueueStore((s) => s.cancelActiveOrAll);
  const cancelItem = useYouTubeQueueStore((s) => s.cancelItem);
  const removeItem = useYouTubeQueueStore((s) => s.removeItem);
  const clearFinished = useYouTubeQueueStore((s) => s.clearFinished);
  const setFloatHeight = useYouTubeQueueStore((s) => s.setFloatHeight);

  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const visible = items.length > 0 || minimizedSingle !== null;

  useEffect(() => {
    if (items.length === 0) {
      setExpanded(false);
    }
  }, [items.length]);

  useEffect(() => {
    if (!visible) {
      setFloatHeight(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setFloatHeight(Math.ceil(el.getBoundingClientRect().height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return () => setFloatHeight(0);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      setFloatHeight(0);
    };
  }, [visible, expanded, items.length, minimizedSingle, setFloatHeight]);

  if (!visible) return null;

  const activeIdx = activeId
    ? items.findIndex((it) => it.id === activeId)
    : -1;
  const activeItem = activeIdx >= 0 ? items[activeIdx] : null;
  const doneCount = items.filter((it) => it.status === "done").length;
  const errorCount = items.filter((it) => it.status === "error").length;
  const hasFinished = items.some(
    (it) =>
      it.status === "done" ||
      it.status === "error" ||
      it.status === "cancelled",
  );
  const lastDone = [...items]
    .reverse()
    .find((it) => it.status === "done" && it.url);
  const pct = progress?.pct ?? 0;
  const eta =
    running && startedAt
      ? formatUploadEta(pct, Date.now() - startedAt, uiLanguage)
      : "";

  return (
    <div
      ref={containerRef}
      className="yt-float-stack"
      role="status"
      aria-live="polite"
    >
      {items.length > 0 && expanded && (
        <YouTubeQueuePanel
          items={items}
          activeId={activeId}
          running={running}
          doneCount={doneCount}
          errorCount={errorCount}
          hasFinished={hasFinished}
          pct={pct}
          eta={eta}
          progress={progress}
          recentRender={recentRender}
          onCollapse={() => setExpanded(false)}
          onCancelItem={cancelItem}
          onRemoveItem={removeItem}
          onCancelAll={() => void cancelActiveOrAll()}
          onClearFinished={clearFinished}
        />
      )}

      {items.length > 0 && !expanded && (
        <div
          role="button"
          tabIndex={0}
          className={`yt-float-card ${running ? "is-running" : errorCount > 0 ? "has-error" : "is-done"}`}
          onClick={() => setExpanded(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setExpanded(true);
            }
          }}
          title={t("ytFloat.expandHint")}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {running ? (
              <Loader2
                size={15}
                className="spin"
                style={{ color: "var(--accent)", flexShrink: 0 }}
              />
            ) : errorCount > 0 ? (
              <AlertCircle
                size={15}
                style={{ color: "var(--err)", flexShrink: 0 }}
              />
            ) : (
              <CheckCircle2
                size={15}
                style={{ color: "var(--ok)", flexShrink: 0 }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {running && activeItem
                  ? `YouTube (${activeIdx + 1}/${items.length}): ${activeItem.title}`
                  : errorCount > 0
                    ? t("ytFloat.doneWithErrors", {
                        done: doneCount,
                        total: items.length,
                        errors: errorCount,
                      })
                    : t("ytFloat.done", {
                        done: doneCount,
                        total: items.length,
                      })}
              </div>
              <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                {running
                  ? `${pct}%${eta ? ` · ${eta}` : ""}${progress?.label ? ` · ${progress.label}` : ""}`
                  : t("ytFloat.expandHint")}
              </div>
            </div>
            <ChevronUp size={14} className="muted" style={{ flexShrink: 0 }} />
            {running ? (
              <button
                type="button"
                className="danger"
                onClick={(e) => {
                  e.stopPropagation();
                  void cancelActiveOrAll();
                }}
                title={t("ytFloat.cancelTitle")}
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  fontSize: "var(--fs-xs)",
                }}
              >
                <Square size={11} /> {t("ytFloat.cancel")}
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  clearFinished();
                }}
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

          {((!running && lastDone?.url) || recentRender) && (
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              {recentRender && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    recentRender.onOpen();
                  }}
                  title={t("ytFloat.openRenderCompleteTitle")}
                  style={{
                    fontSize: "var(--fs-xs)",
                    padding: "var(--space-1) var(--space-3)",
                  }}
                >
                  <FolderOpen size={12} />{" "}
                  {t("ytFloat.openRenderComplete", { count: recentRender.count })}
                </button>
              )}
              {!running && lastDone?.url && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void openUrl(lastDone.url!);
                  }}
                  style={{
                    fontSize: "var(--fs-xs)",
                    padding: "var(--space-1) var(--space-3)",
                  }}
                >
                  <ExternalLink size={12} /> {t("ytFloat.openOnYt")}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {minimizedSingle && (
        <div
          role="button"
          tabIndex={0}
          className={`yt-float-card ${minimizedSingle.uploading ? "is-running" : minimizedSingle.uploadedUrl ? "is-done" : ""}`}
          onClick={() => minimizedSingle.onRestore()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              minimizedSingle.onRestore();
            }
          }}
          title={t("ytFloat.restoreSingle")}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {minimizedSingle.uploading ? (
              <Loader2
                size={15}
                className="spin"
                style={{ color: "var(--accent)", flexShrink: 0 }}
              />
            ) : minimizedSingle.uploadedUrl ? (
              <CheckCircle2
                size={15}
                style={{ color: "var(--ok)", flexShrink: 0 }}
              />
            ) : (
              <Upload
                size={15}
                style={{ color: "var(--accent)", flexShrink: 0 }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {minimizedSingle.uploading
                  ? t("ytFloat.singleUploading", {
                      pct: minimizedSingle.pct,
                      title: minimizedSingle.title,
                    })
                  : minimizedSingle.uploadedUrl
                    ? t("ytFloat.singleDone", { title: minimizedSingle.title })
                    : t("ytFloat.singleMinimized", {
                        title: minimizedSingle.title,
                      })}
              </div>
              <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                {minimizedSingle.uploading && minimizedSingle.label
                  ? `${minimizedSingle.label} · ${t("ytFloat.restoreSingle")}`
                  : t("ytFloat.restoreSingle")}
              </div>
            </div>
            <Maximize2 size={13} className="muted" style={{ flexShrink: 0 }} />
            {minimizedSingle.uploadedUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void openUrl(minimizedSingle.uploadedUrl!);
                }}
                title={t("ytFloat.openOnYt")}
                style={{ padding: "3px 6px" }}
              >
                <ExternalLink size={12} />
              </button>
            )}
            {minimizedSingle.uploading && minimizedSingle.onCancel ? (
              <button
                type="button"
                className="danger"
                onClick={(e) => {
                  e.stopPropagation();
                  minimizedSingle.onCancel?.();
                }}
                title={t("ytFloat.cancelTitle")}
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  fontSize: "var(--fs-xs)",
                }}
              >
                <Square size={11} />
              </button>
            ) : (
              minimizedSingle.onClose && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    minimizedSingle.onClose?.();
                  }}
                  title={t("ytFloat.closeTitle")}
                  style={{ padding: "3px 6px" }}
                >
                  <X size={13} />
                </button>
              )
            )}
          </div>
          {minimizedSingle.uploading && (
            <div className="pct-progress-bar" style={{ height: 6 }}>
              <div
                className="pct-progress-fill"
                style={{ width: `${minimizedSingle.pct}%` }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
