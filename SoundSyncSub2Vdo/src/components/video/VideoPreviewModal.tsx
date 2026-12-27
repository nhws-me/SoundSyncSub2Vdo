import { Eye, ImageDown, Loader2 } from "lucide-react";
import { useT } from "../../state/useT";
import type { AspectRatioKey } from "../../lib/ambient/layouts";

type VideoPreviewModalProps = {
  previewRatio: AspectRatioKey;
  previewLoading: boolean;
  previewError: string | null;
  previewDataUrl: string | null;
  introCard: boolean;
  exportingCover: boolean;
  hasOutDir: boolean;
  onSelectRatio: (ratio: AspectRatioKey) => void;
  onExportCurrentCover: (ratio: AspectRatioKey) => void;
  onClose: () => void;
};

export function VideoPreviewModal({
  previewRatio,
  previewLoading,
  previewError,
  previewDataUrl,
  introCard,
  exportingCover,
  hasOutDir,
  onSelectRatio,
  onExportCurrentCover,
  onClose,
}: VideoPreviewModalProps) {
  const t = useT();

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 1250 }}
      onClick={onClose}
    >
      <div
        className="modal"
        style={{ maxWidth: 760, width: "92vw" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Eye size={16} /> {t("video.previewModalTitle", { ratio: previewRatio })}
          </span>
          <span style={{ display: "inline-flex", gap: 4 }}>
            {(["16:9", "1:1", "9:16"] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`video-btn-compact ${previewRatio === r ? "primary" : ""}`}
                disabled={previewLoading}
                onClick={() => onSelectRatio(r)}
              >
                {r}
              </button>
            ))}
          </span>
        </h2>
        <div
          style={{
            marginTop: 10,
            minHeight: 280,
            maxHeight: "68vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "var(--bg-sunken, #111)",
            borderRadius: 8,
            overflow: "hidden",
            padding: 8,
          }}
        >
          {previewLoading ? (
            <div className="muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={18} className="spin" /> {t("video.previewGenerating")}
            </div>
          ) : previewError ? (
            <div className="form-error" style={{ padding: 12 }}>
              {previewError}
            </div>
          ) : previewDataUrl ? (
            <img
              src={previewDataUrl}
              alt="Preview First Frame"
              style={{
                maxWidth: "100%",
                maxHeight: "64vh",
                objectFit: "contain",
                borderRadius: 6,
              }}
            />
          ) : null}
        </div>
        <div className="modal-actions" style={{ marginTop: 12 }}>
          <span className="muted video-hint-sm">
            {introCard ? t("video.previewModeIntro") : t("video.previewModeContent")}
          </span>
          <span className="spacer" />
          <button
            type="button"
            className="primary"
            disabled={!hasOutDir || previewLoading || exportingCover}
            title={
              hasOutDir
                ? t("video.exportCoverCurrentHint", { ratio: previewRatio })
                : t("video.needOutDirForCover")
            }
            onClick={() => onExportCurrentCover(previewRatio)}
          >
            {exportingCover ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <ImageDown size={14} />
            )}{" "}
            {exportingCover
              ? t("video.exportCoverRunning")
              : t("video.exportCoverCurrentBtn", { ratio: previewRatio })}
          </button>
          <button type="button" onClick={onClose}>
            {t("video.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
