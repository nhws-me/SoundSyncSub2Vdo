import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Captions,
  Clock,
  FileText,
  FileVideo,
  FolderOpen,
  Redo2,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { DEFAULT_SETTINGS, hydrateSettings, useAppStore } from "./state/store";
import { openPath } from "./state/openFiles";
import { useT } from "./state/useT";
import { checkFfmpegStatus, readTextFile } from "./lib/audio/tauri";
import { startFfmpegSidecarDownload } from "./lib/audio/ffmpegSetup";
import { checkForAppUpdate } from "./lib/updater/client";
import { dbVersion } from "./lib/db/projects";
import { AUDIO_EXT, VIDEO_EXT, firstOpenable } from "./lib/media/kind";
import { APP_VERSION } from "./lib/version";
import { applyTheme, applyUiFont, applyUiScale } from "./lib/theme";
import { toast } from "./state/toasts";
import { Toolbar } from "./components/Toolbar";
import { ProcessPanel } from "./components/ProcessPanel";
import { SoundSubTab } from "./components/SoundSubTab";
import { VideoTab, VideoTabActions, VideoTabPhotoActions } from "./components/VideoTab";
import { BatchAlignDialog } from "./components/BatchAlignDialog";
import { FindReplaceBar } from "./components/FindReplaceBar";
import { TimingDialog } from "./components/TimingDialog";
import { Splitter } from "./components/Splitter";
import { Toasts } from "./components/Toasts";
import { YouTubeUploadFloat } from "./components/YouTubeUploadFloat";
import { AutopilotFloat } from "./components/autopilot/AutopilotFloat";
import { AutopilotPanel } from "./components/autopilot/AutopilotPanel";
import { FfmpegSetupModal } from "./components/FfmpegSetupModal";
import "./styles/tokens.css";
import "./App.css";

let booted = false;

