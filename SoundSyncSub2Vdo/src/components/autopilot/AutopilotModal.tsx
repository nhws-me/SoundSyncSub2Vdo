import { createPortal } from "react-dom";
import { Rocket, X } from "lucide-react";
import type { AutopilotState } from "../../lib/autopilot/types";
import { useT } from "../../state/useT";
import { AutopilotPanel } from "./AutopilotPanel";

export interface AutopilotModalProps {
  initialFolder?: string;
  onStateUpdated?: (folder: string, state: AutopilotState) => void;
  onClose: () => void;
}

export function AutopilotModal({
  initialFolder,
  onStateUpdated,
  onClose,
}: AutopilotModalProps) {
  const t = useT();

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
          <button
            type="button"
            className="icon-only"
            onClick={onClose}
            aria-label={t("align.close")}
          >
            <X size={14} />
          </button>
        </header>
        <AutopilotPanel
          initialFolder={initialFolder}
          onStateUpdated={onStateUpdated}
        />
      </div>
    </div>,
    document.body,
  );
}
