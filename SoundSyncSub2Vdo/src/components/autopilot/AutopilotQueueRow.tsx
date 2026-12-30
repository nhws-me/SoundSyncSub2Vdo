import type { RefObject } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  Cloud,
  CloudUpload,
  Film,
  Loader2,
  MoreVertical,
  RotateCcw,
} from "lucide-react";
import type { TitleRuleMode } from "../../lib/ambient/title";
import { resolveAutopilotInVideoTitle } from "../../lib/autopilot/runnerHelpers";
import { formatThaiDateTime } from "../../lib/autopilot/scan";
import type { AutopilotReuploadMode } from "../../lib/autopilot/state";
import type {
  AutopilotItem,
  AutopilotItemStatus,
} from "../../lib/autopilot/types";
import { useT } from "../../state/useT";

const STATUS_BADGE_CLASS: Record<AutopilotItemStatus, string> = {
  pending: "ap-badge",
  rendering: "ap-badge ap-badge-render",
  rendered: "ap-badge ap-badge-warn",
  uploading: "ap-badge ap-badge-upload",
  done: "ap-badge ap-badge-ok",
  failed: "ap-badge ap-badge-err",
  skipped: "ap-badge",
};

interface AutopilotQueueRowProps {
  item: AutopilotItem;
  realIdx: number;
  totalCount: number;
  disabled: boolean;
  timezoneOffset?: string;
  titleMode: TitleRuleMode;
  titleDelimiter: string;
  statusLabel: string;
  isMenuOpen: boolean;
  menuWrapRef: RefObject<HTMLDivElement | null>;
  onToggleItem: (relPath: string, included: boolean) => void;
  onChangeTitle: (relPath: string, title: string) => void;
  onMoveItem: (relPath: string, dir: -1 | 1) => void;
  onMarkUpToHere: (relPath: string) => void;
  onRetryOne: (relPath: string) => void;
  onReuploadItem: (relPath: string, mode: AutopilotReuploadMode) => void;
  onToggleMenu: (relPath: string) => void;
  onCloseMenu: () => void;
}

export function AutopilotQueueRow({
  item: it,
  realIdx,
  totalCount,
  disabled,
  timezoneOffset,
  titleMode,
  titleDelimiter,
  statusLabel,
  isMenuOpen,
  menuWrapRef,
  onToggleItem,
  onChangeTitle,
  onMoveItem,
  onMarkUpToHere,
  onRetryOne,
  onReuploadItem,
  onToggleMenu,
  onCloseMenu,
}: AutopilotQueueRowProps) {
  const t = useT();
  const transformedTitle = resolveAutopilotInVideoTitle(
    it.title,
    it.relPath,
    titleMode,
    titleDelimiter,
  );
  const rowClass = [
    it.status === "done" ? "is-done" : "",
    !it.included ? "is-excluded" : "",
    it.status === "rendering" ? "is-lane-render" : "",
    it.status === "uploading" ? "is-lane-upload" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <tr className={rowClass}>
      <td className="ap-col-include">
        <input
          type="checkbox"
          checked={it.included}
          disabled={disabled}
          onChange={(e) => onToggleItem(it.relPath, e.target.checked)}
          aria-label={it.title || it.relPath}
        />
      </td>
      <td className="ap-col-order">
        <div className="ap-order-btns">
          <span className="muted" style={{ minWidth: 24 }}>
            {realIdx + 1}
          </span>
          <button
            type="button"
            disabled={disabled || realIdx <= 0}
            onClick={() => onMoveItem(it.relPath, -1)}
            title="Move up"
          >
            <ArrowUp size={11} />
          </button>
          <button
            type="button"
            disabled={disabled || realIdx >= totalCount - 1}
            onClick={() => onMoveItem(it.relPath, 1)}
            title="Move down"
          >
            <ArrowDown size={11} />
          </button>
        </div>
      </td>
      <td className="ap-col-episode">
        <input
          type="text"
          className="ap-title-input"
          value={it.title}
          disabled={disabled || it.status === "done"}
          onChange={(e) => onChangeTitle(it.relPath, e.target.value)}
        />
        <div className="ap-rel-path" title={it.relPath}>
          {it.isCloudOnly && (
            <span
              title={t("autopilot.cloudOnlyHint")}
              style={{ marginRight: 4, verticalAlign: "middle" }}
            >
              <Cloud size={11} />
            </span>
          )}
          {it.relPath}
        </div>
        {it.error && <div className="ap-row-error">{it.error}</div>}
      </td>
      <td className="ap-col-transformed">
        <div className="ap-transformed-title" title={transformedTitle}>
          {transformedTitle}
        </div>
      </td>
      <td className="ap-col-status">
        <span className={STATUS_BADGE_CLASS[it.status]}>
          {it.status === "rendering" && (
            <>
              <Film size={11} />
              <Loader2 size={10} className="spin" />
            </>
          )}
          {it.status === "uploading" && <CloudUpload size={11} />}
          {statusLabel}
        </span>
      </td>
      <td className="ap-col-schedule">
        {formatThaiDateTime(it.publishAt, timezoneOffset) || "—"}
      </td>
      <td className="ap-col-actions">
        <div className="ap-row-actions">
          {it.status === "failed" && (
            <button
              type="button"
              className="ap-ghost-icon-btn ap-ghost-retry-btn"
              disabled={disabled}
              onClick={() => onRetryOne(it.relPath)}
              title={t("autopilot.retryOne")}
              aria-label={t("autopilot.retryOne")}
            >
              <RotateCcw size={15} />
            </button>
          )}
          {it.youtubeUrl && (
            <button
              type="button"
              className="ap-ghost-icon-btn ap-ghost-yt-btn"
              onClick={() => void openUrl(it.youtubeUrl!)}
              title={`${t("autopilot.openYoutubeHint")} — ${it.youtubeUrl}`}
              aria-label={t("autopilot.openYoutubeHint")}
            >
              <svg
                width={16}
                height={16}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2.5" y="5" width="19" height="14" rx="4" />
                <polygon points="10,9.5 15.5,12 10,14.5" />
              </svg>
            </button>
          )}
          <div
            className="ap-reupload-wrap"
            ref={isMenuOpen ? menuWrapRef : undefined}
          >
            <button
              type="button"
              className="ap-ghost-icon-btn"
              disabled={disabled}
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              onClick={() => onToggleMenu(it.relPath)}
              title={t("autopilot.moreActionsHint")}
              aria-label={t("autopilot.moreActionsHint")}
            >
              <MoreVertical size={16} />
            </button>
            {isMenuOpen && (
              <div className="ap-reupload-menu" role="menu">
                {it.status === "done" ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCloseMenu();
                        onReuploadItem(it.relPath, "upload-only");
                      }}
                    >
                      {t("autopilot.reuploadUploadOnly")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCloseMenu();
                        onReuploadItem(it.relPath, "rerender-and-upload");
                      }}
                    >
                      {t("autopilot.reuploadRerender")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onCloseMenu();
                      onMarkUpToHere(it.relPath);
                    }}
                  >
                    <CheckCheck size={14} /> {t("autopilot.markUpToHereFull")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}
