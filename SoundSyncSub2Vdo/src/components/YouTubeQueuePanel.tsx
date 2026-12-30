import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FolderOpen,
  Loader2,
  Square,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { extractFileName } from "../lib/youtube/history";
import type { YouTubeUploadProgress } from "../lib/youtube/client";
import type { YouTubeQueueItem } from "../state/youtubeQueue";
import { useT } from "../state/useT";

interface YouTubeQueuePanelProps {
  items: YouTubeQueueItem[];
  activeId: string | null;
  running: boolean;
  doneCount: number;
  errorCount: number;
  hasFinished: boolean;
  pct: number;
  eta: string;
  progress: YouTubeUploadProgress | null;
  recentRender: { count: number; onOpen: () => void } | null;
  onCollapse: () => void;
  onCancelItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onCancelAll: () => void;
  onClearFinished: () => void;
}

export function YouTubeQueuePanel({
  items,
  activeId,
  running,
  doneCount,
  errorCount,
  hasFinished,
  pct,
  eta,
  progress,
  recentRender,
  onCollapse,
  onCancelItem,
  onRemoveItem,
  onCancelAll,
  onClearFinished,
}: YouTubeQueuePanelProps) {
  const t = useT();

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
          onClick={onCollapse}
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
                    <span className="yt-float-item-file" title={item.filePath}>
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
                      onClick={() => onCancelItem(item.id)}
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
                      onClick={() => onRemoveItem(item.id)}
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
            onClick={onCancelAll}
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
            onClick={onClearFinished}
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
  );
}
