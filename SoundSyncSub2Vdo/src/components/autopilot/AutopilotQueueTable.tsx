import { useEffect, useMemo, useRef, useState } from "react";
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
import {
  formatThaiDateTime,
  groupSubfolders,
} from "../../lib/autopilot/scan";
import {
  getSubfolderKey,
  type AutopilotReuploadMode,
} from "../../lib/autopilot/state";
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
  { key: "transformedTitle", defaultWidth: 210, minWidth: 120, maxWidth: 1200 },
  { key: "status", defaultWidth: 112, minWidth: 80, maxWidth: 260 },
  { key: "schedule", defaultWidth: 142, minWidth: 96, maxWidth: 320 },
  { key: "actions", defaultWidth: 96, minWidth: 72, maxWidth: 260 },
];

const AP_TABLE_STORAGE_KEY = "soundsyncsub2vdo.tableCols.autopilot";
const AP_FONT_STORAGE_KEY = "soundsyncsub2vdo.tableFont.autopilot";
const AP_FONT_DEFAULT_PX = 12;
const AP_FONT_MIN_PX = 10;
const AP_FONT_MAX_PX = 20;
const AP_FONT_STEP_PX = 1;

function loadAutopilotTableFontPx(): number {
  try {
    const raw = window.localStorage.getItem(AP_FONT_STORAGE_KEY);
    if (!raw) return AP_FONT_DEFAULT_PX;
    const num = Number(raw);
    if (!Number.isFinite(num)) return AP_FONT_DEFAULT_PX;
    return Math.min(AP_FONT_MAX_PX, Math.max(AP_FONT_MIN_PX, Math.round(num)));
  } catch {
    return AP_FONT_DEFAULT_PX;
  }
}

interface AutopilotQueueTableProps {
  items: readonly AutopilotItem[];
  disabled: boolean;
  timezoneOffset?: string;
  titleMode: TitleRuleMode;
  titleDelimiter: string;
  renderProgressPct?: number | null;
  uploadProgressPct?: number | null;
  onToggleItem: (relPath: string, included: boolean) => void;
  onChangeTitle: (relPath: string, title: string) => void;
  onMoveItem: (relPath: string, dir: -1 | 1) => void;
  onToggleSubfolder: (subfolderKey: string, included: boolean) => void;
  onMarkUpToHere: (relPath: string) => void;
  onMarkFolderDone: (subfolderKey: string) => void;
  onRetryOne: (relPath: string) => void;
  onReuploadItem: (relPath: string, mode: AutopilotReuploadMode) => void;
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
  titleMode,
  titleDelimiter,
  renderProgressPct = null,
  uploadProgressPct = null,
  onToggleItem,
  onChangeTitle,
  onMoveItem,
  onToggleSubfolder,
  onMarkUpToHere,
  onMarkFolderDone,
  onRetryOne,
  onReuploadItem,
}: AutopilotQueueTableProps) {
  const t = useT();
  const [folderFilter, setFolderFilter] = useState<string>("__ALL__");
  const [tableFontPx, setTableFontPx] = useState<number>(
    loadAutopilotTableFontPx,
  );
  const [openMenuRel, setOpenMenuRel] = useState<string | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const { getColStyle, getResizerProps } = useResizableColumns(
    AP_TABLE_STORAGE_KEY,
    AP_TABLE_COLUMNS,
  );
  const resizeHint = t("table.resizeColHint");

  useEffect(() => {
    try {
      window.localStorage.setItem(AP_FONT_STORAGE_KEY, String(tableFontPx));
    } catch {
      // ignore storage errors
    }
  }, [tableFontPx]);

  useEffect(() => {
    if (!openMenuRel) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        menuWrapRef.current &&
        !menuWrapRef.current.contains(e.target as Node)
      ) {
        setOpenMenuRel(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuRel(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuRel]);

  const fontPct = Math.round((tableFontPx / AP_FONT_DEFAULT_PX) * 100);
  const handleFontDec = () =>
    setTableFontPx((px) => Math.max(AP_FONT_MIN_PX, px - AP_FONT_STEP_PX));
  const handleFontInc = () =>
    setTableFontPx((px) => Math.min(AP_FONT_MAX_PX, px + AP_FONT_STEP_PX));
  const handleFontReset = () => setTableFontPx(AP_FONT_DEFAULT_PX);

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
      {(groups.length > 0 || items.length > 0) && (
        <div className="ap-subfolders">
          {groups.length > 0 && (
            <div className="ap-hint">{t("autopilot.subfoldersLabel")}</div>
          )}
          <div className="ap-table-toolbar">
            <div className="ap-subfolder-chips">
              {groups.length > 0 && (
                <>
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
                          onChange={(e) =>
                            onToggleSubfolder(g.key, e.target.checked)
                          }
                        />
                        <button
                          type="button"
                          style={{
                            border: "none",
                            background: "transparent",
                            padding: 0,
                          }}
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
                            <CheckCheck size={12} />{" "}
                            {t("autopilot.markFolderDone")}
                          </button>
                        )}
                      </span>
                    );
                  })}
                </>
              )}
            </div>

            <div className="ap-font-controls" role="group" aria-label={t("autopilot.tableFontLabel")}>
              <button
                type="button"
                className="ap-font-btn"
                disabled={tableFontPx <= AP_FONT_MIN_PX}
                onClick={handleFontDec}
                title={t("soundSub.fontDec")}
              >
                {t("soundSub.fontDecLabel")}
              </button>
              <button
                type="button"
                className="ap-font-pct"
                onClick={handleFontReset}
                title={t("autopilot.tableFontResetHint")}
              >
                {fontPct}%
              </button>
              <button
                type="button"
                className="ap-font-btn"
                disabled={tableFontPx >= AP_FONT_MAX_PX}
                onClick={handleFontInc}
                title={t("soundSub.fontInc")}
              >
                {t("soundSub.fontIncLabel")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ap-table-wrap" style={{ fontSize: tableFontPx }}>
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
                  className="ap-col-transformed col-resizable-th"
                  style={getColStyle("transformedTitle")}
                >
                  {t("autopilot.colTransformedTitle")}
                  <span {...getResizerProps("transformedTitle", resizeHint)} />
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
                const transformedTitle = resolveAutopilotInVideoTitle(
                  it.title,
                  it.relPath,
                  titleMode,
                  titleDelimiter,
                );
                const isMenuOpen = openMenuRel === it.relPath;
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
                    <td className="ap-col-transformed">
                      <div
                        className="ap-transformed-title"
                        title={transformedTitle}
                      >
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
                        {statusLabel(it.status)}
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
                            onClick={() =>
                              setOpenMenuRel((cur) =>
                                cur === it.relPath ? null : it.relPath,
                              )
                            }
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
                                      setOpenMenuRel(null);
                                      onReuploadItem(it.relPath, "upload-only");
                                    }}
                                  >
                                    {t("autopilot.reuploadUploadOnly")}
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuRel(null);
                                      onReuploadItem(
                                        it.relPath,
                                        "rerender-and-upload",
                                      );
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
                                    setOpenMenuRel(null);
                                    onMarkUpToHere(it.relPath);
                                  }}
                                >
                                  <CheckCheck size={14} />{" "}
                                  {t("autopilot.markUpToHereFull")}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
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
