import { useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  Cloud,
  CloudUpload,
  ExternalLink,
  Film,
  Loader2,
  RotateCcw,
} from "lucide-react";
import {
  formatThaiDateTime,
  groupSubfolders,
} from "../../lib/autopilot/scan";
import { getSubfolderKey } from "../../lib/autopilot/state";
import type {
  AutopilotItem,
  AutopilotItemStatus,
} from "../../lib/autopilot/types";
import { useT } from "../../state/useT";
import {
  useResizableColumns,
  type ResizableColumnDef,
} from "../useResizableColumns";

const AP_TABLE_COLUMNS: readonly ResizableColumnDef[] = [
  { key: "include", defaultWidth: 44, minWidth: 36, maxWidth: 120 },
  { key: "order", defaultWidth: 92, minWidth: 72, maxWidth: 200 },
  { key: "episode", minWidth: 160, maxWidth: 1200 },
  { key: "status", defaultWidth: 112, minWidth: 80, maxWidth: 260 },
  { key: "schedule", defaultWidth: 142, minWidth: 96, maxWidth: 320 },
  { key: "actions", defaultWidth: 118, minWidth: 84, maxWidth: 320 },
];

const AP_TABLE_STORAGE_KEY = "soundsyncsub2vdo.tableCols.autopilot";

interface AutopilotQueueTableProps {
  items: readonly AutopilotItem[];
  disabled: boolean;
  timezoneOffset?: string;
  renderProgressPct?: number | null;
  uploadProgressPct?: number | null;
  onToggleItem: (relPath: string, included: boolean) => void;
  onChangeTitle: (relPath: string, title: string) => void;
  onMoveItem: (relPath: string, dir: -1 | 1) => void;
  onToggleSubfolder: (subfolderKey: string, included: boolean) => void;
  onMarkUpToHere: (relPath: string) => void;
  onMarkFolderDone: (subfolderKey: string) => void;
  onRetryOne: (relPath: string) => void;
}

const STATUS_BADGE_CLASS: Record<AutopilotItemStatus, string> = {
  pending: "ap-badge",
  rendering: "ap-badge ap-badge-render",
  rendered: "ap-badge ap-badge-warn",
  uploading: "ap-badge ap-badge-upload",
  done: "ap-badge ap-badge-ok",
  failed: "ap-badge ap-badge-err",
  skipped: "ap-badge",
};

