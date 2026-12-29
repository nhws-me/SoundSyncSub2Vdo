import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { scanVideoFolder } from "../../lib/ambient/batch";
import { runAutopilotQueue } from "../../lib/autopilot/runner";
import {
  formatLocalDateInput,
  moveAutopilotItem,
  scannedMediaToAutopilotItems,
  setSubfolderIncluded,
} from "../../lib/autopilot/scan";
import {
  assignPublishSchedule,
  normalizeScheduleTimes,
} from "../../lib/autopilot/schedule";
import {
  evaluateLockStatus,
  markItemsUpToRowAsDone,
  markSubfolderAsDone,
  mergeScannedItems,
  summarizeAutopilotItems,
} from "../../lib/autopilot/state";
import {
  getOrCreateLocalHostId,
  loadAutopilotState,
  loadLastAutopilotFolder,
  saveAutopilotState,
  saveLastAutopilotFolder,
} from "../../lib/autopilot/storage";
import {
  createEmptyAutopilotState,
  type AutopilotState,
  type AutopilotYouTubeConfig,
} from "../../lib/autopilot/types";
import {
  youtubeAuthStatus,
  youtubeListPlaylists,
  type YouTubePlaylist,
} from "../../lib/youtube/client";
import { useAppStore } from "../../state/store";
import { toast } from "../../state/toasts";
import { useT } from "../../state/useT";

export interface AutopilotLogEntry {
  message: string;
  level: "info" | "ok" | "err" | "run";
}

export interface UseAutopilotControllerOptions {
  initialFolder?: string;
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
}

