import { useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderOutput,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Square,
  Upload,
  X,
} from "lucide-react";
import {
  THAI_SHORT_MONTHS,
  daysInMonth,
  formatThaiDateTime,
  parseIsoDateToThaiParts,
  summarizeNextScheduledSlot,
  thaiPartsToIsoDate,
} from "../../lib/autopilot/scan";
import type { AutopilotState } from "../../lib/autopilot/types";
import type { YouTubePrivacyStatus } from "../../lib/youtube/prefs";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { AutopilotPreFlightStrip } from "./AutopilotPreFlightStrip";
import { AutopilotQueueTable } from "./AutopilotQueueTable";
import { useAutopilotController } from "./useAutopilotController";

export interface AutopilotPanelProps {
  /** Initial folder override (falls back to last remembered OneDrive folder). */
  initialFolder?: string;
  /** True when rendered directly as a full tab instead of inside a modal. */
  standalone?: boolean;
  /** Optional callback to sync VideoTab's resume banner when state updates. */
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
  /** Optional callback to close modal and return to VideoTab. */
  onBackToVideoTab?: () => void;
}

export function AutopilotPanel({
  initialFolder,
  standalone = false,
  onStateUpdated,
  onBackToVideoTab,
}: AutopilotPanelProps) {
  const t = useT();
  const [showAdvancedSchedule, setShowAdvancedSchedule] = useState(false);
  const [preFlightConfirmed, setPreFlightConfirmed] = useState(false);
  const ctrl = useAutopilotController({ initialFolder, onStateUpdated });
  const videoOutDir = useAppStore((s) => s.videoOutDir);
  const videoPhotoPath = useAppStore((s) => s.videoPhotoPath);
  const videoPhotoPaths = useAppStore((s) => s.videoPhotoPaths);
  const videoUse16x9 = useAppStore((s) => s.videoUse16x9);
  const videoUse1x1 = useAppStore((s) => s.videoUse1x1);
  const videoUse9x16 = useAppStore((s) => s.videoUse9x16);
  const { state, summary, lockCheck } = ctrl;
  const effectiveOutDir = ctrl.outputDir.trim() || videoOutDir.trim();
  const hasPhotos = videoPhotoPaths.length > 0 || Boolean(videoPhotoPath);
  const hasAnyRatio = videoUse16x9 || videoUse1x1 || videoUse9x16;
  const preFlightReady = hasPhotos && hasAnyRatio && preFlightConfirmed;

  const thaiDateParts =
    parseIsoDateToThaiParts(state.schedule.startDate) ??
    (() => {
      const now = new Date();
      return {
        day: now.getDate(),
        month: now.getMonth() + 1,
        yearBE: now.getFullYear() + 543,
      };
    })();
  const maxDayInSelectedMonth = daysInMonth(
    thaiDateParts.yearBE - 543,
    thaiDateParts.month,
  );
  const currentYearBE = new Date().getFullYear() + 543;
  const yearOptionsSet = new Set<number>();
  for (let y = currentYearBE - 2; y <= currentYearBE + 5; y++) {
    yearOptionsSet.add(y);
  }
  yearOptionsSet.add(thaiDateParts.yearBE);
  const yearOptions = [...yearOptionsSet].sort((a, b) => a - b);

  const nextSlotSummary = summarizeNextScheduledSlot(
    state.items,
    state.schedule.timezoneOffset,
  );

  const handleThaiDateChange = (patch: Partial<typeof thaiDateParts>) => {
    const nextIso = thaiPartsToIsoDate({ ...thaiDateParts, ...patch });
    ctrl.updateSchedule({ startDate: nextIso }, true);
  };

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
    <>
      <div className={`ap-panel${standalone ? " ap-panel-standalone" : ""}`}>
        {/* Pre-flight VideoTab Settings Summary & Gate (T-159) */}
        <AutopilotPreFlightStrip
          items={state.items}
          running={ctrl.running}
          confirmed={preFlightConfirmed}
          onConfirmedChange={setPreFlightConfirmed}
          onBackToVideoTab={standalone ? undefined : onBackToVideoTab}
        />

        {/* Folder bar */}
        <div className="ap-folder-bar">
          <button
            type="button"
            disabled={ctrl.running || ctrl.scanning}
            onClick={() => void ctrl.pickFolder()}
          >
            <FolderOpen size={14} /> {t("autopilot.pickFolder")}
          </button>
          <div className="ap-folder-path" title={ctrl.folder}>
            {ctrl.folder || t("autopilot.noFolder")}
          </div>
          <label className="ap-check-inline">
            <input
              type="checkbox"
              checked={state.recursive}
              disabled={ctrl.running || ctrl.scanning}
              onChange={(e) => ctrl.toggleRecursive(e.target.checked)}
            />
            {t("autopilot.recursive")}
          </label>
          <button
            type="button"
            disabled={!ctrl.folder || ctrl.running || ctrl.scanning}
            onClick={ctrl.rescan}
          >
            {ctrl.scanning ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <RefreshCw size={13} />
            )}{" "}
            {t("autopilot.rescan")}
          </button>
          {ctrl.folder && (
            <span
              className={`ap-badge${ctrl.hasSavedFile ? " ap-badge-ok" : ""}`}
            >
              {ctrl.hasSavedFile
                ? t("autopilot.stateLoaded")
                : t("autopilot.stateNew")}
            </span>
          )}
        </div>

        {/* Local Output Folder bar (T-162: stored per-PC in localStorage, never written to OneDrive JSON) */}
        <div className="ap-output-bar">
          <button
            type="button"
            disabled={ctrl.running}
            onClick={() => void ctrl.pickOutputDir()}
            title={t("autopilot.outputDirHint")}
          >
            <FolderOutput size={14} /> {t("autopilot.pickOutputDir")}
          </button>
          <div
            className="ap-folder-path"
            title={effectiveOutDir || t("autopilot.outputDirSameAsSource")}
          >
            {effectiveOutDir || t("autopilot.outputDirSameAsSource")}
          </div>
          {ctrl.outputDir ? (
            <button
              type="button"
              disabled={ctrl.running}
              onClick={ctrl.clearOutputDir}
              title={t("autopilot.outputDirResetHint")}
            >
              <X size={12} /> {t("autopilot.outputDirReset")}
            </button>
          ) : videoOutDir.trim() ? (
            <span className="ap-badge">{t("autopilot.outputDirFromVideoTab")}</span>
          ) : null}
          <span className="ap-hint">{t("autopilot.outputDirLocalOnly")}</span>
        </div>

        {/* Cross-PC Lock warning */}
        {lockCheck.isLockedByOther && lockCheck.lock && !ctrl.running && (
          <div className="ap-alert" role="alert">
            <span className="ap-alert-main">
              <AlertTriangle size={15} />
              <span>
                {t("autopilot.lockOtherActive", {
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
              onClick={() => void ctrl.startRun({ forceTakeOverLock: true })}
            >
              {t("autopilot.lockTakeOverBtn")}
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

        {/* Summary strip */}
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
            <div className="ap-summary-progress" aria-label="Autopilot progress">
              <div
                className="ap-summary-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Schedule + YouTube Config Grid */}
        <div className="ap-config-grid">
          {/* Schedule Card */}
          <div className="ap-card">
            <div className="ap-card-head">
              <span className="ap-card-title">
                <CalendarClock size={14} /> {t("autopilot.scheduleTitle")}
              </span>
              <button
                type="button"
                disabled={ctrl.running || state.items.length === 0}
                onClick={ctrl.applyScheduleToQueue}
              >
                {t("autopilot.applySchedule")}
              </button>
            </div>
            <div className="ap-field-row">
              <div className="ap-field">
                <span>{t("autopilot.startDateThai")}</span>
                <div className="ap-thai-date">
                  <select
                    aria-label={t("autopilot.dateDay")}
                    value={Math.min(thaiDateParts.day, maxDayInSelectedMonth)}
                    disabled={ctrl.running}
                    onChange={(e) =>
                      handleThaiDateChange({ day: Number(e.target.value) })
                    }
                  >
                    {Array.from(
                      { length: maxDayInSelectedMonth },
                      (_, i) => i + 1,
                    ).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={t("autopilot.dateMonth")}
                    value={thaiDateParts.month}
                    disabled={ctrl.running}
                    onChange={(e) =>
                      handleThaiDateChange({ month: Number(e.target.value) })
                    }
                  >
                    {THAI_SHORT_MONTHS.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={t("autopilot.dateYearBE")}
                    value={thaiDateParts.yearBE}
                    disabled={ctrl.running}
                    onChange={(e) =>
                      handleThaiDateChange({ yearBE: Number(e.target.value) })
                    }
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="ap-field">
                <span>{t("autopilot.dailyTime")}</span>
                <input
                  type="time"
                  value={state.schedule.times[0] ?? "19:00"}
                  disabled={ctrl.running}
                  onChange={(e) =>
                    ctrl.updateSchedule(
                      {
                        times:
                          state.schedule.times.length > 1
                            ? [e.target.value, ...state.schedule.times.slice(1)]
                            : [e.target.value],
                      },
                      true,
                    )
                  }
                />
              </label>
            </div>
            {nextSlotSummary.nextItem && (
              <div className="ap-next-slot" role="status">
                {nextSlotSummary.lastDoneItem && nextSlotSummary.lastDoneDateThai
                  ? t("autopilot.scheduleContinueSummary", {
                      lastDate: nextSlotSummary.lastDoneDateThai,
                      nextTitle: nextSlotSummary.nextItem.title,
                      nextDate: nextSlotSummary.nextPublishAtThai || "—",
                    })
                  : t("autopilot.scheduleNextSummary", {
                      nextTitle: nextSlotSummary.nextItem.title,
                      nextDate: nextSlotSummary.nextPublishAtThai || "—",
                    })}
              </div>
            )}
            <button
              type="button"
              className="ap-adv-toggle"
              onClick={() => setShowAdvancedSchedule((v) => !v)}
            >
              {showAdvancedSchedule ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronRight size={13} />
              )}
              {showAdvancedSchedule
                ? t("autopilot.advancedScheduleHide")
                : t("autopilot.advancedScheduleShow")}
            </button>
            {showAdvancedSchedule && (
              <div className="ap-adv-box">
                <label className="ap-field">
                  <span>{t("autopilot.intervalDays")}</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={state.schedule.intervalDays}
                    disabled={ctrl.running}
                    onChange={(e) =>
                      ctrl.updateSchedule(
                        {
                          intervalDays: Math.max(
                            1,
                            Number(e.target.value) || 1,
                          ),
                        },
                        true,
                      )
                    }
                  />
                </label>
                <label className="ap-field">
                  <span>{t("autopilot.multiTimes")}</span>
                  <input
                    type="text"
                    value={state.schedule.times.join(", ")}
                    placeholder={t("autopilot.multiTimesPh")}
                    disabled={ctrl.running}
                    onChange={(e) =>
                      ctrl.updateSchedule({
                        times: e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </label>
              </div>
            )}
          </div>

          {/* YouTube Config Card */}
          <div className="ap-card">
            <div className="ap-card-head">
              <span className="ap-card-title">
                <Upload size={14} /> {t("autopilot.youtubeTitle")}
              </span>
              <span
                className={`ap-badge${ctrl.ytChannel ? " ap-badge-ok" : " ap-badge-warn"}`}
              >
                {ctrl.ytChannel
                  ? t("autopilot.ytConnected", { channel: ctrl.ytChannel })
                  : t("autopilot.ytNotConnected")}
              </span>
            </div>
            <label className="ap-field">
              <span>{t("autopilot.descPrefix")}</span>
              <textarea
                rows={2}
                value={state.youtube.descriptionPrefix}
                placeholder={t("autopilot.descPrefixPh")}
                disabled={ctrl.running}
                onChange={(e) =>
                  ctrl.updateYouTube({ descriptionPrefix: e.target.value })
                }
              />
            </label>
            <div className="ap-field-row">
              <label className="ap-field">
                <span>{t("autopilot.tags")}</span>
                <input
                  type="text"
                  value={state.youtube.tags}
                  disabled={ctrl.running}
                  onChange={(e) => ctrl.updateYouTube({ tags: e.target.value })}
                />
              </label>
              <label className="ap-field">
                <span>{t("autopilot.playlist")}</span>
                <select
                  value={state.youtube.playlistId}
                  disabled={ctrl.running}
                  onChange={(e) =>
                    ctrl.updateYouTube({ playlistId: e.target.value })
                  }
                >
                  <option value="">{t("autopilot.noPlaylist")}</option>
                  {ctrl.ytPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ap-field-row">
              <label className="ap-field">
                <span>{t("autopilot.privacyFallback")}</span>
                <select
                  value={state.youtube.privacyStatus}
                  disabled={ctrl.running}
                  onChange={(e) =>
                    ctrl.updateYouTube({
                      privacyStatus: e.target.value as YouTubePrivacyStatus,
                    })
                  }
                >
                  <option value="private">
                    {t("settings.accPrivacyPrivate")}
                  </option>
                  <option value="unlisted">
                    {t("settings.accPrivacyUnlisted")}
                  </option>
                  <option value="public">
                    {t("settings.accPrivacyPublic")}
                  </option>
                </select>
              </label>
              <label className="ap-check-inline" style={{ alignSelf: "end" }}>
                <input
                  type="checkbox"
                  checked={state.youtube.autoThumbnail}
                  disabled={ctrl.running}
                  onChange={(e) =>
                    ctrl.updateYouTube({ autoThumbnail: e.target.checked })
                  }
                />
                {t("autopilot.autoThumb")}
              </label>
            </div>
            <label className="ap-check-inline">
              <input
                type="checkbox"
                checked={state.deleteMp4AfterUpload}
                disabled={ctrl.running}
                onChange={(e) => ctrl.setDeleteMp4AfterUpload(e.target.checked)}
              />
              <span className="ap-hint">{t("autopilot.deleteMp4After")}</span>
            </label>
          </div>
        </div>

        {/* Editable Queue Table */}
        <AutopilotQueueTable
          items={state.items}
          disabled={ctrl.running}
          timezoneOffset={state.schedule.timezoneOffset}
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
        />
      </div>

      {/* Footer Actions */}
      <footer className="ap-footer">
        <div
          className={`ap-last-log${
            ctrl.lastLog?.level === "err"
              ? " is-err"
              : ctrl.lastLog?.level === "ok"
                ? " is-ok"
                : ""
          }`}
          title={ctrl.lastLog?.message ?? ""}
        >
          {ctrl.lastLog?.message ?? ""}
        </div>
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
            disabled={!ctrl.folder}
            onClick={() => void ctrl.startRun({ retryFailed: true })}
          >
            <RotateCcw size={14} />{" "}
            {t("autopilot.retryFailedBtn", { count: summary.failed })}
          </button>
        )}
        {ctrl.running ? (
          ctrl.stopMode === "immediate" ? (
            <button type="button" className="danger" disabled>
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
                <PauseCircle size={14} /> {t("autopilot.stopAfterCurrentBtn")}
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
            className="primary"
            disabled={
              !ctrl.folder ||
              runnableCount === 0 ||
              lockCheck.isLockedByOther ||
              !preFlightReady
            }
            title={
              !preFlightConfirmed && hasPhotos && hasAnyRatio
                ? t("autopilot.preflightConfirmRequiredHint")
                : undefined
            }
            onClick={() => void ctrl.startRun()}
          >
            <Play size={14} />{" "}
            {t("autopilot.startBtn", { count: runnableCount })}
          </button>
        )}
      </footer>
    </>
  );
}
