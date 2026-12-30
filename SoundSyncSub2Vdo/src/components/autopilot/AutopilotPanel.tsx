import { useEffect, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  Loader2,
  PauseCircle,
  Play,
  RotateCcw,
  Save,
  Square,
} from "lucide-react";
import { formatThaiDateTime } from "../../lib/autopilot/scan";
import type { AutopilotState } from "../../lib/autopilot/types";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { AutopilotConfigCards } from "./AutopilotConfigCards";
import { AutopilotFoldersCard } from "./AutopilotFoldersCard";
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

            <AutopilotFoldersCard
              open={cardOpen.folders}
              onToggle={() => toggleCard("folders")}
              folder={ctrl.folder}
              outputDir={ctrl.outputDir}
              videoOutDir={videoOutDir}
              hasSavedFile={ctrl.hasSavedFile}
              recursive={state.recursive}
              running={ctrl.running}
              scanning={ctrl.scanning}
              onPickFolder={() => void ctrl.pickFolder()}
              onRescan={ctrl.rescan}
              onToggleRecursive={ctrl.toggleRecursive}
              onPickOutputDir={() => void ctrl.pickOutputDir()}
              onClearOutputDir={ctrl.clearOutputDir}
            />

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
