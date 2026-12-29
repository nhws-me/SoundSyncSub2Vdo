import { useEffect, useMemo, useState } from "react";
import {
  evaluateLockStatus,
  summarizeAutopilotItems,
} from "../../lib/autopilot/state";
import type { AutopilotState } from "../../lib/autopilot/types";
import { useAutopilotStore } from "../../state/autopilotStore";

export type { AutopilotLogEntry } from "../../state/autopilotStore";

export interface UseAutopilotControllerOptions {
  initialFolder?: string;
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
}

export function useAutopilotController(
  options: UseAutopilotControllerOptions = {},
) {
  const { initialFolder, onStateUpdated } = options;

  const hostId = useAutopilotStore((s) => s.hostId);
  const profiles = useAutopilotStore((s) => s.profiles);
  const activeProfileId = useAutopilotStore((s) => s.activeProfileId);
  const folder = useAutopilotStore((s) => s.folder);
  const outputDir = useAutopilotStore((s) => s.outputDir);
  const state = useAutopilotStore((s) => s.state);
  const hasSavedFile = useAutopilotStore((s) => s.hasSavedFile);
  const scanning = useAutopilotStore((s) => s.scanning);
  const running = useAutopilotStore((s) => s.running);
  const stopMode = useAutopilotStore((s) => s.stopMode);
  const activeLanes = useAutopilotStore((s) => s.activeLanes);
  const renderProgress = useAutopilotStore((s) => s.renderProgress);
  const uploadProgress = useAutopilotStore((s) => s.uploadProgress);
  const ytChannel = useAutopilotStore((s) => s.ytChannel);
  const ytPlaylists = useAutopilotStore((s) => s.ytPlaylists);
  const lastLog = useAutopilotStore((s) => s.lastLog);
  const quotaPausedMsg = useAutopilotStore((s) => s.quotaPausedMsg);
  const initialized = useAutopilotStore((s) => s.initialized);

  const ensureInitialized = useAutopilotStore((s) => s.ensureInitialized);
  const createProfile = useAutopilotStore((s) => s.createProfile);
  const switchProfile = useAutopilotStore((s) => s.switchProfile);
  const renameProfile = useAutopilotStore((s) => s.renameProfile);
  const deleteProfile = useAutopilotStore((s) => s.deleteProfile);
  const pickFolder = useAutopilotStore((s) => s.pickFolder);
  const pickOutputDir = useAutopilotStore((s) => s.pickOutputDir);
  const clearOutputDir = useAutopilotStore((s) => s.clearOutputDir);
  const rescan = useAutopilotStore((s) => s.rescan);
  const toggleRecursive = useAutopilotStore((s) => s.toggleRecursive);
  const updateSchedule = useAutopilotStore((s) => s.updateSchedule);
  const applyScheduleToQueue = useAutopilotStore((s) => s.applyScheduleToQueue);
  const updateYouTube = useAutopilotStore((s) => s.updateYouTube);
  const setDeleteMp4AfterUpload = useAutopilotStore(
    (s) => s.setDeleteMp4AfterUpload,
  );
  const toggleItemIncluded = useAutopilotStore((s) => s.toggleItemIncluded);
  const updateItemTitle = useAutopilotStore((s) => s.updateItemTitle);
  const moveItem = useAutopilotStore((s) => s.moveItem);
  const toggleSubfolder = useAutopilotStore((s) => s.toggleSubfolder);
  const markUpToHereDone = useAutopilotStore((s) => s.markUpToHereDone);
  const markFolderDone = useAutopilotStore((s) => s.markFolderDone);
  const reuploadDoneItem = useAutopilotStore((s) => s.reuploadDoneItem);
  const saveStateNow = useAutopilotStore((s) => s.saveStateNow);
  const startRun = useAutopilotStore((s) => s.startRun);
  const stopAfterCurrent = useAutopilotStore((s) => s.stopAfterCurrent);
  const stopImmediate = useAutopilotStore((s) => s.stopImmediate);

  // Hydrate active profile (if any), YouTube metadata, and initial folder on mount
  useEffect(() => {
    ensureInitialized(initialFolder);
  }, [ensureInitialized, initialFolder]);

  // Keep optional parent callback in sync
  useEffect(() => {
    if (folder && initialized) {
      onStateUpdated?.(folder, state);
    }
  }, [folder, initialized, onStateUpdated, state]);

  const summary = useMemo(
    () => summarizeAutopilotItems(state.items),
    [state.items],
  );

  const [lockClockMs, setLockClockMs] = useState(() => Date.now());

  const lockCheck = useMemo(
    () =>
      evaluateLockStatus(
        state.lock,
        hostId,
        running ? undefined : "__idle__",
        lockClockMs,
      ),
    [hostId, lockClockMs, running, state.lock],
  );

  // Re-evaluate lock expiry every 10s while an active lock blocks the idle UI
  useEffect(() => {
    if (running || !lockCheck.isLockedByOther) return;
    const timer = globalThis.setInterval(() => {
      setLockClockMs(Date.now());
    }, 10_000);
    return () => globalThis.clearInterval(timer);
  }, [lockCheck.isLockedByOther, running]);

  return {
    hostId,
    profiles,
    activeProfileId,
    folder,
    outputDir,
    state,
    hasSavedFile,
    scanning,
    running,
    stopMode,
    activeLanes,
    renderProgress,
    uploadProgress,
    summary,
    lockCheck,
    ytChannel,
    ytPlaylists,
    lastLog,
    quotaPausedMsg,
    createProfile,
    switchProfile,
    renameProfile,
    deleteProfile,
    pickFolder,
    pickOutputDir,
    clearOutputDir,
    rescan,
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
    reuploadDoneItem,
    saveStateNow,
    startRun,
    stopAfterCurrent,
    stopImmediate,
  };
}