export function AutopilotQueueTable({
  items,
  disabled,
  timezoneOffset,
  renderProgressPct = null,
  uploadProgressPct = null,
  onToggleItem,
  onChangeTitle,
  onMoveItem,
  onToggleSubfolder,
  onMarkUpToHere,
  onMarkFolderDone,
  onRetryOne,
}: AutopilotQueueTableProps) {
  const t = useT();
  const [folderFilter, setFolderFilter] = useState<string>("__ALL__");
  const { getColStyle, getResizerProps } = useResizableColumns(
    AP_TABLE_STORAGE_KEY,
    AP_TABLE_COLUMNS,
  );
  const resizeHint = t("table.resizeColHint");

  const groups = useMemo(() => groupSubfolders(items), [items]);
  const visibleItems = useMemo(() => {
    if (folderFilter === "__ALL__") return items;
    return items.filter((it) => getSubfolderKey(it.relPath) === folderFilter);
  }, [folderFilter, items]);

  const statusLabel = (status: AutopilotItemStatus) => {
    switch (status) {
      case "pending":
        return t("autopilot.statusPending");
      case "rendering":
        return renderProgressPct !== null
          ? t("autopilot.statusRenderingPct", {
              pct: Math.max(0, Math.min(100, Math.round(renderProgressPct))),
            })
          : t("autopilot.statusRendering");
      case "rendered":
        return t("autopilot.statusRendered");
      case "uploading":
        return uploadProgressPct !== null
          ? t("autopilot.statusUploadingPct", {
              pct: Math.max(0, Math.min(100, Math.round(uploadProgressPct))),
            })
          : t("autopilot.statusUploading");
      case "done":
        return t("autopilot.statusDone");
      case "failed":
        return t("autopilot.statusFailed");
      case "skipped":
        return t("autopilot.statusSkipped");
    }
  };

  return (
    <>
      {groups.length > 0 && (
        <div className="ap-subfolders">
          <div className="ap-hint">{t("autopilot.subfoldersLabel")}</div>
          <div className="ap-subfolder-chips">
            <button
              type="button"
              className={`ap-subfolder-chip${folderFilter === "__ALL__" ? " is-active" : ""}`}
              onClick={() => setFolderFilter("__ALL__")}
            >
              {t("autopilot.allSubfolders")} ({items.length})
            </button>
            {groups.map((g) => {
              const allIncluded = g.included === g.total;
              const label = g.key || t("autopilot.rootFolder");
              return (
                <span
                  key={g.key || "__ROOT__"}
                  className={`ap-subfolder-chip${folderFilter === g.key ? " is-active" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={allIncluded}
                    disabled={disabled}
                    aria-label={label}
                    onChange={(e) => onToggleSubfolder(g.key, e.target.checked)}
                  />
                  <button
                    type="button"
                    style={{ border: "none", background: "transparent", padding: 0 }}
                    onClick={() => setFolderFilter(g.key)}
                  >
                    {label} ({g.done}/{g.total})
                  </button>
                  {g.key && g.done < g.total && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onMarkFolderDone(g.key)}
                      title={t("autopilot.markFolderDone")}
                    >
                      <CheckCheck size={12} /> {t("autopilot.markFolderDone")}
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="ap-table-wrap">
        {items.length === 0 ? (
          <div className="ap-empty">{t("autopilot.empty")}</div>
        ) : visibleItems.length === 0 ? (
          <div className="ap-empty">{t("autopilot.emptyFiltered")}</div>
        ) : (
          <table className="ap-table">
            <thead>
              <tr>
                <th
                  className="ap-col-include col-resizable-th"
                  style={getColStyle("include")}
                >
                  {t("autopilot.colInclude")}
                  <span {...getResizerProps("include", resizeHint)} />
                </th>
                <th
                  className="ap-col-order col-resizable-th"
                  style={getColStyle("order")}
                >
                  {t("autopilot.colOrder")}
                  <span {...getResizerProps("order", resizeHint)} />
                </th>
                <th
                  className="ap-col-episode col-resizable-th"
                  style={getColStyle("episode")}
                >
                  {t("autopilot.colEpisode")}
                  <span {...getResizerProps("episode", resizeHint)} />
                </th>
                <th
                  className="ap-col-status col-resizable-th"
                  style={getColStyle("status")}
                >
                  {t("autopilot.colStatus")}
                  <span {...getResizerProps("status", resizeHint)} />
                </th>
                <th
                  className="ap-col-schedule col-resizable-th"
                  style={getColStyle("schedule")}
                >
                  {t("autopilot.colSchedule")}
                  <span {...getResizerProps("schedule", resizeHint)} />
                </th>
                <th
                  className="ap-col-actions col-resizable-th"
                  style={getColStyle("actions")}
                >
                  {t("autopilot.colActions")}
                  <span {...getResizerProps("actions", resizeHint)} />
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((it) => {
                const realIdx = items.indexOf(it);
                const rowClass = [
                  it.status === "done" ? "is-done" : "",
                  !it.included ? "is-excluded" : "",
                  it.status === "rendering" ? "is-lane-render" : "",
                  it.status === "uploading" ? "is-lane-upload" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <tr key={it.relPath} className={rowClass}>
                    <td className="ap-col-include">
                      <input
                        type="checkbox"
                        checked={it.included}
                        disabled={disabled}
                        onChange={(e) =>
                          onToggleItem(it.relPath, e.target.checked)
                        }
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
                          disabled={disabled || realIdx >= items.length - 1}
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
                        onChange={(e) =>
                          onChangeTitle(it.relPath, e.target.value)
                        }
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
                      {it.error && (
                        <div className="ap-row-error">{it.error}</div>
                      )}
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
                        {statusLabel(it.status)}
                      </span>
                    </td>
                    <td className="ap-col-schedule">
                      {formatThaiDateTime(it.publishAt, timezoneOffset) || "—"}
                    </td>
                    <td className="ap-col-actions">
                      <div className="ap-row-actions">
                        {it.status !== "done" && (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onMarkUpToHere(it.relPath)}
                            title={t("autopilot.markUpToHereHint")}
                          >
                            <CheckCheck size={12} />{" "}
                            {t("autopilot.markUpToHere")}
                          </button>
                        )}
                        {it.status === "failed" && (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onRetryOne(it.relPath)}
                          >
                            <RotateCcw size={12} /> {t("autopilot.retryOne")}
                          </button>
                        )}
                        {it.youtubeUrl && (
                          <button
                            type="button"
                            onClick={() => void openUrl(it.youtubeUrl!)}
                            title={it.youtubeUrl}
                          >
                            <ExternalLink size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