function App() {
  const appendLog = useAppStore((s) => s.appendLog);
  const setEnv = useAppStore((s) => s.setEnv);
  const setPaneWidth = useAppStore((s) => s.setPaneWidth);
  const layout = useAppStore((s) => s.settings.layout);
  const theme = useAppStore((s) => s.settings.theme);
  const uiFont = useAppStore((s) => s.settings.uiFont);
  const uiScale = useAppStore((s) => s.settings.uiScale);
  const sidebarWidth = useAppStore((s) => s.settings.sidebarWidth);
  const processWidth = useAppStore((s) => s.settings.processWidth);
  const showProcessPanel = useAppStore((s) => s.settings.showProcessPanel);
  const mediaHeight = useAppStore((s) => s.settings.mediaHeight);
  const mediaPath = useAppStore((s) => s.mediaPath);
  const subtitlePath = useAppStore((s) => s.subtitlePath);
  const alignTxtPath = useAppStore((s) => s.alignTxtPath);
  const clearMedia = useAppStore((s) => s.clearMedia);
  const clearSubtitles = useAppStore((s) => s.clearSubtitles);
  const clearTranscript = useAppStore((s) => s.clearTranscript);
  const workspaceTab = useAppStore((s) => s.workspaceTab);
  const setWorkspaceTab = useAppStore((s) => s.setWorkspaceTab);
  const hasBlocks = useAppStore((s) => s.blocks.length > 0);
  // The label of the step either button would apply, so it can say what it undoes.
  const undoLabel = useAppStore(
    (s) => s.history.past[s.history.past.length - 1]?.label ?? null,
  );
  const redoLabel = useAppStore(
    (s) => s.history.future[s.history.future.length - 1]?.label ?? null,
  );
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const [dragging, setDragging] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [showTiming, setShowTiming] = useState(false);
  const [showBatchAlign, setShowBatchAlign] = useState(false);
  const t = useT();

  // ⌘F opens find & replace; ⌘Z / ⇧⌘Z (and Ctrl+Y) step the block history.
  // Undo works from inside a textarea on purpose: the fields are controlled by
  // the store, so the webview's own undo has nothing correct to restore.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      // A dialog is its own world — never edit the blocks behind it.
      if ((e.target as HTMLElement | null)?.closest?.(".modal")) return;
      const key = e.key.toLowerCase();
      // Match physical key `code` as well so shortcuts work under non-Latin layouts (e.g. Thai).
      if (e.code === "KeyF" || key === "f") {
        e.preventDefault();
        setShowFind(true);
        useAppStore.getState().setWorkspaceTab("blocks");
      } else if (e.code === "KeyZ" || key === "z") {
        e.preventDefault();
        if (e.shiftKey) useAppStore.getState().redo();
        else useAppStore.getState().undo();
      } else if (e.code === "KeyY" || key === "y") {
        e.preventDefault();
        useAppStore.getState().redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const unlisten = listen<string>("process-log", (e) =>
      appendLog(e.payload, "info"),
    );
    if (!booted) {
      booted = true;
      appendLog(`SoundSyncSub2Vdo v${APP_VERSION}`, "info");
      dbVersion()
        .then(async (v) => {
          appendLog(`Database ready (schema v${v})`, "ok");
          setEnv({ dbSchema: v });
          await hydrateSettings();
        })
        .catch((e) => appendLog(`Database unavailable: ${e}`, "err"));
      checkFfmpegStatus()
        .then((status) => {
          useAppStore.getState().setFfmpegStatus(status);
          if (status.available && status.version) {
            appendLog(`ffmpeg OK (${status.source}): ${status.version}`, "ok");
            setEnv({ ffmpeg: status.version });
          } else if (status.canAutoDownload) {
            appendLog(
              "ffmpeg not found locally — starting first-run sidecar download…",
              "info",
            );
            void startFfmpegSidecarDownload();
          } else {
            const msg =
              "ffmpeg not found — install it first (macOS: `brew install ffmpeg`)";
            appendLog(msg, "err");
            toast.err(msg);
          }
        })
        .catch((e) => {
          appendLog(String(e), "err");
          toast.err(String(e));
        });
      // Silent background update check: surfaces only a subtle Toolbar badge
      // when a newer release exists, without interrupting the user on boot.
      window.setTimeout(() => {
        void checkForAppUpdate({ silent: true });
      }, 1500);
    }
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [appendLog, setEnv]);

  // Resolve the theme to an attribute on <html>; follow the OS while on `system`.
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme(theme);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    applyUiFont(uiFont);
  }, [uiFont]);

  useEffect(() => {
    applyUiScale(uiScale);
  }, [uiScale]);

  // Drop a video, an audio file or an SRT anywhere on the window to open it.
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    // Plain `bun run dev` has no Tauri webview: `getCurrentWebview()` throws
    // synchronously there, which would take the whole tree down with it.
    let webview: ReturnType<typeof getCurrentWebview>;
    try {
      webview = getCurrentWebview();
    } catch {
      return;
    }
    void webview
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragging(true);
          return;
        }
        setDragging(false);
        if (payload.type !== "drop") return;
        const path = firstOpenable(payload.paths);
        const txtPath = payload.paths.find((p) => /\.txt$/i.test(p));
        if (path) void openPath(path);
        if (txtPath) {
          void readTextFile(txtPath)
            .then((content) => {
              useAppStore.getState().setAlignTranscript(content);
              useAppStore.getState().setAlignTxtPath(txtPath);
              useAppStore.getState().setWorkspaceTab("blocks");
              toast.ok(t("app.importedTxt", { name: txtPath.split(/[\\/]/).pop() ?? "" }));
            })
            .catch((e) => {
              appendLog(`Failed to read .txt: ${e}`, "err");
            });
        }
        if (!path && !txtPath) {
          appendLog(`Nothing to open in ${payload.paths.length} dropped item(s)`, "err");
        }
      })
      .then((fn) => {
        // The listener may resolve after the effect has been torn down.
        if (cancelled) fn();
        else dispose = fn;
      })
      // Plain `bun run dev` has no Tauri webview; drag-and-drop is simply absent.
      .catch(() => {});
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [appendLog]);

  const pickMedia = async () => {
    const path = await open({
      multiple: false,
      filters: [
        { name: "Media", extensions: [...VIDEO_EXT, ...AUDIO_EXT] },
        { name: "Video", extensions: VIDEO_EXT },
        { name: "Audio", extensions: AUDIO_EXT },
      ],
    });
    if (typeof path === "string") await openPath(path);
  };

  const pickSrt = async () => {
    const path = await open({
      multiple: false,
      filters: [
        { name: "Subtitles", extensions: ["srt", "vtt"] },
        { name: "SubRip", extensions: ["srt"] },
        { name: "WebVTT", extensions: ["vtt"] },
      ],
    });
    if (typeof path === "string") await openPath(path);
  };

  const pickTranscript = async () => {
    const path = await open({
      multiple: false,
      filters: [{ name: "Text transcript", extensions: ["txt"] }],
    });
    if (typeof path !== "string") return;
    try {
      const content = await readTextFile(path);
      useAppStore.getState().setAlignTranscript(content);
      useAppStore.getState().setAlignTxtPath(path);
      useAppStore.getState().setWorkspaceTab("blocks");
      appendLog(`Loaded transcript from ${path}`, "ok");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      appendLog(`Could not read transcript ${path}: ${message}`, "err");
      toast.err(message);
    }
  };

  return (
    <div
      className={`app layout-${layout}`}
      style={
        {
          "--sidebar-w": `${sidebarWidth}px`,
          "--process-w": `${processWidth}px`,
          "--media-h": `${mediaHeight}px`,
        } as React.CSSProperties
      }
    >
      <Toolbar />
      <div className="body">
        <div className="workspace">
          {workspaceTab !== "autopilot" && (
            <div className="ui-toolbar-stack">
          <div className="ui-card subtitle-actions-bar">
            <div className="ui-card-group">
              <button onClick={pickMedia}>
                <FileVideo size={14} /> {t("toolbar.openMedia")}
              </button>
              {mediaPath && (
                <span className="ui-file-chip" title={mediaPath}>
                  <span className="ui-file-chip-name">
                    {mediaPath.split(/[\\/]/).pop()}
                  </span>
                  <button
                    type="button"
                    className="ui-file-chip-clear"
                    title={t("app.removeMedia")}
                    aria-label={t("app.removeMedia")}
                    onClick={() => clearMedia()}
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
              <button onClick={pickSrt} title={t("toolbar.openSrtHint")}>
                <Captions size={14} /> {t("toolbar.openSrt")}
              </button>
              {subtitlePath && (
                <span className="ui-file-chip" title={subtitlePath}>
                  <span className="ui-file-chip-name">
                    {subtitlePath.split(/[\\/]/).pop()}
                  </span>
                  <button
                    type="button"
                    className="ui-file-chip-clear"
                    title={t("app.removeSrt")}
                    aria-label={t("app.removeSrt")}
                    onClick={() => clearSubtitles()}
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
              {workspaceTab === "video" && <VideoTabPhotoActions />}
              {workspaceTab === "blocks" && (
                <>
                  <button onClick={pickTranscript}>
                    <FileText size={14} /> {t("align.importTxt")}
                  </button>
                  {alignTxtPath && (
                    <span className="ui-file-chip" title={alignTxtPath}>
                      <span className="ui-file-chip-name">
                        {alignTxtPath.split(/[\\/]/).pop()}
                      </span>
                      <button
                        type="button"
                        className="ui-file-chip-clear"
                        title={t("app.removeTxt")}
                        aria-label={t("app.removeTxt")}
                        onClick={() => clearTranscript()}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="ui-card-group">
              {workspaceTab === "blocks" && (
                <>
                  <button onClick={() => setShowBatchAlign(true)}>
                    <FolderOpen size={14} /> {t("batch.openFolder")}
                  </button>
                  <button
                    className="icon-only"
                    disabled={undoLabel === null}
                    title={
                      undoLabel
                        ? t("tools.undoWhat", { what: t(undoLabel) })
                        : t("tools.undo")
                    }
                    aria-label={t("tools.undo")}
                    onClick={() => undo()}
                  >
                    <Undo2 size={14} />
                  </button>
                  <button
                    className="icon-only"
                    disabled={redoLabel === null}
                    title={
                      redoLabel
                        ? t("tools.redoWhat", { what: t(redoLabel) })
                        : t("tools.redo")
                    }
                    aria-label={t("tools.redo")}
                    onClick={() => redo()}
                  >
                    <Redo2 size={14} />
                  </button>
                  <button
                    className="icon-only"
                    disabled={!hasBlocks}
                    title={t("tools.findReplace")}
                    aria-label={t("tools.findReplace")}
                    onClick={() => {
                      setWorkspaceTab("blocks");
                      setShowFind((v) => !v);
                    }}
                  >
                    <Search size={14} />
                  </button>
                  <button
                    className="icon-only"
                    disabled={!hasBlocks}
                    title={t("tools.timing")}
                    aria-label={t("tools.timing")}
                    onClick={() => setShowTiming(true)}
                  >
                    <Clock size={14} />
                  </button>
                </>
              )}
              {workspaceTab === "video" && <VideoTabActions />}
            </div>
          </div>
          </div>
          )}
          {showFind && workspaceTab === "blocks" && (
            <FindReplaceBar onClose={() => setShowFind(false)} />
          )}
          {workspaceTab === "blocks" ? <SoundSubTab /> : null}
          <div style={{ display: workspaceTab === "video" ? "contents" : "none" }}>
            <VideoTab />
          </div>
          {workspaceTab === "autopilot" && (
            <AutopilotPanel
              standalone
              onBackToVideoTab={() => setWorkspaceTab("video")}
            />
          )}
        </div>
        {showBatchAlign && (
          <BatchAlignDialog
            open
            onClose={() => setShowBatchAlign(false)}
          />
        )}
        {showProcessPanel && (
          <>
            <Splitter
              className="splitter-process"
              cssVar="--process-w"
              width={processWidth}
              min={180}
              max={720}
              defaultWidth={DEFAULT_SETTINGS.processWidth}
              direction={-1}
              title="Process log width"
              onCommit={(px) => setPaneWidth("processWidth", px)}
            />
            <ProcessPanel />
          </>
        )}
      </div>
      {showTiming && <TimingDialog onClose={() => setShowTiming(false)} />}
      {dragging && <div className="drop-overlay">{t("player.drop")}</div>}
      <Toasts />
      <YouTubeUploadFloat />
      <AutopilotFloat />
      <FfmpegSetupModal />
    </div>
  );
}

export default App;
