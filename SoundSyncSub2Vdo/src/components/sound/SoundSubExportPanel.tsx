import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { Check, Copy, Download, FileText, FolderOpen, Loader2 } from "lucide-react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import { getMedia } from "../../lib/player";
import { blocksToSrt } from "../../lib/srt/generate";
import { blocksToParagraphs } from "../../lib/srt/text";
import { saveTextFile } from "../../lib/audio/tauri";
import {
  buildClipRanges,
  buildMergedSubtitles,
  deriveMergedSrtPath,
  exportAudioClips,
  formatClipDurationSummary,
  type ClipExportMode,
  type ClipFormat,
} from "../../lib/audio/clips";
import type { SubtitleBlock } from "../../lib/blocks/types";

interface SoundSubExportPanelProps {
  mediaPath: string | null;
  blocks: SubtitleBlock[];
  selectedBlockIds: string[];
  selectedSet: Set<string>;
  exportCount: number;
  exportTotalSec: number;
  padStart: number;
  padEnd: number;
}

export function SoundSubExportPanel({
  mediaPath,
  blocks,
  selectedBlockIds,
  selectedSet,
  exportCount,
  exportTotalSec,
  padStart,
  padEnd,
}: SoundSubExportPanelProps) {
  const appendLog = useAppStore((s) => s.appendLog);
  const t = useT();

  const [format, setFormat] = useState<ClipFormat>("mp3");
  const [mode, setMode] = useState<ClipExportMode>("merge");
  const fadeEdges = true;
  const normalizeAudio = false;
  const [autoExportSrt, setAutoExportSrt] = useState(true);
  const [exportBaseName, setExportBaseName] = useState("");
  const [outDir, setOutDir] = useState("");
  const [running, setRunning] = useState(false);
  const [copiedTxt, setCopiedTxt] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const defaultBaseName = useMemo(() => {
    if (!mediaPath) return "clips";
    return mediaPath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "clips";
  }, [mediaPath]);

  useEffect(() => {
    if (mediaPath) {
      setExportBaseName(defaultBaseName);
    }
  }, [mediaPath, defaultBaseName]);

  useEffect(() => {
    if (mediaPath && !outDir) {
      const dir = mediaPath.replace(/[\\/][^\\/]+$/, "");
      if (dir && dir !== mediaPath) setOutDir(dir);
    }
  }, [mediaPath, outDir]);

  const pickOutFolder = async () => {
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked === "string") setOutDir(picked);
  };

  const runExport = async () => {
    if (!mediaPath || blocks.length === 0 || running) return;
    let targetDir = outDir.trim();
    if (!targetDir) {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked !== "string") return;
      targetDir = picked;
      setOutDir(picked);
    }

    setRunning(true);
    const unlisten = await listen<string>("clips-progress", (e) => {
      appendLog(`[Clips] ${e.payload}`, "info");
    });

    try {
      const media = getMedia();
      const ranges = buildClipRanges(
        blocks,
        selectedBlockIds,
        padStart,
        padEnd,
        media && Number.isFinite(media.duration) ? media.duration : undefined,
      );
      if (ranges.length === 0) {
        toast.err(t("soundSub.noExportSelection"));
        return;
      }
      const baseName = exportBaseName.trim() || defaultBaseName;
      const res = await exportAudioClips({
        mediaPath,
        outDir: targetDir,
        baseName,
        format,
        mode,
        ranges,
        fadeSec: fadeEdges ? 0.05 : 0,
        normalize: normalizeAudio,
      });
      let srtSaved = false;
      if (autoExportSrt && (mode === "merge" || mode === "both")) {
        const mergedSubs = buildMergedSubtitles(
          blocks,
          selectedBlockIds,
          padStart,
          padEnd,
          media && Number.isFinite(media.duration) ? media.duration : undefined,
        );
        if (mergedSubs.length > 0) {
          const srtPath = deriveMergedSrtPath(res.files, targetDir, baseName);
          await saveTextFile(srtPath, blocksToSrt(mergedSubs));
          appendLog(`Exported synced .srt to ${srtPath}`, "ok");
          srtSaved = true;
        }
      }
      appendLog(`Exported ${res.files.length} audio file(s) to ${targetDir}`, "ok");
      toast.ok(
        srtSaved
          ? t("soundSub.exportOkWithSrt", { count: res.files.length })
          : t("soundSub.exportOk", { count: res.files.length }),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      appendLog(`Audio export failed: ${msg}`, "err");
      toast.err(t("soundSub.exportFailed", { msg }));
    } finally {
      unlisten();
      setRunning(false);
    }
  };

  const exportTextSrt = async () => {
    if (blocks.length === 0) return;
    const target =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id))
        : blocks;
    const path = await saveDialog({
      defaultPath: mediaPath
        ? mediaPath.replace(/\.[^.]+$/, ".srt")
        : "sermon_clips.srt",
      filters: [{ name: "SubRip (.srt)", extensions: ["srt"] }],
    });
    if (!path) return;
    await saveTextFile(path, blocksToSrt(target));
    toast.ok(t("soundSub.savedSrt", { count: target.length }));
  };

  const exportTextTxt = async () => {
    if (blocks.length === 0) return;
    const target =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id))
        : blocks;
    const content = blocksToParagraphs(blocks, selectedBlockIds);
    if (!content) return;
    const path = await saveDialog({
      defaultPath: mediaPath
        ? mediaPath.replace(/\.[^.]+$/, ".txt")
        : "sermon_clips.txt",
      filters: [{ name: "Plain Text (.txt)", extensions: ["txt"] }],
    });
    if (!path) return;
    await saveTextFile(path, content);
    toast.ok(t("soundSub.savedTxt", { count: target.length }));
  };

  const copyTextParagraphs = async () => {
    if (blocks.length === 0) return;
    const targetCount =
      selectedBlockIds.length > 0
        ? blocks.filter((b) => selectedSet.has(b.id)).length
        : blocks.length;
    const content = blocksToParagraphs(blocks, selectedBlockIds);
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTxt(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTxt(false);
        copyTimerRef.current = null;
      }, 1500);
      toast.ok(t("soundSub.copiedTxt", { count: targetCount }));
    } catch {
      toast.err(t("soundSub.copyFailed"));
    }
  };

  return (
    <section className="dock-panel">
      <div className="dock-panel-head">
        <div className="dock-panel-title-wrap">
          <Download size={14} className="dock-panel-icon" />
          <span className="dock-panel-title">{t("soundSub.exportPanelTitle")}</span>
        </div>
        <div className="dock-panel-actions">
          <span className={`dock-badge${exportCount > 0 ? " is-ready" : ""}`}>
            {t("soundSub.exportBadgeCount", { count: exportCount })}
            {exportTotalSec > 0
              ? ` · ${formatClipDurationSummary(exportTotalSec)}m`
              : ""}
          </span>
        </div>
      </div>

      <div className="dock-panel-body">
        <div className="dock-export-pair">
          <div
            className="dock-seg-group"
            role="radiogroup"
            aria-label={t("soundSub.formatLabel")}
          >
            {(["mp3", "m4a", "wav"] as ClipFormat[]).map((fmt) => (
              <label
                key={fmt}
                className={`dock-seg-pill ${format === fmt ? "checked" : ""}`}
              >
                <input
                  type="radio"
                  name="clip-fmt"
                  checked={format === fmt}
                  onChange={() => setFormat(fmt)}
                />
                .{fmt}
              </label>
            ))}
          </div>

          <div
            className="dock-seg-group"
            role="radiogroup"
            aria-label={t("soundSub.exportModeLabel")}
          >
            <label
              className={`dock-seg-pill ${mode === "merge" ? "checked" : ""}`}
              title={t("soundSub.modeMerged")}
            >
              <input
                type="radio"
                name="clip-mode"
                checked={mode === "merge"}
                onChange={() => setMode("merge")}
              />
              {t("soundSub.modeMergedShort")}
            </label>
            <label
              className={`dock-seg-pill ${mode === "split" ? "checked" : ""}`}
              title={t("soundSub.modeSplit")}
            >
              <input
                type="radio"
                name="clip-mode"
                checked={mode === "split"}
                onChange={() => setMode("split")}
              />
              {t("soundSub.modeSplitShort")}
            </label>
            <label
              className={`dock-seg-pill ${mode === "both" ? "checked" : ""}`}
              title={t("soundSub.modeBoth")}
            >
              <input
                type="radio"
                name="clip-mode"
                checked={mode === "both"}
                onChange={() => setMode("both")}
              />
              {t("soundSub.modeBothShort")}
            </label>
          </div>
        </div>

        {(mode === "merge" || mode === "both") && (
          <label className="dock-check">
            <input
              type="checkbox"
              checked={autoExportSrt}
              onChange={(e) => setAutoExportSrt(e.target.checked)}
            />
            <span>{t("soundSub.alsoExportSrt")}</span>
          </label>
        )}

        <div className="dock-field-row">
          <label className="dock-field-label" htmlFor="sermon-export-name">
            {t("soundSub.outputNameLabel")}
          </label>
          <input
            id="sermon-export-name"
            type="text"
            className="dock-text-input"
            value={exportBaseName}
            onChange={(e) => setExportBaseName(e.target.value)}
            placeholder={defaultBaseName}
          />
        </div>

        <div className="dock-folder-row">
          <button
            type="button"
            className="dock-secondary-btn dock-folder-btn"
            onClick={pickOutFolder}
            title={t("soundSub.pickFolder")}
          >
            <FolderOpen size={13} /> <span>{t("soundSub.folderBtnShort")}</span>
          </button>
          <span
            className="muted sermon-path dock-path-text"
            title={outDir || t("soundSub.noFolder")}
          >
            {outDir || t("soundSub.noFolder")}
          </span>
        </div>

        <div className="sermon-export-row">
          <button
            type="button"
            className="primary dock-cta-btn sermon-export-btn"
            disabled={!mediaPath || blocks.length === 0 || running}
            onClick={runExport}
          >
            {running ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Download size={14} />
            )}
            <span>{t("soundSub.exportAudioBtn", { count: exportCount })}</span>
          </button>

          <button
            type="button"
            className="dock-secondary-btn sermon-export-srt-btn"
            onClick={exportTextSrt}
            disabled={blocks.length === 0}
            title={t("soundSub.exportSrtHint")}
          >
            <FileText size={13} />
            <span>Export .srt</span>
          </button>

          <button
            type="button"
            className="dock-secondary-btn sermon-export-txt-btn"
            onClick={exportTextTxt}
            disabled={blocks.length === 0}
            title={t("soundSub.exportTxtHint")}
          >
            <FileText size={13} />
            <span>{t("soundSub.exportTxtBtn")}</span>
          </button>

          <button
            type="button"
            className="dock-secondary-btn icon-only sermon-export-copy-btn"
            onClick={copyTextParagraphs}
            disabled={blocks.length === 0}
            title={t("soundSub.copyTxtHint")}
            aria-label={t("soundSub.copyTxtHint")}
          >
            {copiedTxt ? <Check size={13} /> : <Copy size={13} />}
          </button>
        </div>
      </div>
    </section>
  );
}
