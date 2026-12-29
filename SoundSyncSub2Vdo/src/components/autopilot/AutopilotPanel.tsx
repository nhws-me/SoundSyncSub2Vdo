import { useEffect, useState, type CSSProperties } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  FolderOutput,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Square,
  X,
} from "lucide-react";
import {
  formatThaiDateTime,
  getLeafFolderName,
} from "../../lib/autopilot/scan";
import type { AutopilotState } from "../../lib/autopilot/types";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { AutopilotConfigCards } from "./AutopilotConfigCards";
import { AutopilotPreFlightStrip } from "./AutopilotPreFlightStrip";
import { AutopilotProfileBar } from "./AutopilotProfileBar";
import { AutopilotQueueTable } from "./AutopilotQueueTable";
import { useAutopilotController } from "./useAutopilotController";
import { useAutopilotSidebarResize } from "./useAutopilotSidebarResize";

export interface AutopilotPanelProps {
  /** Initial folder override (falls back to last remembered OneDrive folder). */
  initialFolder?: string;
  /** True when rendered directly as a full tab instead of inside a modal. */
  standalone?: boolean;
  /** Optional callback to sync VideoTab's resume banner when state updates. */
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
  /** Optional callback to return to VideoTab. */
  onBackToVideoTab?: () => void;
}

type SidebarCardKey = "folders" | "preflight" | "schedule" | "youtube";
type SidebarCardOpenState = Record<SidebarCardKey, boolean>;

const AP_CARD_OPEN_KEY = "soundsyncsub2vdo.autopilot.cardOpen";
const DEFAULT_CARD_OPEN: SidebarCardOpenState = {
  folders: true,
  preflight: true,
  schedule: true,
  youtube: true,
};

function loadCardOpenState(): SidebarCardOpenState {
  try {
    const raw = window.localStorage.getItem(AP_CARD_OPEN_KEY);
    if (!raw) return DEFAULT_CARD_OPEN;
    const parsed = JSON.parse(raw) as Partial<SidebarCardOpenState>;
    return {
      folders: typeof parsed.folders === "boolean" ? parsed.folders : true,
      preflight:
        typeof parsed.preflight === "boolean" ? parsed.preflight : true,
      schedule: typeof parsed.schedule === "boolean" ? parsed.schedule : true,
      youtube: typeof parsed.youtube === "boolean" ? parsed.youtube : true,
    };
  } catch {
    return DEFAULT_CARD_OPEN;
  }
}

