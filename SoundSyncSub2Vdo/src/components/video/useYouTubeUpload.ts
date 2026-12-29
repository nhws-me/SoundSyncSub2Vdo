import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  youtubeAuthStatus,
  youtubeCancelUpload,
  youtubeListPlaylists,
  youtubeUploadVideo,
  type YouTubePlaylist,
  type YouTubeUploadProgress,
} from "../../lib/youtube/client";
import {
  buildTranscriptDescription,
  buildYouTubeTemplate,
  resolveCompletedVideoYouTubeTitle,
  truncateYouTubeDescription,
} from "../../lib/youtube/templates";
import {
  extractFileName,
  loadUploadHistory,
  saveUploadHistory,
  upsertUploadHistory,
  type YouTubeUploadHistoryEntry,
} from "../../lib/youtube/history";
import { buildScheduleIso } from "../../lib/youtube/schedule";
import {
  loadYouTubeUploadPrefs,
  resolveYouTubeUploadPrefs,
  saveYouTubeUploadPrefs,
  type YouTubePrivacyStatus,
} from "../../lib/youtube/prefs";
import { fileStem } from "../../lib/ambient/types";
import { flattenSingleLineTitle } from "../../lib/ambient/title";
import { useYouTubeQueueStore } from "../../state/youtubeQueue";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";

type UseYouTubeUploadArgs = {
  effectiveAudio: string;
  renderedTitle: string;
  title: string;
  completedFiles: string[];
  completedTranscripts: Record<string, string[]>;
  completedTitles?: Record<string, string>;
};

