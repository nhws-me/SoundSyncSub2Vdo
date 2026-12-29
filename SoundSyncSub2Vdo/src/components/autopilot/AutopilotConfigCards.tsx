import { useRef, useState } from "react";
import {
  Calendar,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Upload,
} from "lucide-react";
import {
  formatThaiDate,
  summarizeNextScheduledSlot,
} from "../../lib/autopilot/scan";
import type { YouTubePrivacyStatus } from "../../lib/youtube/prefs";
import { useT } from "../../state/useT";
import type { useAutopilotController } from "./useAutopilotController";

type Controller = ReturnType<typeof useAutopilotController>;

export interface AutopilotConfigCardsProps {
  ctrl: Controller;
}

/**
 * Left-sidebar configuration cards: Schedule (with single-click Thai Buddhist
 * Era calendar picker) and YouTube defaults.
 */
export function AutopilotConfigCards({ ctrl }: AutopilotConfigCardsProps) {
  const t = useT();
  const [showAdvancedSchedule, setShowAdvancedSchedule] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const { state } = ctrl;

  const nextSlotSummary = summarizeNextScheduledSlot(
    state.items,
    state.schedule.timezoneOffset,
  );

  const displayThaiDate =
    formatThaiDate(state.schedule.startDate) || state.schedule.startDate || "—";

  const openNativeDatePicker = () => {
    const el = dateInputRef.current;
    if (!el || ctrl.running) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback when showPicker is blocked or unsupported
      }
    }
    el.focus();
    el.click();
  };

  return (
    <>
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
            <div className="ap-date-picker">
              <button
                type="button"
                className="ap-date-trigger"
                disabled={ctrl.running}
                title={t("autopilot.datePickerHint")}
                onClick={openNativeDatePicker}
              >
                <Calendar size={14} className="ap-date-icon" />
                <span>{displayThaiDate}</span>
              </button>
              <input
                ref={dateInputRef}
                type="date"
                className="ap-date-native"
                tabIndex={-1}
                aria-label={t("autopilot.startDateThai")}
                value={state.schedule.startDate}
                disabled={ctrl.running}
                onChange={(e) => {
                  if (e.target.value) {
                    ctrl.updateSchedule({ startDate: e.target.value }, true);
                  }
                }}
              />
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
                      intervalDays: Math.max(1, Number(e.target.value) || 1),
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
              <option value="private">{t("settings.accPrivacyPrivate")}</option>
              <option value="unlisted">
                {t("settings.accPrivacyUnlisted")}
              </option>
              <option value="public">{t("settings.accPrivacyPublic")}</option>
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
    </>
  );
}
