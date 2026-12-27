import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useAppStore } from "../../state/store";
import { useYouTubeQueueStore } from "../../state/youtubeQueue";
import { fileStem } from "../../lib/ambient/types";
import { PHOTO_EXT } from "./constants";

type UseVideoTabEffectsArgs = {
  effectiveAudio: string;
  lastVideoAudioPath: string;
  title: string;
  outName: string;
  outDir: string;
  completedFilesCount: number;
  setRenderCompleteOpen: (open: boolean) => void;
  ytUploadFile: string | null;
  ytMinimized: boolean;
  setYtMinimized: (min: boolean) => void;
};

export function useVideoTabEffects({
  effectiveAudio,
  lastVideoAudioPath,
  title,
  outName,
  outDir,
  completedFilesCount,
  setRenderCompleteOpen,
  ytUploadFile,
  ytMinimized,
  setYtMinimized,
}: UseVideoTabEffectsArgs) {
  const setVideoField = useAppStore((s) => s.setVideoField);
  const setRecentRender = useYouTubeQueueStore((s) => s.setRecentRender);

  // Sync recent render entry to the global YouTube upload float so users can reopen it.
  useEffect(() => {
    if (completedFilesCount === 0) {
      setRecentRender(null);
      return;
    }
    setRecentRender({
      count: completedFilesCount,
      onOpen: () => {
        useAppStore.getState().setWorkspaceTab("video");
        if (ytUploadFile && !ytMinimized) {
          setYtMinimized(true);
        }
        setRenderCompleteOpen(true);
      },
    });
  }, [
    completedFilesCount,
    setRenderCompleteOpen,
    ytUploadFile,
    ytMinimized,
    setYtMinimized,
    setRecentRender,
  ]);

  useEffect(() => {
    return () => {
      setRecentRender(null);
    };
  }, [setRecentRender]);

  // Auto-populate Episode Title and Output Name from the active audio filename.
  useEffect(() => {
    if (!effectiveAudio) return;
    const stem = fileStem(effectiveAudio);
    const previousStem = lastVideoAudioPath
      ? fileStem(lastVideoAudioPath)
      : "";
    const patch: Record<string, string> = {};
    if (
      (!title || (previousStem && title === previousStem)) &&
      title !== stem
    ) {
      patch.videoTitle = stem;
    }
    if (
      (!outName || (previousStem && outName === previousStem)) &&
      outName !== stem
    ) {
      patch.videoOutName = stem;
    }
    if (!outDir) {
      const dir = effectiveAudio.replace(/[\\/][^\\/]+$/, "");
      if (dir && dir !== effectiveAudio) patch.videoOutDir = dir;
    }
    if (lastVideoAudioPath !== effectiveAudio) {
      patch.videoAudioPath = effectiveAudio;
    }
    if (Object.keys(patch).length > 0) setVideoField(patch);
  }, [effectiveAudio, lastVideoAudioPath, title, outName, outDir, setVideoField]);

  // The app handles media and subtitle drops globally; this tab only handles photos.
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let webview: ReturnType<typeof getCurrentWebview>;
    try {
      webview = getCurrentWebview();
    } catch {
      return;
    }
    webview
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const droppedPhotos = event.payload.paths.filter((path) =>
          PHOTO_EXT.some((ext) => path.toLowerCase().endsWith(`.${ext}`)),
        );
        if (droppedPhotos.length > 0) {
          const clean = Array.from(new Set(droppedPhotos.filter(Boolean)));
          setVideoField({
            videoPhotoPaths: clean,
            videoPhotoPath: clean[0] ?? "",
          });
        }
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else dispose = unlisten;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [setVideoField]);
}
