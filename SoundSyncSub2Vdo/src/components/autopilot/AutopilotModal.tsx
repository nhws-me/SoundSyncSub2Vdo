import { createPortal } from "react-dom";
import { Minimize2, Rocket, X } from "lucide-react";
import type { AutopilotState } from "../../lib/autopilot/types";
import { useAutopilotStore } from "../../state/autopilotStore";
import { useT } from "../../state/useT";
import { AutopilotPanel } from "./AutopilotPanel";

export interface AutopilotModalProps {
  initialFolder?: string;
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
  onClose?: () => void;
}

export function AutopilotModal({
  initialFolder,
  onStateUpdated,
  onClose,
}: AutopilotModalProps) {
  const t = useT();
  const running = useAutopilotStore((s) => s.running);
  const closeModal = useAutopilotStore((s) => s.closeModal);
  const handleClose = onClose ?? closeModal;

  return createPortal(
    <div className="modal-backdrop">
      <div
        className="modal ap-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="autopilot-modal-title"
      >
        <header className="ap-modal-header">
          <h2>
            <Rocket size={16} />{" "}
            <span id="autopilot-modal-title">{t("autopilot.title")}</span>
          </h2>
          <div className="ap-modal-header-actions">
            {running && (
              <button
                type="button"
                onClick={handleClose}
                title={t("autopilot.minimizeBgHint")}
              >
                <Minimize2 size={13} /> {t("autopilot.minimizeBgBtn")}
              </button>
            )}
            <button
              type="button"
              className="icon-only"
              onClick={handleClose}
              aria-label={t("align.close")}
              title={
                running ? t("autopilot.minimizeBgHint") : t("align.close")
              }
            >
              <X size={14} />
            </button>
          </div>
        </header>
        <AutopilotPanel
          initialFolder={initialFolder}
          onStateUpdated={onStateUpdated}
          onBackToVideoTab={handleClose}
        />
      </div>
    </div>,
    document.body,
  );
}
