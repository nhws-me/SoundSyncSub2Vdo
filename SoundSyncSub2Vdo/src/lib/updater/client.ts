import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useAppStore } from "../../state/store";
import { appInfo } from "../system/info";
import {
  isNewerVersion,
  normalizeUpdaterError,
  reduceUpdateState,
  type UpdateInfo,
} from "./version";

let pendingUpdate: Update | null = null;
let checkInFlight: Promise<UpdateInfo | null> | null = null;
let cachedUpdaterConfigured: boolean | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function isUpdaterConfigured(): Promise<boolean> {
  if (cachedUpdaterConfigured !== null) return cachedUpdaterConfigured;
  try {
    const info = await appInfo();
    cachedUpdaterConfigured = info.updaterConfigured !== false;
  } catch {
    cachedUpdaterConfigured = true;
  }
  return cachedUpdaterConfigured;
}

function dispatch(action: Parameters<typeof reduceUpdateState>[1]) {
  useAppStore.setState((s) => ({
    updateState: reduceUpdateState(s.updateState, action),
  }));
}

/**
 * Check GitHub Releases (`latest.json`) via `@tauri-apps/plugin-updater`.
 * When `silent` is true (boot check), errors stay quiet and never interrupt
 * the user; if an update exists, the Toolbar badge appears non-intrusively.
 */
export function checkForAppUpdate(opts?: {
  silent?: boolean;
}): Promise<UpdateInfo | null> {
  if (checkInFlight) return checkInFlight;

  const silent = opts?.silent ?? false;
  const run = (async (): Promise<UpdateInfo | null> => {
    if (!isTauriRuntime()) {
      if (!silent) {
        dispatch({
          type: "check-error",
          code: "not-tauri",
          message: "Updater requires the desktop app runtime",
          silent: false,
        });
      }
      return null;
    }

    if (!(await isUpdaterConfigured())) {
      dispatch({
        type: "check-error",
        code: "not-configured",
        message: "Updater public key is not configured",
        silent,
      });
      return null;
    }

    dispatch({ type: "check-start" });
    try {
      const update = await check();
      if (update && isNewerVersion(update.version, update.currentVersion)) {
        pendingUpdate = update;
        const info: UpdateInfo = {
          version: update.version,
          currentVersion: update.currentVersion,
          date: update.date,
          body: update.body,
        };
        dispatch({
          type: "check-available",
          info,
          checkedAt: Date.now(),
        });
        useAppStore
          .getState()
          .appendLog(
            `Update available: v${info.version} (current v${info.currentVersion})`,
            "info",
          );
        return info;
      }

      pendingUpdate = null;
      dispatch({ type: "check-up-to-date", checkedAt: Date.now() });
      return null;
    } catch (err) {
      const { code, message } = normalizeUpdaterError(err);
      dispatch({ type: "check-error", code, message, silent });
      if (!silent) {
        useAppStore.getState().appendLog(`Update check failed: ${message}`, "err");
      }
      return null;
    } finally {
      checkInFlight = null;
    }
  })();

  checkInFlight = run;
  return run;
}

/**
 * Download and install the currently discovered update with live byte progress,
 * then relaunch the application automatically.
 */
export async function installAppUpdate(): Promise<void> {
  if (!isTauriRuntime()) return;

  try {
    if (!pendingUpdate) {
      const fresh = await check();
      if (!fresh || !isNewerVersion(fresh.version, fresh.currentVersion)) {
        dispatch({ type: "check-up-to-date", checkedAt: Date.now() });
        return;
      }
      pendingUpdate = fresh;
    }

    const target = pendingUpdate;
    dispatch({ type: "download-start", totalBytes: null });
    useAppStore
      .getState()
      .appendLog(`Downloading update v${target.version}…`, "run");

    await target.downloadAndInstall((event) => {
      if (event.event === "Started") {
        dispatch({
          type: "download-start",
          totalBytes: event.data.contentLength ?? null,
        });
      } else if (event.event === "Progress") {
        dispatch({
          type: "download-progress",
          chunkLength: event.data.chunkLength,
        });
      } else if (event.event === "Finished") {
        dispatch({ type: "download-finished" });
      }
    });

    dispatch({ type: "download-finished" });
    useAppStore
      .getState()
      .appendLog(`Update v${target.version} installed — restarting…`, "ok");
    await relaunch();
  } catch (err) {
    const { code, message } = normalizeUpdaterError(err);
    dispatch({ type: "download-error", code, message });
    useAppStore.getState().appendLog(`Update install failed: ${message}`, "err");
  }
}
