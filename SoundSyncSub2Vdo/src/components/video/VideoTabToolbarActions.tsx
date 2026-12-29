import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Image as ImageIcon, Loader2, Rocket } from "lucide-react";
import { useAutopilotStore } from "../../state/autopilotStore";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { BatchVideoDialog } from "../BatchVideoDialog";
import { PHOTO_EXT } from "./constants";

export function VideoTabPhotoActions() {
  const paths = useAppStore((s) => s.videoPhotoPaths);
  const singlePath = useAppStore((s) => s.videoPhotoPath);
  const running = useAppStore((s) => s.videoRunning);
  const setVideoField = useAppStore((s) => s.setVideoField);
  const t = useT();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const photos = paths.length > 0 ? paths : singlePath ? [singlePath] : [];

  const setPhotos = (next: string[]) => {
    const clean = Array.from(new Set(next.filter(Boolean)));
    setVideoField({
      videoPhotoPaths: clean,
      videoPhotoPath: clean[0] ?? "",
    });
    if (clean.length === 0) {
      setOpen(false);
      setFilter("");
    }
  };

  const pickPhotos = async () => {
    const picked = await openDialog({
      multiple: true,
      filters: [{ name: "Images", extensions: PHOTO_EXT }],
    });
    const selected = Array.isArray(picked)
      ? picked
      : typeof picked === "string"
        ? [picked]
        : [];
    if (selected.length > 0) {
      setPhotos(selected);
    }
  };

  return (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        className={`video-pick-photo-btn ${photos.length === 0 ? "needs-input" : "primary"}`}
        onClick={() => void pickPhotos()}
        disabled={running}
        title={t("ambient.pickPhoto")}
      >
        <ImageIcon size={14} /> {t("ambient.pickPhoto")}
      </button>
      <span
        className={`ui-file-chip ${photos.length > 0 ? "is-clickable" : ""}`}
        title={photos.length > 0 ? t("video.photoClickHint") : ""}
        onClick={() => {
          if (photos.length > 0) setOpen((v) => !v);
        }}
        style={{ cursor: photos.length > 0 ? "pointer" : "default" }}
      >
        <span className="ui-file-chip-name">
          {photos.length > 1
            ? t("video.photoCount", { count: photos.length, name: photos[0].split(/[\\/]/).pop() ?? "" })
            : photos[0]?.split(/[\\/]/).pop() ?? t("ambient.noPhoto")}
        </span>
        {photos.length > 0 && !running && (
          <button
            type="button"
            className="ui-file-chip-clear"
            title={t("video.clearPhotosHint")}
            onClick={(e) => {
              e.stopPropagation();
              setPhotos([]);
            }}
          >
            ×
          </button>
        )}
      </span>
      {open && photos.length > 0 && (
        <div className="video-photo-popover">
          <div className="video-photo-popover-head">
            <span>{t("video.selectedPhotos", { count: photos.length })}</span>
            <button
              type="button"
              disabled={running}
              onClick={() => setPhotos([])}
            >
              {t("video.clearAll")}
            </button>
          </div>
          {photos.length > 6 && (
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("video.searchPhotoPh")}
              style={{ width: "100%", marginBottom: 6 }}
            />
          )}
          <div className="video-photo-chips">
            {photos
              .filter((p) => {
                const q = filter.trim().toLowerCase();
                return !q || p.toLowerCase().includes(q);
              })
              .map((p) => {
                const idx = photos.indexOf(p);
                return (
                  <span
                    key={p}
                    className={`video-photo-chip ${idx === 0 ? "is-first" : ""}`}
                    title={p}
                  >
                    <span>
                      {idx === 0 ? "📌 " : ""}
                      {p.split(/[\\/]/).pop()}
                    </span>
                    {idx !== 0 && (
                      <button
                        type="button"
                        disabled={running}
                        onClick={() =>
                          setPhotos([p, ...photos.filter((x) => x !== p)])
                        }
                      >
                        {t("video.setCover")}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setPhotos(photos.filter((x) => x !== p))}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

export function VideoTabActions() {
  const running = useAppStore((s) => s.videoRunning);
  const showBatchVideo = useAppStore((s) => s.videoBatchDialogOpen);
  const setVideoField = useAppStore((s) => s.setVideoField);
  const autopilotRunning = useAutopilotStore((s) => s.running);
  const openAutopilotModal = useAutopilotStore((s) => s.openModal);
  const t = useT();

  return (
    <>
      <button
        type="button"
        onClick={() => setVideoField({ videoBatchDialogOpen: true })}
        disabled={running}
      >
        <FolderOpen size={14} /> {t("batchVideo.openBtn")}
      </button>
      <button
        type="button"
        className={autopilotRunning ? "primary" : undefined}
        onClick={() => openAutopilotModal()}
        disabled={running}
        title={t("autopilot.openBtnHint")}
      >
        {autopilotRunning ? (
          <Loader2 size={14} className="spin" />
        ) : (
          <Rocket size={14} />
        )}{" "}
        {t("autopilot.openBtn")}
      </button>
      {showBatchVideo && (
        <BatchVideoDialog
          onClose={() => setVideoField({ videoBatchDialogOpen: false })}
        />
      )}
    </>
  );
}
