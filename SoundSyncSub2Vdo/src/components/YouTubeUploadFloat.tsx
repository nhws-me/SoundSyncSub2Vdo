import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FolderOpen,
  Loader2,
  Maximize2,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  useYouTubeQueueStore,
  type YouTubeQueueItem,
} from "../state/youtubeQueue";
import { extractFileName } from "../lib/youtube/history";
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

  const statusLabel = (status: YouTubeQueueItem["status"]) => {
    switch (status) {
      case "queued":
        return t("ytFloat.statusQueued");
      case "uploading":
        return t("ytFloat.statusUploading");
      case "done":
        return t("ytFloat.statusDone");
      case "error":
        return t("ytFloat.statusError");
      case "cancelled":
        return t("ytFloat.statusCancelled");
    }
  };

  const renderItemIcon = (status: YouTubeQueueItem["status"]) => {
    switch (status) {
      case "queued":
        return <Clock size={14} className="muted" style={{ flexShrink: 0 }} />;
      case "uploading":
        return (
          <Loader2
            size={14}
            className="spin"
            style={{ color: "var(--accent)", flexShrink: 0 }}
          />
        );
      case "done":
        return (
          <CheckCircle2
            size={14}
            style={{ color: "var(--ok)", flexShrink: 0 }}
          />
        );
      case "error":
        return (
          <AlertCircle
            size={14}
            style={{ color: "var(--err)", flexShrink: 0 }}
          />
        );
      case "cancelled":
        return (
          <XCircle size={14} className="muted" style={{ flexShrink: 0 }} />
        );
    }
  };

  return (
    <div
      ref={containerRef}
      className="yt-float-stack"
      role="status"
      aria-live="polite"
    >
      {items.length > 0 && expanded && (
        <div className="yt-float-panel">
          <div className="yt-float-panel-header">
            <div className="yt-float-panel-title">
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
              <span>{t("ytFloat.queueTitle")}</span>
              <span className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                ({doneCount}/{items.length}
                {errorCount > 0 ? ` · ${errorCount} !` : ""})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              title={t("ytFloat.collapse")}
              style={{ padding: "3px 6px" }}
            >
              <ChevronDown size={14} />
            </button>
          </div>

          <div className="yt-float-list">
            {items.map((item) => {
              const isActive = item.id === activeId && item.status === "uploading";
              return (
                <div
                  key={item.id}
                  className={`yt-float-item yt-float-item-${item.status}`}
                >
                  <div className="yt-float-item-top">
                    {renderItemIcon(item.status)}
                    <div className="yt-float-item-main">
                      <div className="yt-float-item-title" title={item.title}>
                        {item.title}
                      </div>
                      <div className="yt-float-item-meta muted">
                        <span className="yt-float-item-status">
                          {statusLabel(item.status)}
                        </span>
                        <span>·</span>
                        <span
                          className="yt-float-item-file"
                          title={item.filePath}
                        >
                          {extractFileName(item.filePath)}
                        </span>
                      </div>
                    </div>
                    <div className="yt-float-item-actions">
                      {item.status === "done" && item.url && (
                        <button
                          type="button"
                          onClick={() => void openUrl(item.url!)}
                          title={t("ytFloat.openOnYt")}
                          style={{
                            padding: "var(--space-1) var(--space-2)",
                            fontSize: "var(--fs-xs)",
                          }}
                        >
                          <ExternalLink size={12} />
                        </button>
                      )}
                      {item.status === "queued" && (
                        <button
                          type="button"
                          onClick={() => cancelItem(item.id)}
                          title={t("ytFloat.cancelItem")}
                          style={{ padding: "3px 6px" }}
                        >
                          <X size={12} />
                        </button>
                      )}
                      {(item.status === "done" ||
                        item.status === "error" ||
                        item.status === "cancelled") && (
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          title={t("ytFloat.removeItem")}
                          style={{ padding: "3px 6px" }}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isActive && (
                    <div className="yt-float-item-progress">
                      <div className="pct-progress-bar" style={{ height: 5 }}>
                        <div
                          className="pct-progress-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                        {pct}%{eta ? ` · ${eta}` : ""}
                        {progress?.label ? ` · ${progress.label}` : ""}
                      </div>
                    </div>
                  )}

                  {item.status === "error" && item.error && (
                    <div className="yt-float-error">{item.error}</div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="yt-float-panel-footer">
            {running && (
              <button
                type="button"
                className="danger"
                onClick={() => void cancelActiveOrAll()}
                style={{
                  padding: "var(--space-1) var(--space-3)",
                  fontSize: "var(--fs-xs)",
                }}
              >
                <Square size={11} /> {t("ytFloat.cancelAll")}
              </button>
            )}
            {recentRender && (
              <button
                type="button"
                onClick={() => recentRender.onOpen()}
                title={t("ytFloat.openRenderCompleteTitle")}
                style={{
                  padding: "var(--space-1) var(--space-3)",
                  fontSize: "var(--fs-xs)",
                }}
              >
                <FolderOpen size={12} />{" "}
                {t("ytFloat.openRenderComplete", { count: recentRender.count })}
              </button>
            )}
            <span className="spacer" />
            {hasFinished && (
              <button
                type="button"
                onClick={clearFinished}
                style={{
                  padding: "var(--space-1) var(--space-3)",
                  fontSize: "var(--fs-xs)",
                }}
              >
                <Trash2 size={12} /> {t("ytFloat.clearFinished")}
              </button>
            )}
          </div>
        </div>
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
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "wrap" }}>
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