export function AutopilotPanel({
  initialFolder,
  standalone = false,
  onStateUpdated,
  onBackToVideoTab,
}: AutopilotPanelProps) {
  const t = useT();
  const [preFlightConfirmed, setPreFlightConfirmed] = useState(false);
  const [cardOpen, setCardOpen] =
    useState<SidebarCardOpenState>(loadCardOpenState);
  const { rightOpen, rightWidth, startResizeRight } =
    useAutopilotSidebarResize();

  useEffect(() => {
    try {
      window.localStorage.setItem(AP_CARD_OPEN_KEY, JSON.stringify(cardOpen));
    } catch {
      // ignore storage errors
    }
  }, [cardOpen]);

  const toggleCard = (key: SidebarCardKey) =>
    setCardOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  const ctrl = useAutopilotController({ initialFolder, onStateUpdated });
  const videoOutDir = useAppStore((s) => s.videoOutDir);
  const videoPhotoPath = useAppStore((s) => s.videoPhotoPath);
  const videoPhotoPaths = useAppStore((s) => s.videoPhotoPaths);
  const videoUse16x9 = useAppStore((s) => s.videoUse16x9);
  const videoUse1x1 = useAppStore((s) => s.videoUse1x1);
  const videoUse9x16 = useAppStore((s) => s.videoUse9x16);
  const videoTitleMode = useAppStore((s) => s.videoTitleMode);
  const videoTitleDelimiter = useAppStore((s) => s.videoTitleDelimiter);
  const { state, summary, lockCheck } = ctrl;
  const effectiveOutDir = ctrl.outputDir.trim() || videoOutDir.trim();
  const sourceLeafName = getLeafFolderName(ctrl.folder);
  const outputLeafName = getLeafFolderName(effectiveOutDir);
  const hasPhotos = videoPhotoPaths.length > 0 || Boolean(videoPhotoPath);
  const hasAnyRatio = videoUse16x9 || videoUse1x1 || videoUse9x16;
  const hasCriticalWarning = !hasPhotos || !hasAnyRatio;
  const preFlightReady = hasPhotos && hasAnyRatio && preFlightConfirmed;

  const runnableCount = state.items.filter(
    (it) =>
      it.included &&
      it.status !== "done" &&
      it.status !== "skipped" &&
      it.status !== "failed",
  ).length;
  const progressPct =
    summary.included > 0
      ? Math.round((summary.done / summary.included) * 100)
      : 0;

  return (
    <div className={`ap-panel${standalone ? " ap-panel-standalone" : ""}`}>
      {/* Full-width Alerts (only rendered when active) */}
      {(lockCheck.isLockedByOther && lockCheck.lock && !ctrl.running) ||
      (lockCheck.state === "stale" && lockCheck.lock && !ctrl.running) ||
      ctrl.quotaPausedMsg ? (
        <div className="ap-alerts-bar">
          {lockCheck.isLockedByOther && lockCheck.lock && !ctrl.running && (
            <div className="ap-alert" role="alert">
              <span className="ap-alert-main">
                <AlertTriangle size={15} />
                <span>
                  {lockCheck.lock.activeHost === ctrl.hostId
                    ? t("autopilot.lockSameHostActive", {
                        time: formatThaiDateTime(
                          lockCheck.lock.heartbeatAt,
                          state.schedule.timezoneOffset,
                        ),
                      })
                    : t("autopilot.lockOtherActive", {
                        host: lockCheck.lock.activeHost,
                        time: formatThaiDateTime(
                          lockCheck.lock.heartbeatAt,
                          state.schedule.timezoneOffset,
                        ),
                      })}
                </span>
              </span>
              <button
                type="button"
                disabled={hasCriticalWarning}
                onClick={() => void ctrl.startRun({ forceTakeOverLock: true })}
              >
                {lockCheck.lock.activeHost === ctrl.hostId
                  ? t("autopilot.lockTakeOverSameHostBtn")
                  : t("autopilot.lockTakeOverBtn")}
              </button>
            </div>
          )}

          {lockCheck.state === "stale" && lockCheck.lock && !ctrl.running && (
            <div className="ap-alert" role="status">
              <span className="ap-alert-main">
                <AlertTriangle size={15} />
                <span>
                  {t("autopilot.lockStale", {
                    host: lockCheck.lock.activeHost,
                    time: formatThaiDateTime(
                      lockCheck.lock.heartbeatAt,
                      state.schedule.timezoneOffset,
                    ),
                  })}
                </span>
              </span>
            </div>
          )}

          {ctrl.quotaPausedMsg && (
            <div className="ap-alert ap-alert-err" role="alert">
              <span className="ap-alert-main">
                <AlertTriangle size={15} />
                <span>{t("autopilot.quotaPausedToast")}</span>
              </span>
            </div>
          )}
        </div>
      ) : null}

      {/* Main Layout: Table Left + Resizable/Collapsible Settings Sidebar Right (matches SoundSubTab) */}
      <div
        className={`ap-two-col${rightOpen ? "" : " right-collapsed"}`}
        style={
          rightOpen
            ? ({ "--ap-right-width": `${rightWidth}px` } as CSSProperties)
            : undefined
        }
      >
        {/* Left Main Pane: Summary Progress Strip + Full-Height Queue Table */}
        <section className="ap-main-left">
          {state.items.length > 0 && (
            <div className="ap-summary">
              <span className="ap-badge">
                {t("autopilot.summaryTotal", { count: summary.total })}
              </span>
              <span className="ap-badge ap-badge-accent">
                {t("autopilot.summaryIncluded", { count: summary.included })}
              </span>
              <span className="ap-badge ap-badge-ok">
                {t("autopilot.summaryDone", { count: summary.done })}
              </span>
              <span className="ap-badge ap-badge-warn">
                {t("autopilot.summaryRendered", { count: summary.rendered })}
              </span>
              <span className="ap-badge">
                {t("autopilot.summaryPending", { count: summary.pending })}
              </span>
              {summary.failed > 0 && (
                <span className="ap-badge ap-badge-err">
                  {t("autopilot.summaryFailed", { count: summary.failed })}
                </span>
              )}
              <div
                className="ap-summary-progress"
                aria-label="Autopilot progress"
              >
                <div
                  className="ap-summary-progress-fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <AutopilotQueueTable
            items={state.items}
            disabled={ctrl.running}
            timezoneOffset={state.schedule.timezoneOffset}
            titleMode={videoTitleMode}
            titleDelimiter={videoTitleDelimiter}
            renderProgressPct={ctrl.renderProgress?.pct ?? null}
            uploadProgressPct={ctrl.uploadProgress?.pct ?? null}
            onToggleItem={ctrl.toggleItemIncluded}
            onChangeTitle={ctrl.updateItemTitle}
            onMoveItem={ctrl.moveItem}
            onToggleSubfolder={ctrl.toggleSubfolder}
            onMarkUpToHere={ctrl.markUpToHereDone}
            onMarkFolderDone={ctrl.markFolderDone}
            onRetryOne={(rel) =>
              void ctrl.startRun({ retryFailed: true, onlyRelPaths: [rel] })
            }
            onReuploadItem={ctrl.reuploadDoneItem}
          />
        </section>

        {/* Draggable / Collapsible Vertical Resizer (matches SoundSubTab) */}
        <div
          className={`sermon-resizer ap-resizer${rightOpen ? "" : " is-collapsed"}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("soundSub.resizerLabel")}
          title={rightOpen ? t("soundSub.resizerHint") : t("soundSub.showSidebar")}
          onPointerDown={startResizeRight}
        >
          <span className="sermon-resizer-grip" aria-hidden="true" />
        </div>

        {/* Right Sidebar: Profile Dropdown, Folders, Pre-Flight Card, Schedule, YouTube & Action Footer */}
        <aside
          className="ap-sidebar-right"
          style={rightOpen ? undefined : { display: "none" }}
        >
          <div className="ap-sidebar-scroll">
            <AutopilotProfileBar
              profiles={ctrl.profiles}
              activeProfileId={ctrl.activeProfileId}
              folder={ctrl.folder}
              running={ctrl.running}
              scanning={ctrl.scanning}
              onCreateProfile={ctrl.createProfile}
              onSwitchProfile={(id) => {
                setPreFlightConfirmed(false);
                void ctrl.switchProfile(id);
              }}
              onRenameProfile={ctrl.renameProfile}
              onDeleteProfile={ctrl.deleteProfile}
            />

            <div className="ap-card ap-folders-card">
              <div className="ap-card-head">
                <button
                  type="button"
                  className="ap-card-collapse-btn ap-card-title"
                  aria-expanded={cardOpen.folders}
                  title={t("autopilot.collapseCardHint")}
                  onClick={() => toggleCard("folders")}
                >
                  {cardOpen.folders ? (
                    <ChevronDown size={15} />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                  <FolderOpen size={15} />
                  <span>{t("autopilot.foldersCardTitle")}</span>
                </button>
              </div>

              {cardOpen.folders && (
                <div className="ap-folder-blocks">
                  {/* Block 1: Source Folder (Audio + .srt) */}
                  <div className="ap-folder-block">
                    <div className="ap-folder-block-head">
                      <span className="ap-folder-block-label">
                        <FolderOpen size={13} />
                        <span>{t("autopilot.sourceFolderLabel")}</span>
                      </span>
                      {ctrl.folder && (
                        <span
                          className={`ap-badge${ctrl.hasSavedFile ? " ap-badge-ok" : ""}`}
                          title={
                            ctrl.hasSavedFile
                              ? t("autopilot.stateLoaded")
                              : t("autopilot.stateNew")
                          }
                        >
                          {ctrl.hasSavedFile
                            ? t("autopilot.stateLoadedShort")
                            : t("autopilot.stateNewShort")}
                        </span>
                      )}
                    </div>

                    <div className="ap-folder-block-main">
                      <button
                        type="button"
                        className={`ap-folder-leaf-btn${sourceLeafName ? "" : " is-empty"}`}
                        disabled={ctrl.running || ctrl.scanning}
                        title={
                          ctrl.folder
                            ? `${ctrl.folder}\n${t("autopilot.pickFolderShortHint")}`
                            : t("autopilot.noFolder")
                        }
                        onClick={() => void ctrl.pickFolder()}
                      >
                        {sourceLeafName || t("autopilot.pickFolder")}
                      </button>
                      {ctrl.folder && (
                        <button
                          type="button"
                          className="ap-ghost-icon-btn"
                          title={t("autopilot.openInExplorerHint")}
                          aria-label={t("autopilot.openInExplorerHint")}
                          onClick={() => void openPath(ctrl.folder)}
                        >
                          <ExternalLink size={15} />
                        </button>
                      )}
                    </div>

                    <div className="ap-folder-block-actions">
                      <button
                        type="button"
                        disabled={!ctrl.folder || ctrl.running || ctrl.scanning}
                        onClick={ctrl.rescan}
                      >
                        {ctrl.scanning ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <RefreshCw size={14} />
                        )}{" "}
                        {t("autopilot.rescan")}
                      </button>
                      <label className="ap-check-inline">
                        <input
                          type="checkbox"
                          checked={state.recursive}
                          disabled={ctrl.running || ctrl.scanning}
                          onChange={(e) =>
                            ctrl.toggleRecursive(e.target.checked)
                          }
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
                      {ctrl.outputDir ? (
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
                        disabled={ctrl.running}
                        title={
                          effectiveOutDir
                            ? `${effectiveOutDir}\n${t("autopilot.outputDirHint")}`
                            : t("autopilot.outputDirSameAsSource")
                        }
                        onClick={() => void ctrl.pickOutputDir()}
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

                    {ctrl.outputDir && (
                      <div className="ap-folder-block-actions">
                        <button
                          type="button"
                          disabled={ctrl.running}
                          onClick={ctrl.clearOutputDir}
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

            <AutopilotPreFlightStrip
              items={state.items}
              running={ctrl.running}
              onBackToVideoTab={onBackToVideoTab}
              open={cardOpen.preflight}
              onToggle={() => toggleCard("preflight")}
            />

            <AutopilotConfigCards
              ctrl={ctrl}
              scheduleOpen={cardOpen.schedule}
              onToggleSchedule={() => toggleCard("schedule")}
              youtubeOpen={cardOpen.youtube}
              onToggleYoutube={() => toggleCard("youtube")}
            />
          </div>

          {/* Action Card pinned to bottom of right sidebar */}
          <footer className="ap-sidebar-footer">
            {ctrl.lastLog?.message && (
              <div
                className={`ap-last-log${
                  ctrl.lastLog.level === "err"
                    ? " is-err"
                    : ctrl.lastLog.level === "ok"
                      ? " is-ok"
                      : ""
                }`}
                title={ctrl.lastLog.message}
              >
                {ctrl.lastLog.message}
              </div>
            )}

            {!ctrl.running && (
              <label
                className={`ap-footer-confirm${hasCriticalWarning ? " is-disabled" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={preFlightConfirmed}
                  disabled={hasCriticalWarning}
                  onChange={(e) => setPreFlightConfirmed(e.target.checked)}
                />
                <span>{t("autopilot.preflightConfirmLabel")}</span>
              </label>
            )}

            <div className="ap-sidebar-actions">
              <button
                type="button"
                disabled={!ctrl.folder || ctrl.running}
                onClick={() => void ctrl.saveStateNow()}
              >
                <Save size={14} /> {t("autopilot.saveBtn")}
              </button>
              {summary.failed > 0 && !ctrl.running && (
                <button
                  type="button"
                  disabled={!ctrl.folder || lockCheck.isLockedByOther}
                  title={
                    lockCheck.isLockedByOther
                      ? t("autopilot.lockStartBlockedHint")
                      : undefined
                  }
                  onClick={() => void ctrl.startRun({ retryFailed: true })}
                >
                  <RotateCcw size={14} />{" "}
                  {t("autopilot.retryFailedBtn", { count: summary.failed })}
                </button>
              )}
              {ctrl.running ? (
                ctrl.stopMode === "immediate" ? (
                  <button
                    type="button"
                    className="danger ap-start-btn"
                    disabled
                  >
                    <Loader2 size={14} className="spin" />{" "}
                    {t("autopilot.stoppingImmediate")}
                  </button>
                ) : ctrl.stopMode === "after-current" ? (
                  <>
                    <span className="ap-badge ap-badge-warn">
                      <Loader2 size={12} className="spin" />{" "}
                      {t("autopilot.stoppingAfterCurrent")}
                    </span>
                    <button
                      type="button"
                      className="danger"
                      onClick={ctrl.stopImmediate}
                      title={t("autopilot.stopImmediateHint")}
                    >
                      <Square size={14} /> {t("autopilot.stopImmediateBtn")}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={ctrl.stopAfterCurrent}
                      title={t("autopilot.stopAfterCurrentHint")}
                    >
                      <PauseCircle size={14} />{" "}
                      {t("autopilot.stopAfterCurrentBtn")}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={ctrl.stopImmediate}
                      title={t("autopilot.stopImmediateHint")}
                    >
                      <Square size={14} /> {t("autopilot.stopImmediateBtn")}
                    </button>
                  </>
                )
              ) : (
                <button
                  type="button"
                  className="primary ap-start-btn"
                  disabled={
                    !ctrl.folder ||
                    runnableCount === 0 ||
                    lockCheck.isLockedByOther ||
                    !preFlightReady
                  }
                  title={
                    lockCheck.isLockedByOther
                      ? t("autopilot.lockStartBlockedHint")
                      : !preFlightConfirmed && hasPhotos && hasAnyRatio
                        ? t("autopilot.preflightConfirmRequiredHint")
                        : undefined
                  }
                  onClick={() => void ctrl.startRun()}
                >
                  <Play size={14} />{" "}
                  {t("autopilot.startBtn", { count: runnableCount })}
                </button>
              )}
            </div>
          </footer>
        </aside>
      </div>
    </div>
  );
}
