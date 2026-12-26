import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import {
  youtubeCancelUpload,
  youtubeUploadVideo,
  type YouTubeUploadProgress,
} from "../lib/youtube/client";
import {
  extractFileName,
  loadUploadHistory,
  saveUploadHistory,
  upsertUploadHistory,
} from "../lib/youtube/history";
import { useAppStore } from "./store";
import { translate } from "../lib/i18n";
import { toast } from "./toasts";

export interface YouTubeQueueItem {
  id: string;
  filePath: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: "private" | "unlisted" | "public";
  categoryId: string;
  autoThumbnail: boolean;
  playlistId?: string;
  publishAt?: string;
  status: "queued" | "uploading" | "done" | "error" | "cancelled";
  url?: string;
  error?: string;
}

export interface MinimizedSingleUpload {
  filePath: string;
  title: string;
  uploading: boolean;
  pct: number;
  label?: string;
  uploadedUrl?: string | null;
  onRestore: () => void;
  onCancel?: () => void;
  onClose?: () => void;
}

export interface RecentRenderLink {
  count: number;
  onOpen: () => void;
}

interface YouTubeQueueState {
  items: YouTubeQueueItem[];
  activeId: string | null;
  progress: YouTubeUploadProgress | null;
  startedAt: number | null;
  running: boolean;
  cancelRequested: boolean;
  minimizedSingle: MinimizedSingleUpload | null;
  recentRender: RecentRenderLink | null;
  floatHeight: number;
  enqueue: (items: Omit<YouTubeQueueItem, "id" | "status">[]) => void;
  cancelActiveOrAll: () => Promise<void>;
  cancelItem: (id: string) => void;
  removeItem: (id: string) => void;
  clearFinished: () => void;
  setMinimizedSingle: (info: MinimizedSingleUpload | null) => void;
  setRecentRender: (link: RecentRenderLink | null) => void;
  setFloatHeight: (height: number) => void;
}

let seq = 0;

export const useYouTubeQueueStore = create<YouTubeQueueState>((set, get) => ({
  items: [],
  activeId: null,
  progress: null,
  startedAt: null,
  running: false,
  cancelRequested: false,
  minimizedSingle: null,
  recentRender: null,
  floatHeight: 0,

  enqueue: (newItems) => {
    const wrapped: YouTubeQueueItem[] = newItems.map((it) => ({
      ...it,
      id: `yt-${Date.now()}-${++seq}`,
      status: "queued",
    }));
    set((s) => ({
      items: [...s.items, ...wrapped],
      cancelRequested: false,
    }));
    if (!get().running) {
      void processQueue();
    }
  },

  cancelActiveOrAll: async () => {
    set((s) => ({
      cancelRequested: true,
      items: s.items.map((it) =>
        it.status === "queued" ? { ...it, status: "cancelled" } : it,
      ),
    }));
    await youtubeCancelUpload().catch(() => {});
  },

  cancelItem: (id) => {
    set((s) => ({
      items: s.items.map((it) =>
        it.id === id && it.status === "queued"
          ? { ...it, status: "cancelled" }
          : it,
      ),
    }));
  },

  removeItem: (id) => {
    set((s) => ({
      items: s.items.filter((it) => it.id !== id || it.status === "uploading"),
    }));
  },

  clearFinished: () => {
    set((s) => ({
      items: s.items.filter(
        (it) => it.status === "queued" || it.status === "uploading",
      ),
    }));
  },

  setMinimizedSingle: (info) => {
    set({ minimizedSingle: info });
  },

  setRecentRender: (link) => {
    set({ recentRender: link });
  },

  setFloatHeight: (height) => {
    if (get().floatHeight !== height) {
      set({ floatHeight: height });
    }
  },
}));

async function processQueue() {
  if (useYouTubeQueueStore.getState().running) return;
  useYouTubeQueueStore.setState({ running: true, cancelRequested: false });

  const unlisten = await listen<YouTubeUploadProgress>(
    "youtube-upload-progress",
    (e) => {
      useYouTubeQueueStore.setState({ progress: e.payload });
    },
  );

  try {
    while (true) {
      const state = useYouTubeQueueStore.getState();
      if (state.cancelRequested) break;
      const next = state.items.find((it) => it.status === "queued");
      if (!next) break;

      useYouTubeQueueStore.setState((s) => ({
        activeId: next.id,
        startedAt: Date.now(),
        progress: { pct: 0, label: translate(useAppStore.getState().settings.uiLanguage, "ytFloat.connecting") },
        items: s.items.map((it) =>
          it.id === next.id ? { ...it, status: "uploading" } : it,
        ),
      }));

      const appState = useAppStore.getState();
      try {
        const res = await youtubeUploadVideo(
          appState.settings.alignment.pythonPath,
          next.filePath,
          next.title,
          next.description,
          next.tags,
          next.privacyStatus,
          {
            categoryId: next.categoryId,
            defaultLanguage: "th",
            madeForKids: false,
            autoThumbnail: next.autoThumbnail,
            playlistId: next.playlistId,
            publishAt: next.publishAt,
          },
        );

        const prevHistory = loadUploadHistory();
        const updatedHistory = upsertUploadHistory(prevHistory, {
          filePath: next.filePath,
          fileName: extractFileName(next.filePath),
          title: next.title,
          videoId: res.videoId,
          url: res.url,
          uploadedAt: new Date().toISOString(),
        });
        saveUploadHistory(updatedHistory);

        useYouTubeQueueStore.setState((s) => ({
          items: s.items.map((it) =>
            it.id === next.id ? { ...it, status: "done", url: res.url } : it,
          ),
        }));
        const lang = appState.settings.uiLanguage;
        appState.appendLog(translate(lang, "ytFloat.uploadOkLog", { url: res.url }), "ok");
        if (res.thumbnailApplied) {
          appState.appendLog(translate(lang, "ytFloat.thumbOkLog"), "ok");
        } else if (res.thumbnailWarning) {
          appState.appendLog(`[YouTube Thumbnail] ${res.thumbnailWarning}`, "info");
        }
        if (res.playlistAdded) {
          appState.appendLog(translate(lang, "ytFloat.playlistOkLog"), "ok");
        } else if (res.playlistWarning) {
          appState.appendLog(`[YouTube Playlist] ${res.playlistWarning}`, "info");
        }
        toast.ok(translate(lang, "ytFloat.uploadOkToast", { title: next.title }));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const isCancelled = useYouTubeQueueStore.getState().cancelRequested;
        useYouTubeQueueStore.setState((s) => ({
          items: s.items.map((it) =>
            it.id === next.id
              ? {
                  ...it,
                  status: isCancelled ? "cancelled" : "error",
                  error: msg,
                }
              : it,
          ),
        }));
        const lang = appState.settings.uiLanguage;
        appState.appendLog(
          isCancelled
            ? translate(lang, "ytFloat.cancelledLog", { title: next.title })
            : translate(lang, "ytFloat.failedLog", { title: next.title, msg }),
          isCancelled ? "info" : "err",
        );
        if (!isCancelled) {
          toast.err(msg);
        }
      }
    }
  } finally {
    unlisten();
    useYouTubeQueueStore.setState({
      running: false,
      activeId: null,
      startedAt: null,
      progress: null,
    });
  }
}
