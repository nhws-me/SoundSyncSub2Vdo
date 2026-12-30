import { openPath } from "@tauri-apps/plugin-opener";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  FolderOutput,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { getLeafFolderName } from "../../lib/autopilot/scan";
import { useT } from "../../state/useT";

interface AutopilotFoldersCardProps {
  open: boolean;
  onToggle: () => void;
  folder: string;
  outputDir: string;
  videoOutDir: string;
  hasSavedFile: boolean;
  recursive: boolean;
  running: boolean;
  scanning: boolean;
  onPickFolder: () => void;
  onRescan: () => void;
  onToggleRecursive: (checked: boolean) => void;
  onPickOutputDir: () => void;
  onClearOutputDir: () => void;
}

export function AutopilotFoldersCard({
  open,
  onToggle,
  folder,
  outputDir,
  videoOutDir,
  hasSavedFile,
  recursive,
  running,
  scanning,
  onPickFolder,
  onRescan,
  onToggleRecursive,
  onPickOutputDir,
  onClearOutputDir,
}: AutopilotFoldersCardProps) {
  const t = useT();
  const effectiveOutDir = outputDir.trim() || videoOutDir.trim();
  const sourceLeafName = getLeafFolderName(folder);
  const outputLeafName = getLeafFolderName(effectiveOutDir);

  return (
    <div className="ap-card ap-folders-card">
      <div className="ap-card-head">
        <button
          type="button"
          className="ap-card-collapse-btn ap-card-title"
          aria-expanded={open}
          title={t("autopilot.collapseCardHint")}
          onClick={onToggle}
        >
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <FolderOpen size={15} />
          <span>{t("autopilot.foldersCardTitle")}</span>
        </button>
      </div>

      {open && (
        <div className="ap-folder-blocks">
          {/* Block 1: Source Folder (Audio + .srt) */}
          <div className="ap-folder-block">
            <div className="ap-folder-block-head">
              <span className="ap-folder-block-label">
                <FolderOpen size={13} />
                <span>{t("autopilot.sourceFolderLabel")}</span>
              </span>
              {folder && (
                <span
                  className={`ap-badge${hasSavedFile ? " ap-badge-ok" : ""}`}
                  title={
                    hasSavedFile
                      ? t("autopilot.stateLoaded")
                      : t("autopilot.stateNew")
                  }
                >
                  {hasSavedFile
                    ? t("autopilot.stateLoadedShort")
                    : t("autopilot.stateNewShort")}
                </span>
              )}
            </div>

            <div className="ap-folder-block-main">
              <button
                type="button"
                className={`ap-folder-leaf-btn${sourceLeafName ? "" : " is-empty"}`}
                disabled={running || scanning}
                title={
                  folder
                    ? `${folder}\n${t("autopilot.pickFolderShortHint")}`
                    : t("autopilot.noFolder")
                }
                onClick={onPickFolder}
              >
                {sourceLeafName || t("autopilot.pickFolder")}
              </button>
              {folder && (
                <button
                  type="button"
                  className="ap-ghost-icon-btn"
                  title={t("autopilot.openInExplorerHint")}
                  aria-label={t("autopilot.openInExplorerHint")}
                  onClick={() => void openPath(folder)}
                >
                  <ExternalLink size={15} />
                </button>
              )}
            </div>

            <div className="ap-folder-block-actions">
              <button
                type="button"
                disabled={!folder || running || scanning}
                onClick={onRescan}
              >
                {scanning ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <RefreshCw size={14} />
                )}{" "}
                {t("autopilot.rescan")}
              </button>
              <label className="ap-check-inline">
                <input
                  type="checkbox"
                  checked={recursive}
                  disabled={running || scanning}
                  onChange={(e) => onToggleRecursive(e.target.checked)}
                />
                {t("autopilot.recursive")}
              </label>
            </div>
          </div>

          {/* Block 2: Output Folder (.mp4) */}
          <div className="ap-folder-block">
            <div className="ap-folder-block-head">
              <span className="ap-folder-block-label">
                <FolderOutput size={13} />
                <span>{t("autopilot.outputFolderLabel")}</span>
              </span>
              {outputDir ? (
                <span
                  className="ap-badge ap-badge-accent"
                  title={t("autopilot.outputDirLocalOnly")}
                >
                  {t("autopilot.outputDirBadgeLocal")}
                </span>
              ) : videoOutDir.trim() ? (
                <span
                  className="ap-badge"
                  title={t("autopilot.outputDirFromVideoTab")}
                >
                  {t("autopilot.outputDirBadgeVideoTab")}
                </span>
              ) : null}
            </div>

            <div className="ap-folder-block-main">
              <button
                type="button"
                className={`ap-folder-leaf-btn${outputLeafName ? "" : " is-empty"}`}
                disabled={running}
                title={
                  effectiveOutDir
                    ? `${effectiveOutDir}\n${t("autopilot.outputDirHint")}`
                    : t("autopilot.outputDirSameAsSource")
                }
                onClick={onPickOutputDir}
              >
                {outputLeafName || t("autopilot.outputDirSameAsSource")}
              </button>
              {effectiveOutDir && (
                <button
                  type="button"
                  className="ap-ghost-icon-btn"
                  title={t("autopilot.openInExplorerHint")}
                  aria-label={t("autopilot.openInExplorerHint")}
                  onClick={() => void openPath(effectiveOutDir)}
                >
                  <ExternalLink size={15} />
                </button>
              )}
            </div>

            {outputDir && (
              <div className="ap-folder-block-actions">
                <button
                  type="button"
                  disabled={running}
                  onClick={onClearOutputDir}
                  title={t("autopilot.outputDirResetHint")}
                >
                  <X size={13} /> {t("autopilot.outputDirReset")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
