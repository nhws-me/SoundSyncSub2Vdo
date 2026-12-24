import { openUrl } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Square,
  Upload,
} from "lucide-react";
import {
  youtubeCancelUpload,
  type YouTubePlaylist,
  type YouTubeUploadProgress,
} from "../../lib/youtube/client";
import {
  buildTranscriptDescription,
  YOUTUBE_MAX_DESCRIPTION_CHARS,
} from "../../lib/youtube/templates";
import {
  findUploadedEntry,
  type YouTubeUploadHistoryEntry,
} from "../../lib/youtube/history";
import {
  saveYouTubeUploadPrefs,
  type YouTubePrivacyStatus,
} from "../../lib/youtube/prefs";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";

type YouTubeMinimizedBannerProps = {
  ytTitle: string;
  ytUploading: boolean;
  ytProgress: YouTubeUploadProgress | null;
  ytUploadedUrl: string | null;
  onRestore: () => void;
  onClose: () => void;
};

export function YouTubeMinimizedBanner({
  ytTitle,
  ytUploading,
  ytProgress,
  ytUploadedUrl,
  onRestore,
  onClose,
}: YouTubeMinimizedBannerProps) {
  const t = useT();

  return (
    <div
      className="video-missing-banner"
      role="status"
      style={{
        justifyContent: "space-between",
        alignItems: "center",
        gap: 10,
        background: "color-mix(in srgb, var(--accent) 14%, var(--bg-raised))",
        borderColor: "var(--accent)",
        color: "var(--text)",
      }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        {ytUploading ? (
          <Loader2 size={14} className="spin" />
        ) : ytUploadedUrl ? (
          <CheckCircle2 size={14} style={{ color: "var(--accent)" }} />
        ) : (
          <Upload size={14} />
        )}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {ytUploading
            ? t("video.ytMinUploading", { pct: ytProgress?.pct ?? 0, title: ytTitle })
            : ytUploadedUrl
              ? t("video.ytMinDone", { title: ytTitle })
              : `YouTube: ${ytTitle}`}
        </span>
      </span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
        {ytUploadedUrl && (
          <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
            <ExternalLink size={12} /> {t("ytFloat.openOnYt")}
          </button>
        )}
        <button type="button" onClick={onRestore}>
          {t("video.showWindow")}
        </button>
        {ytUploading ? (
          <button
            type="button"
            className="danger"
            onClick={() => void youtubeCancelUpload()}
          >
            {t("video.cancel")}
          </button>
        ) : (
          <button type="button" onClick={onClose}>
            {t("video.close")}
          </button>
        )}
      </span>
    </div>
  );
}

type YouTubeUploadModalProps = {
  ytUploadFile: string;
  ytConnectedChannel: string | null;
  ytHistory: YouTubeUploadHistoryEntry[];
  completedTranscripts: Record<string, string[]>;
  ytTitle: string;
  onChangeYtTitle: (v: string) => void;
  ytDesc: string;
  onChangeYtDesc: (v: string) => void;
  ytTags: string;
  onChangeYtTags: (v: string) => void;
  ytPrivacy: YouTubePrivacyStatus;
  onChangeYtPrivacy: (v: YouTubePrivacyStatus) => void;
  ytCategory: string;
  onChangeYtCategory: (v: string) => void;
  ytPlaylists: YouTubePlaylist[];
  ytPlaylistId: string;
  onChangeYtPlaylistId: (v: string) => void;
  ytPublishAt: string;
  onChangeYtPublishAt: (v: string) => void;
  ytAutoThumbnail: boolean;
  onChangeYtAutoThumbnail: (v: boolean) => void;
  ytUploading: boolean;
  ytProgress: YouTubeUploadProgress | null;
  ytUploadedUrl: string | null;
  onMinimize: () => void;
  onClose: () => void;
  onEnqueueSingle: () => void;
  onStartUpload: () => void;
};

export function YouTubeUploadModal({
  ytUploadFile,
  ytConnectedChannel,
  ytHistory,
  completedTranscripts,
  ytTitle,
  onChangeYtTitle,
  ytDesc,
  onChangeYtDesc,
  ytTags,
  onChangeYtTags,
  ytPrivacy,
  onChangeYtPrivacy,
  ytCategory,
  onChangeYtCategory,
  ytPlaylists,
  ytPlaylistId,
  onChangeYtPlaylistId,
  ytPublishAt,
  onChangeYtPublishAt,
  ytAutoThumbnail,
  onChangeYtAutoThumbnail,
  ytUploading,
  ytProgress,
  ytUploadedUrl,
  onMinimize,
  onClose,
  onEnqueueSingle,
  onStartUpload,
}: YouTubeUploadModalProps) {
  const t = useT();
  const blocks = useAppStore((s) => s.blocks);
  const alignTranscript = useAppStore((s) => s.alignTranscript);

  const prevUpload = findUploadedEntry(ytHistory, ytUploadFile);

  return (
    <div className="modal-backdrop" style={{ zIndex: 1200 }}>
      <div
        className="modal modal-narrow"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 520 }}
      >
        <h2>
          <Upload size={16} /> {t("video.ytModalTitle")}
        </h2>
        {ytConnectedChannel === "" && (
          <div className="video-missing-banner" style={{ margin: "8px 0 0" }}>
            <span>{t("video.ytNotConnectedWarn")}</span>
          </div>
        )}
        {ytConnectedChannel && (
          <div className="muted video-hint-sm" style={{ marginTop: "var(--space-1)" }}>
            {t("video.ytChannelLabel")} <strong>{ytConnectedChannel}</strong>
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)", marginTop: "var(--space-3)" }}>
          <div className="muted video-hint-sm">
            {t("video.ytFileLabel")} <strong>{ytUploadFile.split(/[\\/]/).pop()}</strong>
          </div>
          {prevUpload && !ytUploadedUrl && (
            <div
              className="video-missing-banner"
              style={{
                margin: 0,
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span>{t("video.ytDupWarn")}</span>
              <button type="button" onClick={() => void openUrl(prevUpload.url)}>
                <ExternalLink size={12} /> {t("video.ytViewOriginal")}
              </button>
            </div>
          )}
          <label>
            <span>{t("video.ytTitleField")}</span>
            <input
              type="text"
              value={ytTitle}
              onChange={(e) => onChangeYtTitle(e.target.value)}
              disabled={ytUploading}
            />
          </label>
          <label>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span>
                {t("video.ytDescField")}{" "}
                <span className="muted video-hint-xs">
                  ({ytDesc.length.toLocaleString()} /{" "}
                  {YOUTUBE_MAX_DESCRIPTION_CHARS.toLocaleString()})
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  const batchLines = completedTranscripts[ytUploadFile];
                  const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
                  const sourceTranscript = hasScopedLines ? "" : alignTranscript;
                  const sourceLines = hasScopedLines
                    ? batchLines!
                    : blocks.map((b) => b.text);
                  const rawLen = (
                    sourceTranscript.trim() ||
                    sourceLines
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .join("\n")
                  ).length;
                  const filled = buildTranscriptDescription(
                    sourceTranscript,
                    sourceLines,
                  );
                  onChangeYtDesc(filled);
                  if (rawLen > YOUTUBE_MAX_DESCRIPTION_CHARS) {
                    toast.info(
                      t("video.ytDescTruncated", {
                        max: YOUTUBE_MAX_DESCRIPTION_CHARS.toLocaleString(),
                      }),
                    );
                  }
                }}
                disabled={
                  ytUploading ||
                  (!completedTranscripts[ytUploadFile]?.length &&
                    !alignTranscript.trim() &&
                    blocks.length === 0)
                }
                title={t("video.ytFillDescHint")}
                className="video-btn-compact"
              >
                <FileText size={12} /> {t("video.ytFillDescBtn")}
              </button>
            </div>
            <textarea
              rows={4}
              maxLength={YOUTUBE_MAX_DESCRIPTION_CHARS}
              value={ytDesc}
              onChange={(e) =>
                onChangeYtDesc(
                  e.target.value.slice(0, YOUTUBE_MAX_DESCRIPTION_CHARS),
                )
              }
              disabled={ytUploading}
            />
          </label>
          <div className="align-grid">
            <label>
              <span>{t("video.ytTagsField")}</span>
              <input
                type="text"
                value={ytTags}
                onChange={(e) => {
                  const val = e.target.value;
                  onChangeYtTags(val);
                  saveYouTubeUploadPrefs({ tags: val });
                }}
                disabled={ytUploading}
              />
            </label>
            <label>
              <span>{t("video.ytPrivacyField")}</span>
              <select
                value={ytPrivacy}
                onChange={(e) => {
                  const val = e.target.value as YouTubePrivacyStatus;
                  onChangeYtPrivacy(val);
                  saveYouTubeUploadPrefs({ privacyStatus: val });
                }}
                disabled={ytUploading}
              >
                <option value="private">{t("settings.accPrivacyPrivate")}</option>
                <option value="unlisted">{t("settings.accPrivacyUnlisted")}</option>
                <option value="public">{t("settings.accPrivacyPublic")}</option>
              </select>
            </label>
          </div>
          <div className="align-grid">
            <label>
              <span>{t("video.ytCategoryField")}</span>
              <select
                value={ytCategory}
                onChange={(e) => {
                  const val = e.target.value;
                  onChangeYtCategory(val);
                  saveYouTubeUploadPrefs({ categoryId: val });
                }}
                disabled={ytUploading}
              >
                <option value="22">{t("video.ytCatPeople")}</option>
                <option value="27">{t("video.ytCatEdu")}</option>
                <option value="29">{t("video.ytCatNonprofit")}</option>
                <option value="24">{t("video.ytCatEnt")}</option>
              </select>
            </label>
            <div className="muted video-hint-xs" style={{ alignSelf: "end", paddingBottom: "var(--space-2)" }}>
              {t("video.ytMetaLine")} <strong>{t("video.ytMetaLang")}</strong> · Made for Kids: <strong>{t("video.ytMetaNo")}</strong>
            </div>
          </div>
          <label>
            <span>{t("video.ytPlaylistField")}</span>
            <select
              value={ytPlaylistId}
              onChange={(e) => {
                const val = e.target.value;
                onChangeYtPlaylistId(val);
                saveYouTubeUploadPrefs({ playlistId: val });
              }}
              disabled={ytUploading}
            >
              <option value="">{t("video.ytNoPlaylist")}</option>
              {ytPlaylists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("video.ytScheduleField")}</span>
            <input
              type="datetime-local"
              value={ytPublishAt}
              onChange={(e) => onChangeYtPublishAt(e.target.value)}
              disabled={ytUploading}
            />
          </label>
          <label className="ambient-check-item">
            <input
              type="checkbox"
              checked={ytAutoThumbnail}
              disabled={ytUploading}
              onChange={(e) => {
                const checked = e.target.checked;
                onChangeYtAutoThumbnail(checked);
                saveYouTubeUploadPrefs({ autoThumbnail: checked });
              }}
            />
            <span>{t("video.ytAutoThumb")}</span>
          </label>

          {ytProgress && (
            <div className="pct-progress-wrap">
              <div className="pct-progress-bar">
                <div
                  className="pct-progress-fill"
                  style={{ width: `${ytProgress.pct}%` }}
                />
              </div>
              <span className="pct-progress-text">
                {ytProgress.pct}% · {ytProgress.label}
              </span>
            </div>
          )}

          {ytUploadedUrl && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--accent)", background: "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" }}>
              <CheckCircle2 size={15} style={{ color: "var(--accent)" }} />
              <span className="video-uploaded-url">{ytUploadedUrl}</span>
              <button type="button" onClick={() => void openUrl(ytUploadedUrl)}>
                <ExternalLink size={13} /> {t("ytFloat.openOnYt")}
              </button>
            </div>
          )}
        </div>

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            onClick={onMinimize}
            title={t("video.ytBgHint")}
          >
            {t("video.ytBgBtn")}
          </button>
          <span className="spacer" />
          {ytUploading ? (
            <button
              type="button"
              className="danger"
              onClick={() => void youtubeCancelUpload()}
            >
              <Square size={13} /> {t("video.ytCancelBtn")}
            </button>
          ) : (
            <button type="button" onClick={onClose}>
              {t("video.close")}
            </button>
          )}
          <button
            type="button"
            disabled={ytUploading || !ytTitle.trim()}
            onClick={onEnqueueSingle}
            title={t("video.ytQueueBgHint")}
          >
            {t("video.ytQueueBgBtn")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={ytUploading || !ytTitle.trim()}
            onClick={onStartUpload}
          >
            {ytUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
            {ytUploading ? t("video.ytUploadingBtn") : t("video.ytStartBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
