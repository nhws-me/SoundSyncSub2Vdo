import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Link2,
  Loader2,
  Square,
  X,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import { cancelAlignment } from "../lib/align/client";
import {
  buildBatchAlignItems,
  linkTxtToItem,
  scanAlignFolder,
  summarizeBatchAlign,
  type BatchAlignItem,
  type UnmatchedTxt,
} from "../lib/align/batch";

function getLeafFolderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || path;
}

export function BatchAlignDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();

  const storedMode = useAppStore((s) => s.batchAlignMode);
  const storedItems = useAppStore((s) => s.batchAlignItems);
  const batchAlignRunning = useAppStore((s) => s.batchAlignRunning);

  const [folder, setFolder] = useState("");
  const [mode, setMode] = useState<"txt2srt" | "mediaApi">(storedMode);
  const [recursive, setRecursive] = useState(false);
  const [skipExistingSrt, setSkipExistingSrt] = useState(true);
  const [items, setItems] = useState<BatchAlignItem[]>([]);
  const [unmatchedTxts, setUnmatchedTxts] = useState<UnmatchedTxt[]>([]);

  useEffect(() => {
    if (!open) return;
    setMode(useAppStore.getState().batchAlignMode);
    if (!useAppStore.getState().batchAlignRunning) {
      setFolder("");
      setItems([]);
      setUnmatchedTxts([]);
      setRecursive(false);
      setSkipExistingSrt(true);
    }
  }, [open]);

  const applySelectionForMode = (
    list: BatchAlignItem[],
    targetMode: "txt2srt" | "mediaApi",
    skipSrt: boolean,
  ) =>
    list.map((it) => {
      const eligible = targetMode === "mediaApi" || it.hasTxt;
      return eligible
        ? { ...it, selected: skipSrt ? !it.hasSrt : true }
        : { ...it, selected: false };
    });

  const pickFolder = async (overrideRecursive?: boolean) => {
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked !== "string") return;
    await doScan(picked, overrideRecursive ?? recursive);
  };

  const doScan = async (dir: string, rec: boolean) => {
    try {
      const scan = await scanAlignFolder(dir, rec);
      setFolder(dir);
      const base = buildBatchAlignItems(scan.media, skipExistingSrt);
      setItems(applySelectionForMode(base, mode, skipExistingSrt));
      setUnmatchedTxts(scan.unmatchedTxts);
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  const toggleItem = (path: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.path === path && (mode === "mediaApi" || it.hasTxt)
          ? { ...it, selected: !it.selected }
          : it,
      ),
    );
  };

  const selectAllMatched = () => {
    setItems((prev) =>
      prev.map((it) =>
        mode === "mediaApi" || it.hasTxt ? { ...it, selected: true } : it,
      ),
    );
  };

  const clearAll = () => {
    setItems((prev) => prev.map((it) => ({ ...it, selected: false })));
  };

  const pickTxtForItem = async (mediaPath: string) => {
    const picked = await openDialog({
      multiple: false,
      defaultPath: folder || undefined,
      filters: [{ name: "Text transcript", extensions: ["txt"] }],
    });
    if (typeof picked !== "string") return;
    setItems((prev) => linkTxtToItem(prev, mediaPath, picked));
    setUnmatchedTxts((prev) => prev.filter((u) => u.path !== picked));
  };

  const confirmSelection = () => {
    useAppStore.getState().setBatchField({
      batchAlignItems: items,
      batchAlignMode: mode,
      batchAlignRunning: false,
      batchAlignStopping: false,
    });
    onClose();
  };

  const displayItems = batchAlignRunning ? storedItems : items;
  const summary = summarizeBatchAlign(displayItems, mode);

  if (!open) return null;

  return (
    <div className="modal-backdrop">
      <div
        className="modal modal-wide align-modal batch-align-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>
            <FolderOpen size={16} /> {t("batchAlign.title")}
          </h2>
          <button
            className="icon-only"
            onClick={onClose}
            aria-label={t("align.close")}
          >
            <X size={14} />
          </button>
        </header>

        {/* Band 1: Segmented mode toggle + folder picker */}
        <div className="batch-align-bar-top">
          <div
            className="batch-align-seg"
            role="group"
            aria-label={t("batchAlign.workMode")}
          >
            <button
              type="button"
              disabled={batchAlignRunning}
              className={`batch-align-seg-btn${mode === "txt2srt" ? " active" : ""}`}
              onClick={() => {
                setMode("txt2srt");
                setItems((prev) =>
                  applySelectionForMode(prev, "txt2srt", skipExistingSrt),
                );
              }}
            >
              {t("batchAlign.modeTxt")}
            </button>
            <button
              type="button"
              disabled={batchAlignRunning}
              className={`batch-align-seg-btn${mode === "mediaApi" ? " active" : ""}`}
              onClick={() => {
                setMode("mediaApi");
                setItems((prev) =>
                  applySelectionForMode(prev, "mediaApi", skipExistingSrt),
                );
              }}
            >
              {t("batchAlign.modeApi")}
            </button>
          </div>

          <span className="spacer" />

          <div className="batch-align-folder-group">
            <button
              type="button"
              className="batch-align-folder-btn"
              disabled={batchAlignRunning}
              onClick={() => void pickFolder()}
            >
              <FolderOpen size={14} /> {t("batchAlign.pickFolder")}
            </button>
            <span
              className={`batch-align-folder-badge${folder ? "" : " is-empty"}`}
              title={folder || t("batchAlign.noFolder")}
            >
              {folder ? getLeafFolderName(folder) : t("batchAlign.noFolder")}
            </span>
          </div>
        </div>

        {/* Band 2: Single-line filter + summary + select all/clear */}
        <div className="batch-align-bar-filter">
          <label className="batch-align-check">
            <input
              type="checkbox"
              checked={recursive}
              disabled={batchAlignRunning}
              onChange={(e) => {
                const next = e.target.checked;
                setRecursive(next);
                if (folder) void doScan(folder, next);
              }}
            />
            <span>{t("batch.recursive")}</span>
          </label>

          <label className="batch-align-check">
            <input
              type="checkbox"
              checked={skipExistingSrt}
              disabled={batchAlignRunning}
              onChange={(e) => {
                const next = e.target.checked;
                setSkipExistingSrt(next);
                setItems((prev) => applySelectionForMode(prev, mode, next));
              }}
            />
            <span>{t("batch.skipExisting")}</span>
          </label>

          <span className="spacer" />

          <span className="batch-align-summary-text">
            {t("batchAlign.summary", {
              total: summary.total,
              matched: summary.matched,
              missing: summary.missingTxt,
              selected: summary.selected,
            })}
          </span>

          <div className="batch-align-filter-actions">
            <button
              type="button"
              disabled={batchAlignRunning || displayItems.length === 0}
              onClick={selectAllMatched}
            >
              {t("clips.selectAll")}
            </button>
            <button
              type="button"
              disabled={batchAlignRunning || displayItems.length === 0}
              onClick={clearAll}
            >
              {t("clips.clearSelection")}
            </button>
          </div>
        </div>

        {unmatchedTxts.length > 0 && (
          <div
            className="batch-align-unmatched"
            title={unmatchedTxts.map((u) => u.name).join("\n")}
          >
            <AlertTriangle size={13} />
            <strong>
              {t("batchAlign.unmatchedTxts", { count: unmatchedTxts.length })}
            </strong>
            <span className="batch-align-unmatched-names">
              {unmatchedTxts.map((u) => u.name).join(" · ")}
            </span>
          </div>
        )}

        {/* Band 3: Bordered scrollable file table */}
        <div className="batch-align-table-wrap">
          {displayItems.length === 0 ? (
            <p className="batch-align-empty">{t("batchAlign.empty")}</p>
          ) : (
            <table className="batch-align-table">
              <thead>
                <tr>
                  <th className="batch-align-col-check" />
                  <th>{t("batchAlign.colName")}</th>
                  <th className="batch-align-col-tags">
                    {t("batchAlign.colTags")}
                  </th>
                  <th className="batch-align-col-status">
                    {t("batchAlign.colStatus")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayItems.map((it) => {
                  const rowCls =
                    it.status === "running"
                      ? "is-running"
                      : it.selected
                        ? "is-selected"
                        : "";
                  return (
                    <tr key={it.path} className={rowCls}>
                      <td className="batch-align-col-check">
                        <input
                          type="checkbox"
                          checked={it.selected}
                          disabled={
                            batchAlignRunning ||
                            (mode === "txt2srt" && !it.hasTxt)
                          }
                          onChange={() => toggleItem(it.path)}
                        />
                      </td>
                      <td>
                        <div className="batch-align-file-name" title={it.path}>
                          {it.name}
                        </div>
                        {it.error && (
                          <div className="batch-align-file-error">
                            {it.error}
                          </div>
                        )}
                      </td>
                      <td className="batch-align-col-tags">
                        <div className="batch-align-badges">
                          {it.hasTxt ? (
                            <span
                              className="batch-align-badge is-txt"
                              title={it.txtPath}
                            >
                              {t("batchAlign.hasTxt")}
                            </span>
                          ) : mode === "txt2srt" && !batchAlignRunning ? (
                            <button
                              type="button"
                              className="batch-align-link-btn"
                              onClick={() => void pickTxtForItem(it.path)}
                              title={t("batchAlign.linkTxtHint")}
                            >
                              <Link2 size={12} /> {t("batchAlign.linkTxt")}
                            </button>
                          ) : (
                            <span className="batch-align-badge is-missing">
                              {t("batchAlign.missingTxt")}
                            </span>
                          )}
                          {it.hasSrt && (
                            <span className="batch-align-badge is-srt">
                              {t("batchAlign.hasSrt")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="batch-align-col-status">
                        {it.status === "running" && (
                          <div
                            className="batch-align-status-running"
                            title={it.statusText || ""}
                          >
                            <span className="batch-align-status-row">
                              <Loader2 size={12} className="spin" />{" "}
                              {Math.round(it.pct)}%
                            </span>
                            <div className="batch-align-mini-bar">
                              <div
                                className="batch-align-mini-fill"
                                style={{
                                  width: `${Math.max(4, Math.min(100, Math.round(it.pct)))}%`,
                                }}
                              />
                            </div>
                            {it.statusText && (
                              <span className="batch-align-status-text">
                                {it.statusText}
                              </span>
                            )}
                          </div>
                        )}
                        {it.status === "done" && (
                          <span className="batch-align-status-done">
                            <CheckCircle2 size={13} /> {it.blocksCount ?? 0}
                          </span>
                        )}
                        {it.status === "error" && (
                          <span
                            className="batch-align-status-error"
                            title={it.error || ""}
                          >
                            <XCircle size={13} /> {t("batch.status.error")}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="modal-actions">
          <button onClick={onClose}>{t("align.close")}</button>
          {batchAlignRunning ? (
            <button
              type="button"
              className="danger"
              onClick={() => {
                useAppStore
                  .getState()
                  .setBatchField({ batchAlignStopping: true });
                void cancelAlignment().catch(() => {});
              }}
            >
              <Square size={13} /> {t("toolbar.stop")}
            </button>
          ) : (
            <button
              className="primary"
              onClick={confirmSelection}
              disabled={summary.selected === 0}
            >
              <CheckCircle2 size={14} />{" "}
              {t("batchAlign.confirmSelection", { count: summary.selected })}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
