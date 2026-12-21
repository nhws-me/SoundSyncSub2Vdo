import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Link2,
  X,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { toast } from "../state/toasts";
import {
  buildBatchAlignItems,
  linkTxtToItem,
  scanAlignFolder,
  summarizeBatchAlign,
  type BatchAlignItem,
  type UnmatchedTxt,
} from "../lib/align/batch";

export function BatchAlignDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();

  const storedMode = useAppStore((s) => s.batchAlignMode);
  const storedDelay = useAppStore((s) => s.batchAlignDelaySec);
  const [folder, setFolder] = useState("");
  const [mode, setMode] = useState<"txt2srt" | "mediaApi">(storedMode);
  const [delaySec, setDelaySec] = useState<number>(storedDelay);
  const [recursive, setRecursive] = useState(false);
  const [skipExistingSrt, setSkipExistingSrt] = useState(true);
  const [items, setItems] = useState<BatchAlignItem[]>([]);
  const [unmatchedTxts, setUnmatchedTxts] = useState<UnmatchedTxt[]>([]);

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
    const picked = folder
      ? await openDialog({ directory: true, multiple: false, defaultPath: folder })
      : await openDialog({ directory: true, multiple: false });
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
      batchAlignDelaySec: Math.max(0, Math.min(300, Number(delaySec) || 0)),
      batchAlignRunning: false,
      batchAlignStopping: false,
    });
    onClose();
  };

  const summary = summarizeBatchAlign(items, mode);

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

        <div className="ui-card" style={{ marginBottom: "var(--space-3)", padding: "var(--space-3) var(--space-4)" }}>
          <div className="ui-card-group">
            <strong style={{ fontSize: "var(--fs-sm)" }}>{t("batchAlign.workMode")}</strong>
            <button
              type="button"
              className={mode === "txt2srt" ? "primary" : ""}
              onClick={() => {
                setMode("txt2srt");
                setItems((prev) => applySelectionForMode(prev, "txt2srt", skipExistingSrt));
              }}
            >
              {t("batchAlign.modeTxt")}
            </button>
            <button
              type="button"
              className={mode === "mediaApi" ? "primary" : ""}
              onClick={() => {
                setMode("mediaApi");
                setItems((prev) => applySelectionForMode(prev, "mediaApi", skipExistingSrt));
              }}
            >
              {t("batchAlign.modeApi")}
            </button>
          </div>
          {mode === "mediaApi" && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--fs-sm)" }}>
              <span>{t("batchAlign.delaySec")}</span>
              <input
                type="number"
                min={0}
                max={300}
                value={delaySec}
                onChange={(e) => setDelaySec(Math.max(0, Number(e.target.value) || 0))}
                style={{ width: 72 }}
              />
            </label>
          )}
        </div>

        <div className="align-top-row">
          <button onClick={() => pickFolder()}>
            <FolderOpen size={14} /> {t("batchAlign.pickFolder")}
          </button>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--fs-sm)" }}>
            <input
              type="checkbox"
              checked={recursive}
              onChange={(e) => {
                const next = e.target.checked;
                setRecursive(next);
                if (folder) void doScan(folder, next);
              }}
            />
            {t("batch.recursive")}
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--fs-sm)" }}>
            <input
              type="checkbox"
              checked={skipExistingSrt}
              onChange={(e) => {
                const next = e.target.checked;
                setSkipExistingSrt(next);
                setItems((prev) => applySelectionForMode(prev, mode, next));
              }}
            />
            {t("batch.skipExisting")}
          </label>
          <span className="spacer" />
          {folder && (
            <span className="muted" style={{ fontSize: "var(--fs-xs)" }}>
              {folder}
            </span>
          )}
        </div>

        {items.length > 0 && (
          <div className="batch-align-summary">
            <span>
              {t("batchAlign.summary", {
                total: summary.total,
                matched: summary.matched,
                missing: summary.missingTxt,
                selected: summary.selected,
              })}
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={selectAllMatched}>
                {t("clips.selectAll")}
              </button>
              <button onClick={clearAll}>
                {t("clips.clearSelection")}
              </button>
            </div>
          </div>
        )}

        {unmatchedTxts.length > 0 && (
          <div className="batch-align-unmatched">
            <AlertTriangle size={14} />
            <div>
              <strong>
                {t("batchAlign.unmatchedTxts", { count: unmatchedTxts.length })}
              </strong>
              <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                {unmatchedTxts.map((u) => u.name).join(" · ")}
              </div>
            </div>
          </div>
        )}

        <div className="batch-align-list">
          {items.length === 0 ? (
            <p className="muted" style={{ textAlign: "center", padding: 24 }}>
              {t("batchAlign.empty")}
            </p>
          ) : (
            items.map((it) => (
              <div
                key={it.path}
                className={`batch-align-row${it.selected ? " selected" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={it.selected}
                  disabled={mode === "txt2srt" && !it.hasTxt}
                  onChange={() => toggleItem(it.path)}
                />
                <div className="batch-align-info">
                  <div className="batch-align-name">
                    <strong>{it.name}</strong>
                    {it.hasSrt && (
                      <span className="batch-tag ok">{t("batchAlign.hasSrt")}</span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                    {it.hasTxt
                      ? `txt: ${it.txtPath.split(/[\\/]/).pop()}`
                      : mode === "mediaApi"
                        ? t("batchAlign.readyApi")
                        : t("batchAlign.missingTxt")}
                  </div>
                  {it.error && (
                    <div className="form-error" style={{ fontSize: "var(--fs-xs)" }}>
                      {it.error}
                    </div>
                  )}
                </div>

                {mode === "txt2srt" && !it.hasTxt && (
                  <button
                    type="button"
                    onClick={() => pickTxtForItem(it.path)}
                    title={t("batchAlign.linkTxtHint")}
                  >
                    <Link2 size={13} /> {t("batchAlign.linkTxt")}
                  </button>
                )}

                <span className="batch-align-status">
                  {it.status === "done" && (
                    <span className="form-ok">
                      <CheckCircle2 size={13} /> {it.blocksCount} blocks
                    </span>
                  )}
                  {it.status === "error" && (
                    <span className="form-error">
                      <XCircle size={13} /> {t("batch.status.error")}
                    </span>
                  )}
                </span>
              </div>
            ))
          )}
        </div>

        <footer className="modal-actions">
          <button onClick={onClose}>{t("align.close")}</button>
          <button
            className="primary"
            onClick={confirmSelection}
            disabled={summary.selected === 0}
          >
            <CheckCircle2 size={14} />{" "}
            {t("batchAlign.confirmSelection", { count: summary.selected })}
          </button>
        </footer>
      </div>
    </div>
  );
}