export function useYouTubeUpload({
  effectiveAudio,
  renderedTitle,
  title,
  completedFiles,
  completedTranscripts,
  completedTitles = {},
}: UseYouTubeUploadArgs) {
  const t = useT();
  const blocks = useAppStore((s) => s.blocks);
  const alignTranscript = useAppStore((s) => s.alignTranscript);
  const settings = useAppStore((s) => s.settings);
  const appendLog = useAppStore((s) => s.appendLog);

  const initialYtPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
    privacyStatus: settings.youtube?.defaultPrivacy,
    tags: settings.youtube?.defaultTags,
  });

  const [ytUploadFile, setYtUploadFile] = useState<string | null>(null);
  const [ytTitle, setYtTitle] = useState("");
  const [ytDesc, setYtDesc] = useState("");
  const [ytTags, setYtTags] = useState(initialYtPrefs.tags);
  const [ytPrivacy, setYtPrivacy] = useState<YouTubePrivacyStatus>(
    initialYtPrefs.privacyStatus,
  );
  const [ytCategory, setYtCategory] = useState(initialYtPrefs.categoryId);
  const [ytAutoThumbnail, setYtAutoThumbnail] = useState(
    initialYtPrefs.autoThumbnail,
  );
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistId, setYtPlaylistId] = useState<string>(
    initialYtPrefs.playlistId,
  );
  const [ytUploading, setYtUploading] = useState(false);
  const [ytProgress, setYtProgress] = useState<YouTubeUploadProgress | null>(null);
  const [ytUploadedUrl, setYtUploadedUrl] = useState<string | null>(null);
  const [ytConnectedChannel, setYtConnectedChannel] = useState<string | null>(null);
  const [ytMinimized, setYtMinimized] = useState(false);
  const [ytHistory, setYtHistory] = useState<YouTubeUploadHistoryEntry[]>(() =>
    loadUploadHistory(),
  );
  const [ytPublishAt, setYtPublishAt] = useState("");
  const [batchScheduleStart, setBatchScheduleStart] = useState("");
  const [batchScheduleDays, setBatchScheduleDays] = useState(1);

  const enqueueYouTube = useYouTubeQueueStore((s) => s.enqueue);
  const ytQueueItems = useYouTubeQueueStore((s) => s.items);
  const setMinimizedSingle = useYouTubeQueueStore((s) => s.setMinimizedSingle);

  useEffect(() => {
    if (!ytUploadFile || !ytMinimized) {
      setMinimizedSingle(null);
      return;
    }
    setMinimizedSingle({
      filePath: ytUploadFile,
      title: ytTitle.trim() || fileStem(ytUploadFile),
      uploading: ytUploading,
      pct: ytProgress?.pct ?? 0,
      label: ytProgress?.label,
      uploadedUrl: ytUploadedUrl,
      onRestore: () => {
        useAppStore.getState().setWorkspaceTab("video");
        setYtMinimized(false);
      },
      onCancel: ytUploading ? () => void youtubeCancelUpload() : undefined,
      onClose: !ytUploading
        ? () => {
            setYtUploadFile(null);
            setYtMinimized(false);
          }
        : undefined,
    });
  }, [
    ytUploadFile,
    ytMinimized,
    ytTitle,
    ytUploading,
    ytProgress,
    ytUploadedUrl,
    setMinimizedSingle,
  ]);

  useEffect(() => {
    return () => {
      setMinimizedSingle(null);
    };
  }, [setMinimizedSingle]);

  const openYouTubeModal = (filePath: string) => {
    const origStem = effectiveAudio ? fileStem(effectiveAudio) : "";
    const ytCfg = settings.youtube;
    const batchLines = completedTranscripts[filePath];
    const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
    const recordedBatchTitle = completedTitles[filePath];
    const isBatchResult =
      Boolean(recordedBatchTitle) || completedFiles.length > 1 || hasScopedLines;
    const preferredTitle = resolveCompletedVideoYouTubeTitle({
      filePath,
      batchTitle: recordedBatchTitle,
      renderedTitle,
      formTitle: title,
      origStem,
      isBatchResult,
    });
    const baseDesc = hasScopedLines
      ? buildTranscriptDescription(
          "",
          batchLines!,
          ytCfg?.defaultDescription?.trim() ?? "",
        )
      : ytCfg?.defaultDescription?.trim() ||
        buildTranscriptDescription(
          alignTranscript,
          blocks.map((b) => b.text),
          "",
        );
    const resolvedPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
      privacyStatus: ytCfg?.defaultPrivacy,
      tags: ytCfg?.defaultTags,
    });
    const tpl = buildYouTubeTemplate(
      filePath,
      preferredTitle,
      baseDesc,
      resolvedPrefs.tags,
    );
    setYtUploadFile(filePath);
    setYtMinimized(false);
    setYtTitle(preferredTitle);
    setYtDesc(tpl.description);
    setYtTags(tpl.tags);
    setYtPrivacy(resolvedPrefs.privacyStatus);
    setYtCategory(resolvedPrefs.categoryId);
    setYtPlaylistId(resolvedPrefs.playlistId);
    setYtAutoThumbnail(resolvedPrefs.autoThumbnail);
    setYtPublishAt("");
    setYtProgress(null);
    setYtUploadedUrl(null);
    setYtConnectedChannel(null);
    void youtubeAuthStatus()
      .then((st) => {
        setYtConnectedChannel(
          st.connected ? st.channelTitle || t("video.ytConnected") : "",
        );
        if (st.connected) {
          void youtubeListPlaylists(settings.alignment.pythonPath)
            .then((pls) => setYtPlaylists(pls))
            .catch(() => {});
        }
      })
      .catch(() => setYtConnectedChannel(""));
  };

  const enqueueSingleYouTubeUpload = () => {
    if (!ytUploadFile) return;
    saveYouTubeUploadPrefs({
      categoryId: ytCategory,
      privacyStatus: ytPrivacy,
      playlistId: ytPlaylistId,
      autoThumbnail: ytAutoThumbnail,
      tags: ytTags,
    });
    const tags = ytTags
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const publishIso = buildScheduleIso(ytPublishAt, 0, 0);
    enqueueYouTube([
      {
        filePath: ytUploadFile,
        title: ytTitle.trim() || fileStem(ytUploadFile),
        description: truncateYouTubeDescription(ytDesc),
        tags,
        privacyStatus: ytPrivacy,
        categoryId: ytCategory,
        autoThumbnail: ytAutoThumbnail,
        playlistId: ytPlaylistId || undefined,
        publishAt: publishIso,
      },
    ]);
    toast.info(t("video.ytQueuedToast", { title: ytTitle.trim() || fileStem(ytUploadFile) }));
    setYtUploadFile(null);
  };

  const enqueueAllCompletedYouTube = () => {
    if (completedFiles.length === 0) return;
    const ytCfg = settings.youtube;
    const resolvedPrefs = resolveYouTubeUploadPrefs(loadYouTubeUploadPrefs(), {
      privacyStatus: ytCfg?.defaultPrivacy,
      tags: ytCfg?.defaultTags,
    });
    const origStem = effectiveAudio ? fileStem(effectiveAudio) : "";
    const items = completedFiles.map((filePath, idx) => {
      const batchLines = completedTranscripts[filePath];
      const hasScopedLines = Boolean(batchLines && batchLines.length > 0);
      const recordedBatchTitle = completedTitles[filePath];
      const isBatchResult =
        Boolean(recordedBatchTitle) || completedFiles.length > 1 || hasScopedLines;
      const uploadTitle = resolveCompletedVideoYouTubeTitle({
        filePath,
        batchTitle: recordedBatchTitle,
        renderedTitle,
        formTitle: title,
        origStem,
        isBatchResult,
      });
      const baseDesc = hasScopedLines
        ? buildTranscriptDescription(
            "",
            batchLines!,
            ytCfg?.defaultDescription?.trim() ?? "",
          )
        : ytCfg?.defaultDescription?.trim() ?? "";
      const tpl = buildYouTubeTemplate(
        filePath,
        uploadTitle,
        baseDesc,
        resolvedPrefs.tags,
      );
      const tags = tpl.tags
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const publishIso = buildScheduleIso(batchScheduleStart, idx, batchScheduleDays);
      return {
        filePath,
        title: uploadTitle,
        description: tpl.description,
        tags,
        privacyStatus: resolvedPrefs.privacyStatus,
        categoryId: resolvedPrefs.categoryId,
        autoThumbnail: resolvedPrefs.autoThumbnail,
        playlistId: resolvedPrefs.playlistId || undefined,
        publishAt: publishIso,
      };
    });
    enqueueYouTube(items);
    toast.ok(t("video.ytQueuedManyToast", { count: items.length }));
  };

  const runYouTubeUpload = async () => {
    if (!ytUploadFile || ytUploading) return;
    saveYouTubeUploadPrefs({
      categoryId: ytCategory,
      privacyStatus: ytPrivacy,
      playlistId: ytPlaylistId,
      autoThumbnail: ytAutoThumbnail,
      tags: ytTags,
    });
    setYtUploading(true);
    setYtProgress({ pct: 0, label: t("ytFloat.connecting") });
    setYtUploadedUrl(null);
    const unlisten = await listen<YouTubeUploadProgress>(
      "youtube-upload-progress",
      (e) => setYtProgress(e.payload),
    );
    try {
      const tags = ytTags
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await youtubeUploadVideo(
        settings.alignment.pythonPath,
        ytUploadFile,
        ytTitle.trim() || fileStem(ytUploadFile),
        truncateYouTubeDescription(ytDesc),
        tags,
        ytPrivacy,
        {
          categoryId: ytCategory,
          defaultLanguage: "th",
          madeForKids: false,
          autoThumbnail: ytAutoThumbnail,
          playlistId: ytPlaylistId || undefined,
          publishAt: buildScheduleIso(ytPublishAt, 0, 0),
        },
      );
      setYtUploadedUrl(res.url);
      const nextHistory = upsertUploadHistory(ytHistory, {
        filePath: ytUploadFile,
        fileName: extractFileName(ytUploadFile),
        title: ytTitle.trim() || fileStem(ytUploadFile),
        videoId: res.videoId,
        url: res.url,
        uploadedAt: new Date().toISOString(),
      });
      setYtHistory(nextHistory);
      saveUploadHistory(nextHistory);
      if (res.thumbnailApplied) {
        appendLog(t("video.ytThumbOk"), "ok");
      } else if (res.thumbnailWarning) {
        appendLog(`[YouTube Thumbnail] ${res.thumbnailWarning}`, "info");
      }
      if (res.playlistAdded) {
        appendLog(t("video.ytPlaylistOk"), "ok");
      } else if (res.playlistWarning) {
        appendLog(`[YouTube Playlist] ${res.playlistWarning}`, "info");
      }
      appendLog(t("video.ytUploadOkLog", { url: res.url }), "ok");
      toast.ok(t("video.ytUploadOkToast", { id: res.videoId }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      appendLog(t("video.ytUploadFailLog", { msg }), "err");
      toast.err(msg);
    } finally {
      unlisten();
      setYtUploading(false);
    }
  };

  const openTikTokHelper = async (filePath: string) => {
    const stem = flattenSingleLineTitle(renderedTitle) || fileStem(filePath);
    const defaultCaption = (settings.tiktok?.defaultCaption ?? "").trim();
    const rawHashtags = settings.tiktok?.defaultHashtags ?? "#ธรรมะ #เคสสตั๊ดดี้";
    const tagText = rawHashtags
      .split(/[\n,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s.startsWith("#") ? s : `#${s}`))
      .join(" ");
    const captionText = [stem, defaultCaption, tagText].filter(Boolean).join(" ");
    try {
      await navigator.clipboard.writeText(captionText);
      toast.ok(t("video.tiktokCopiedToast"));
    } catch {
      toast.info(t("video.tiktokOpenedToast"));
    }
    try {
      await revealItemInDir(filePath);
    } catch {
      // ignore reveal error
    }
    try {
      await openUrl("https://www.tiktok.com/tiktokstudio/upload");
    } catch {
      window.open("https://www.tiktok.com/tiktokstudio/upload", "_blank", "noopener");
    }
  };

  return {
    ytUploadFile,
    setYtUploadFile,
    ytTitle,
    setYtTitle,
    ytDesc,
    setYtDesc,
    ytTags,
    setYtTags,
    ytPrivacy,
    setYtPrivacy,
    ytCategory,
    setYtCategory,
    ytAutoThumbnail,
    setYtAutoThumbnail,
    ytPlaylists,
    ytPlaylistId,
    setYtPlaylistId,
    ytUploading,
    ytProgress,
    ytUploadedUrl,
    ytConnectedChannel,
    ytMinimized,
    setYtMinimized,
    ytHistory,
    ytPublishAt,
    setYtPublishAt,
    batchScheduleStart,
    setBatchScheduleStart,
    batchScheduleDays,
    setBatchScheduleDays,
    ytQueueItems,
    openYouTubeModal,
    enqueueSingleYouTubeUpload,
    enqueueAllCompletedYouTube,
    runYouTubeUpload,
    openTikTokHelper,
  };
}
