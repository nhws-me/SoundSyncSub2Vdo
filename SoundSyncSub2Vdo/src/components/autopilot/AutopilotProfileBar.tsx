import { useState } from "react";
import {
  Briefcase,
  Check,
  Lock,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  findAutopilotProfile,
  suggestProfileName,
  type AutopilotJobProfile,
} from "../../lib/autopilot/profiles";
import { useT } from "../../state/useT";

export interface AutopilotProfileBarProps {
  profiles: readonly AutopilotJobProfile[];
  activeProfileId: string | null;
  folder: string;
  running: boolean;
  scanning: boolean;
  onCreateProfile: (name: string) => void;
  onSwitchProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
}

type BarMode = "idle" | "creating" | "renaming" | "confirm-delete";

/**
 * Top profile bar for 1-click switching between saved Autopilot jobs (T-170).
 * Bundles project folder, local output dir, and full VideoTab visual snapshot.
 */
export function AutopilotProfileBar({
  profiles,
  activeProfileId,
  folder,
  running,
  scanning,
  onCreateProfile,
  onSwitchProfile,
  onRenameProfile,
  onDeleteProfile,
}: AutopilotProfileBarProps) {
  const t = useT();
  const [mode, setMode] = useState<BarMode>("idle");
  const [draftName, setDraftName] = useState("");

  const activeProfile = findAutopilotProfile(profiles, activeProfileId);
  const locked = running || scanning;

  const beginCreate = () => {
    if (locked) return;
    const suggested = suggestProfileName(
      folder,
      profiles.map((p) => p.name),
      t("autopilot.profileDefaultPrefix"),
    );
    setDraftName(suggested);
    setMode("creating");
  };

  const beginRename = () => {
    if (locked || !activeProfile) return;
    setDraftName(activeProfile.name);
    setMode("renaming");
  };

  const cancelMode = () => {
    setMode("idle");
    setDraftName("");
  };

  const submitName = () => {
    const clean = draftName.trim();
    if (!clean) return;
    if (mode === "creating") {
      onCreateProfile(clean);
    } else if (mode === "renaming" && activeProfile) {
      onRenameProfile(activeProfile.id, clean);
    }
    cancelMode();
  };

  const confirmDelete = () => {
    if (locked || !activeProfile) return;
    onDeleteProfile(activeProfile.id);
    cancelMode();
  };

  return (
    <div
      className="ap-profile-bar"
      role="region"
      aria-label={t("autopilot.profileBarLabel")}
    >
      <div className="ap-profile-select-row">
        <span
          className="ap-profile-bar-title"
          title={t("autopilot.profileBarLabel")}
        >
          <Briefcase size={15} />
        </span>

        <select
          className="ap-profile-select"
          aria-label={t("autopilot.profileBarLabel")}
          value={activeProfileId ?? ""}
          disabled={locked || profiles.length === 0}
          title={
            running
              ? t("autopilot.profileLockedHint")
              : activeProfile?.folderPath || t("autopilot.profileBarLabel")
          }
          onChange={(e) => {
            const id = e.target.value;
            if (!id) return;
            cancelMode();
            onSwitchProfile(id);
          }}
        >
          {profiles.length === 0 ? (
            <option value="">{t("autopilot.profileSelectPlaceholder")}</option>
          ) : (
            profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))
          )}
        </select>

        <div className="ap-profile-bar-actions">
          <button
            type="button"
            className="ap-profile-icon-btn"
            disabled={locked}
            title={t("autopilot.profileNewHint")}
            aria-label={t("autopilot.profileNewBtn")}
            onClick={beginCreate}
          >
            <Plus size={14} />
          </button>
          {activeProfile && (
            <>
              <button
                type="button"
                className="ap-profile-icon-btn"
                disabled={locked}
                title={t("autopilot.profileRenameBtn")}
                aria-label={t("autopilot.profileRenameBtn")}
                onClick={beginRename}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className="ap-profile-icon-btn ap-profile-del-btn"
                disabled={locked}
                title={t("autopilot.profileDeleteBtn")}
                aria-label={t("autopilot.profileDeleteBtn")}
                onClick={() => setMode("confirm-delete")}
              >
                <Trash2 size={13} />
              </button>
            </>
          )}
        </div>
      </div>

      {running && (
        <span className="ap-badge ap-badge-warn ap-profile-lock-badge">
          <Lock size={12} /> {t("autopilot.profileLockedBadge")}
        </span>
      )}

      {(mode === "creating" || mode === "renaming") && (
        <div className="ap-profile-inline-form">
          <input
            type="text"
            className="ap-profile-name-input"
            value={draftName}
            placeholder={t("autopilot.profileNamePh")}
            autoFocus
            disabled={locked}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitName();
              if (e.key === "Escape") cancelMode();
            }}
          />
          <button
            type="button"
            className="primary ap-profile-icon-btn"
            disabled={locked || !draftName.trim()}
            title={t("autopilot.profileConfirmBtn")}
            onClick={submitName}
          >
            <Check size={14} />
          </button>
          <button
            type="button"
            className="ap-profile-icon-btn"
            title={t("autopilot.profileCancelBtn")}
            onClick={cancelMode}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {mode === "confirm-delete" && activeProfile && (
        <div className="ap-profile-inline-form">
          <span className="ap-profile-delete-ask">
            {t("autopilot.profileDeleteConfirm", {
              name: activeProfile.name,
            })}
          </span>
          <button
            type="button"
            className="danger ap-profile-btn"
            disabled={locked}
            onClick={confirmDelete}
          >
            {t("autopilot.profileDeleteYes")}
          </button>
          <button
            type="button"
            className="ap-profile-btn"
            onClick={cancelMode}
          >
            {t("autopilot.profileCancelBtn")}
          </button>
        </div>
      )}
    </div>
  );
}
