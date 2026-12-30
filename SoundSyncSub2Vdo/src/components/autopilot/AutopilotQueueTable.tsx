import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck } from "lucide-react";
import type { TitleRuleMode } from "../../lib/ambient/title";
import { groupSubfolders } from "../../lib/autopilot/scan";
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
import { AutopilotQueueRow } from "./AutopilotQueueRow";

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

            <div
              className="ap-font-controls"
              role="group"
              aria-label={t("autopilot.tableFontLabel")}
            >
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
              {visibleItems.map((it) => (
                <AutopilotQueueRow
                  key={it.relPath}
                  item={it}
                  realIdx={items.indexOf(it)}
                  totalCount={items.length}
                  disabled={disabled}
                  timezoneOffset={timezoneOffset}
                  titleMode={titleMode}
                  titleDelimiter={titleDelimiter}
                  statusLabel={statusLabel(it.status)}
                  isMenuOpen={openMenuRel === it.relPath}
                  menuWrapRef={menuWrapRef}
                  onToggleItem={onToggleItem}
                  onChangeTitle={onChangeTitle}
                  onMoveItem={onMoveItem}
                  onMarkUpToHere={onMarkUpToHere}
                  onRetryOne={onRetryOne}
                  onReuploadItem={onReuploadItem}
                  onToggleMenu={(rel) =>
                    setOpenMenuRel((cur) => (cur === rel ? null : rel))
                  }
                  onCloseMenu={() => setOpenMenuRel(null)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
