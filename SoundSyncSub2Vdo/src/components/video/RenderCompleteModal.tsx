import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { CheckCircle2, FolderOpen, Share2, Upload } from "lucide-react";
import { useT } from "../../state/useT";
import {
  findUploadedEntry,
  type YouTubeUploadHistoryEntry,
} from "../../lib/youtube/history";
import type { YouTubeQueueItem } from "../../state/youtubeQueue";

type RenderCompleteModalProps = {
  completedFiles: string[];
  ytHistory: YouTubeUploadHistoryEntry[];
  ytQueueItems: YouTubeQueueItem[];
  batchScheduleStart: string;
  onChangeBatchScheduleStart: (value: string) => void;
  batchScheduleDays: number;
  onChangeBatchScheduleDays: (days: number) => void;
  onOpenYouTube: (filePath: string) => void;
  onOpenTikTok: (filePath: string) => void;
  onQueueAllYouTube: () => void;
  onClose: () => void;
};

export function RenderCompleteModal({
  completedFiles,
  ytHistory,
  ytQueueItems,
  batchScheduleStart,
  onChangeBatchScheduleStart,
  batchScheduleDays,
  onChangeBatchScheduleDays,
  onOpenYouTube,
  onOpenTikTok,
  onQueueAllYouTube,
  onClose,
}: RenderCompleteModalProps) {
  const t = useT();

  return (
    <div className="modal-backdrop">
      <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()}>
        <h2>
          <CheckCircle2 size={18} style={{ color: "var(--ok)" }} />{" "}
          {t("video.renderCompleteTitle")}
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 240, overflowY: "auto" }}>
          {completedFiles.map((file) => {
            const uploaded = findUploadedEntry(ytHistory, file);
            return (
              <div
                key={file}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg-raised)",
                }}
              >
                <span className="video-completed-name" title={file}>
                  {file.split(/[\\/]/).pop()}
                </span>
                {uploaded && (
                  <button
                    type="button"
                    className="video-uploaded-badge"
                    onClick={() => void openUrl(uploaded.url)}
                    title={t("video.uploadedTitle", { url: uploaded.url })}
                  >
                    {t("video.uploadedBadge")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenYouTube(file)}
                  title={t("video.uploadYtHint")}
                >
                  <Upload size={13} /> YouTube
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTikTok(file)}
                  title={t("video.tiktokHint")}
                >
                  <Share2 size={13} /> TikTok
                </button>
                <button
                  type="button"
                  onClick={() => void revealItemInDir(file)}
                >
                  <FolderOpen size={13} /> {t("video.folderBtn")}
                </button>
              </div>
            );
          })}
        </div>
        {completedFiles.length > 1 && (
          <div
            style={{
              marginTop: 10,
              padding: "8px 10px",
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--bg-raised)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div className="video-batch-yt-title">
              {t("video.batchYtTitle", { count: completedFiles.length })}
            </div>
            <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center", flexWrap: "wrap" }}>
              <label className="video-batch-yt-field">
                <span>{t("video.scheduleStart")}</span>
                <input
                  type="datetime-local"
                  value={batchScheduleStart}
                  onChange={(e) => onChangeBatchScheduleStart(e.target.value)}
                />
              </label>
              {batchScheduleStart && (
                <label className="video-batch-yt-field">
                  <span>{t("video.intervalLabel")}</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={batchScheduleDays}
                    onChange={(e) =>
                      onChangeBatchScheduleDays(Math.max(1, Number(e.target.value) || 1))
                    }
                    style={{ width: 52 }}
                  />
                  <span>{t("video.daysPerEp")}</span>
                </label>
              )}
              <button
                type="button"
                className="primary"
                onClick={onQueueAllYouTube}
                style={{ marginLeft: "auto" }}
              >
                <Upload size={13} /> {t("video.queueAllYt")}
              </button>
            </div>
          </div>
        )}
        <div className="modal-actions" style={{ marginTop: 14 }}>
          {ytQueueItems.length > 0 && (
            <span className="muted video-hint-xs">
              {t("video.ytQueueCount", {
                done: ytQueueItems.filter((it) => it.status === "done").length,
                total: ytQueueItems.length,
              })}
            </span>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            {t("video.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