export function useAutopilotController(
  options: UseAutopilotControllerOptions = {},
) {
  const { initialFolder, onStateUpdated } = options;
  const t = useT();
  const hostId = useMemo(() => getOrCreateLocalHostId(), []);
  const pythonPath = useAppStore((s) => s.settings.alignment.pythonPath);
  const titleMode = useAppStore((s) => s.videoTitleMode);
  const titleDelimiter = useAppStore((s) => s.videoTitleDelimiter);

  const [folder, setFolder] = useState<string>(
    () => initialFolder || loadLastAutopilotFolder(),
  );
  const [state, setState] = useState<AutopilotState>(() => {
    const empty = createEmptyAutopilotState();
    empty.schedule.startDate = formatLocalDateInput(1);
    return empty;
  });
  const [hasSavedFile, setHasSavedFile] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [running, setRunning] = useState(false);
  const [ytChannel, setYtChannel] = useState<string | null>(null);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [lastLog, setLastLog] = useState<AutopilotLogEntry | null>(null);
  const [quotaPausedMsg, setQuotaPausedMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const notifyParent = useCallback(
    (dir: string, next: AutopilotState) => {
      onStateUpdated?.(dir, next);
    },
    [onStateUpdated],
  );

  // Load YouTube channel status and playlists
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await youtubeAuthStatus();
        if (!active) return;
        if (status.connected) {
          setYtChannel(status.channelTitle || "YouTube");
          try {
            const pls = await youtubeListPlaylists(pythonPath);
            if (active) setYtPlaylists(pls);
          } catch {
            // playlists optional
          }
        } else {
          setYtChannel("");
        }
      } catch {
        if (active) setYtChannel("");
      }
    })();
    return () => {
      active = false;
    };
  }, [pythonPath]);

  const scanFolderAndMerge = useCallback(
    async (
      dir: string,
      recursive: boolean,
      options?: { loadExisting?: boolean },
    ) => {
      if (!dir.trim()) return;
      setScanning(true);
      try {
        let baseState = stateRef.current;
        if (options?.loadExisting) {
          const loaded = await loadAutopilotState(dir);
          if (loaded) {
            baseState = loaded;
            setHasSavedFile(true);
            recursive = loaded.recursive;
          } else {
            baseState = createEmptyAutopilotState();
            baseState.schedule.startDate = formatLocalDateInput(1);
            baseState.recursive = recursive;
            setHasSavedFile(false);
          }
        }

        const scan = await scanVideoFolder(dir, recursive);
        const scannedItems = scannedMediaToAutopilotItems(scan.media, {
          folderPath: dir,
          titleMode,
          titleDelimiter,
        });
        const merged = mergeScannedItems(baseState.items, scannedItems, {
          sort: true,
        });
        const scheduled = baseState.schedule.startDate
          ? assignPublishSchedule(merged, baseState.schedule, {
              preserveExisting: true,
            })
          : merged;

        const nextState: AutopilotState = {
          ...baseState,
          recursive,
          items: scheduled,
          updatedAt: new Date().toISOString(),
        };

        if (!mountedRef.current) return;
        setFolder(dir);
        saveLastAutopilotFolder(dir);
        setState(nextState);
        notifyParent(dir, nextState);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.err(t("autopilot.scanErrToast", { error: msg }));
      } finally {
        if (mountedRef.current) setScanning(false);
      }
    },
    [notifyParent, t, titleDelimiter, titleMode],
  );

  // Auto-load last remembered OneDrive folder once on mount
  const didAutoLoadRef = useRef(false);
  useEffect(() => {
    if (didAutoLoadRef.current) return;
    didAutoLoadRef.current = true;
    const initial = initialFolder || loadLastAutopilotFolder();
    if (!initial) return;
    void scanFolderAndMerge(initial, true, { loadExisting: true });
  }, [initialFolder, scanFolderAndMerge]);

  const pickFolder = useCallback(async () => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: folder || undefined,
    });
    if (typeof picked !== "string" || !picked) return;
    await scanFolderAndMerge(picked, stateRef.current.recursive, {
      loadExisting: true,
    });
  }, [folder, scanFolderAndMerge]);

  const toggleRecursive = useCallback(
    (checked: boolean) => {
      setState((prev) => ({ ...prev, recursive: checked }));
      if (folder) {
        void scanFolderAndMerge(folder, checked, { loadExisting: false });
      }
    },
    [folder, scanFolderAndMerge],
  );

  const updateSchedule = useCallback(
    (patch: Partial<AutopilotState["schedule"]>, autoApply = false) => {
      setState((prev) => {
        const schedule = { ...prev.schedule, ...patch };
        const items = autoApply
          ? assignPublishSchedule(prev.items, schedule, {
              preserveExisting: false,
            })
          : prev.items;
        return { ...prev, schedule, items };
      });
    },
    [],
  );

  const applyScheduleToQueue = useCallback(() => {
    setState((prev) => ({
      ...prev,
      schedule: {
        ...prev.schedule,
        times: normalizeScheduleTimes(prev.schedule.times),
      },
      items: assignPublishSchedule(prev.items, prev.schedule, {
        preserveExisting: false,
      }),
    }));
  }, []);

  const updateYouTube = useCallback(
    (patch: Partial<AutopilotYouTubeConfig>) => {
      setState((prev) => ({
        ...prev,
        youtube: { ...prev.youtube, ...patch },
      }));
    },
    [],
  );

  const setDeleteMp4AfterUpload = useCallback((checked: boolean) => {
    setState((prev) => ({ ...prev, deleteMp4AfterUpload: checked }));
  }, []);

  const toggleItemIncluded = useCallback((relPath: string, checked: boolean) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.relPath === relPath ? { ...it, included: checked } : it,
      ),
    }));
  }, []);

  const updateItemTitle = useCallback((relPath: string, title: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.relPath === relPath ? { ...it, title } : it,
      ),
    }));
  }, []);

  const moveItem = useCallback((relPath: string, dir: -1 | 1) => {
    setState((prev) => {
      const moved = moveAutopilotItem(prev.items, relPath, dir);
      const items = prev.schedule.startDate
        ? assignPublishSchedule(moved, prev.schedule, {
            preserveExisting: false,
          })
        : moved;
      return { ...prev, items };
    });
  }, []);

  const toggleSubfolder = useCallback(
    (subfolderKey: string, included: boolean) => {
      setState((prev) => ({
        ...prev,
        items: setSubfolderIncluded(prev.items, subfolderKey, included),
      }));
    },
    [],
  );

  const markUpToHereDone = useCallback(
    (relPath: string) => {
      setState((prev) => {
        const beforeDone = prev.items.filter((i) => i.status === "done").length;
        const marked = markItemsUpToRowAsDone(prev.items, relPath);
        const afterDone = marked.filter((i) => i.status === "done").length;
        const changed = afterDone - beforeDone;
        if (changed > 0) {
          toast.ok(t("autopilot.markedDoneToast", { count: changed }));
        }
        const next = {
          ...prev,
          items: prev.schedule.startDate
            ? assignPublishSchedule(marked, prev.schedule, {
                preserveExisting: false,
              })
            : marked,
        };
        if (folder) notifyParent(folder, next);
        return next;
      });
    },
    [folder, notifyParent, t],
  );

  const markFolderDone = useCallback(
    (subfolderKey: string) => {
      setState((prev) => {
        const beforeDone = prev.items.filter((i) => i.status === "done").length;
        const marked = markSubfolderAsDone(prev.items, subfolderKey);
        const afterDone = marked.filter((i) => i.status === "done").length;
        const changed = afterDone - beforeDone;
        if (changed > 0) {
          toast.ok(t("autopilot.markedDoneToast", { count: changed }));
        }
        const next = {
          ...prev,
          items: prev.schedule.startDate
            ? assignPublishSchedule(marked, prev.schedule, {
                preserveExisting: false,
              })
            : marked,
        };
        if (folder) notifyParent(folder, next);
        return next;
      });
    },
    [folder, notifyParent, t],
  );

  const saveStateNow = useCallback(async () => {
    if (!folder) return;
    try {
      await saveAutopilotState(folder, stateRef.current);
      setHasSavedFile(true);
      notifyParent(folder, stateRef.current);
      toast.ok(t("autopilot.savedToast"));
    } catch (err) {
      toast.err(err instanceof Error ? err.message : String(err));
    }
  }, [folder, notifyParent, t]);

  const startRun = useCallback(
    async (opts?: {
      retryFailed?: boolean;
      onlyRelPaths?: readonly string[];
      forceTakeOverLock?: boolean;
    }) => {
      if (!folder || running) return;
      const videoState = useAppStore.getState();
      const hasPhotos =
        videoState.videoPhotoPaths.length > 0 ||
        Boolean(videoState.videoPhotoPath);
      if (!hasPhotos) {
        toast.err(t("autopilot.needPhotosToast"));
        return;
      }
      if (
        !videoState.videoUse16x9 &&
        !videoState.videoUse1x1 &&
        !videoState.videoUse9x16
      ) {
        toast.err(t("autopilot.needRatioToast"));
        return;
      }

      setQuotaPausedMsg(null);
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await runAutopilotQueue({
          folderPath: folder,
          initialState: stateRef.current,
          videoState,
          hostId,
          retryFailed: opts?.retryFailed ?? false,
          onlyRelPaths: opts?.onlyRelPaths,
          forceTakeOverLock: opts?.forceTakeOverLock ?? false,
          signal: controller.signal,
          callbacks: {
            onStateChange: (next) => {
              if (!mountedRef.current) return;
              setState(next);
              notifyParent(folder, next);
            },
            onLog: (message, level = "info") => {
              if (!mountedRef.current) return;
              setLastLog({ message, level });
            },
            onQuotaPaused: (_item, err) => {
              if (!mountedRef.current) return;
              setQuotaPausedMsg(err);
              toast.err(t("autopilot.quotaPausedToast"));
            },
          },
        });

        if (!mountedRef.current) return;
        setHasSavedFile(true);
        setState(result.state);
        notifyParent(folder, result.state);
        if (result.stopReason === "completed") {
          toast.ok(
            t("autopilot.finishedToast", {
              ok: result.succeeded,
              fail: result.failed,
            }),
          );
        }
      } catch (err) {
        toast.err(err instanceof Error ? err.message : String(err));
      } finally {
        abortRef.current = null;
        if (mountedRef.current) setRunning(false);
      }
    },
    [folder, hostId, notifyParent, running, t],
  );

  const stopRun = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const summary = useMemo(
    () => summarizeAutopilotItems(state.items),
    [state.items],
  );

  const lockCheck = useMemo(
    () => evaluateLockStatus(state.lock, hostId),
    [hostId, state.lock],
  );

  return {
    folder,
    state,
    hasSavedFile,
    scanning,
    running,
    summary,
    lockCheck,
    ytChannel,
    ytPlaylists,
    lastLog,
    quotaPausedMsg,
    pickFolder,
    rescan: () =>
      folder
        ? void scanFolderAndMerge(folder, state.recursive, {
            loadExisting: false,
          })
        : undefined,
    toggleRecursive,
    updateSchedule,
    applyScheduleToQueue,
    updateYouTube,
    setDeleteMp4AfterUpload,
    toggleItemIncluded,
    updateItemTitle,
    moveItem,
    toggleSubfolder,
    markUpToHereDone,
    markFolderDone,
    saveStateNow,
    startRun,
    stopRun,
  };
}
