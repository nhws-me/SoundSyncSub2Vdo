import { listen } from "@tauri-apps/api/event";
import { useAppStore } from "../../state/store";
import {
  downloadFfmpegSidecar,
  type FfmpegDownloadProgress,
  type FfmpegStatus,
} from "./tauri";

let downloadInFlight: Promise<FfmpegStatus | null> | null = null;

/**
 * Trigger the one-time Rust FFmpeg sidecar download (Windows) while streaming
 * `ffmpeg-download-progress` events into the store so the setup modal shows
 * live MB / % progress and allows retrying if the connection drops.
 */
export function startFfmpegSidecarDownload(): Promise<FfmpegStatus | null> {
  if (downloadInFlight) return downloadInFlight;

  const store = useAppStore.getState();
  store.setFfmpegSetupOpen(true);
  store.setFfmpegDownloadState({
    downloading: true,
    error: null,
    progress: {
      stage: "connecting",
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      message: "",
    },
  });

  const run = (async (): Promise<FfmpegStatus | null> => {
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<FfmpegDownloadProgress>(
        "ffmpeg-download-progress",
        (event) => {
          useAppStore.getState().setFfmpegDownloadState({
            progress: event.payload,
          });
        },
      );
    } catch {
      // Plain browser dev mode without Tauri runtime.
    }

    try {
      const status = await downloadFfmpegSidecar();
      useAppStore.getState().setFfmpegStatus(status);
      if (status.version) {
        useAppStore.getState().setEnv({ ffmpeg: status.version });
      }
      useAppStore.getState().setFfmpegDownloadState({
        downloading: false,
        error: null,
        progress: {
          stage: "done",
          downloadedBytes:
            useAppStore.getState().ffmpegDownloadProgress?.downloadedBytes ?? 0,
          totalBytes:
            useAppStore.getState().ffmpegDownloadProgress?.totalBytes ?? null,
          percent: 100,
          message: status.version ?? "OK",
        },
      });
      return status;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useAppStore.getState().setFfmpegDownloadState({
        downloading: false,
        error: message,
      });
      useAppStore.getState().appendLog(`FFmpeg download failed: ${message}`, "err");
      return null;
    } finally {
      unlisten?.();
      downloadInFlight = null;
    }
  })();

  downloadInFlight = run;
  return run;
}
