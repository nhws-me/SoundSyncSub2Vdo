import { useState } from "react";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { normalizeLayoutsForAspect, type AspectRatioKey } from "../../lib/ambient/layouts";
import { normalizeSubtitleConfig } from "../../lib/ambient/subtitleMode";
import {
  loadVideoPresets,
  saveVideoPresets,
  type VideoStylePreset,
} from "./constants";

type VideoStylePresetsBarProps = {
  enabledAspects: readonly AspectRatioKey[];
  currentAspect: AspectRatioKey;
  onSelectAspect: (aspect: AspectRatioKey) => void;
  disabled: boolean;
};

export function VideoStylePresetsBar({
  enabledAspects,
  currentAspect,
  onSelectAspect,
  disabled,
}: VideoStylePresetsBarProps) {
  const t = useT();
  const font = useAppStore((s) => s.videoFont);
  const layouts16x9 = useAppStore((s) => s.videoLayouts16x9);
  const layouts1x1 = useAppStore((s) => s.videoLayouts1x1);
  const layouts9x16 = useAppStore((s) => s.videoLayouts9x16);
  const themes16x9 = useAppStore((s) => s.videoThemes16x9);
  const themes1x1 = useAppStore((s) => s.videoThemes1x1);
  const themes9x16 = useAppStore((s) => s.videoThemes9x16);
  const style16x9 = useAppStore((s) => s.videoStyle16x9);
  const style1x1 = useAppStore((s) => s.videoStyle1x1);
  const style9x16 = useAppStore((s) => s.videoStyle9x16);
  const subtitle16x9 = useAppStore((s) => s.videoSubtitle16x9);
  const subtitle1x1 = useAppStore((s) => s.videoSubtitle1x1);
  const subtitle9x16 = useAppStore((s) => s.videoSubtitle9x16);
  const setVideoField = useAppStore((s) => s.setVideoField);

  const [presets, setPresets] = useState<VideoStylePreset[]>(() => loadVideoPresets());
  const [selectedPreset, setSelectedPreset] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState("");

  return (
    <div className="video-step2-toolbar">
      {enabledAspects.length > 0 && (
        <div className="video-aspect-tabs" role="tablist">
          {enabledAspects.map((ratio) => (
            <button
              key={ratio}
              type="button"
              role="tab"
              aria-selected={currentAspect === ratio}
              className={`video-aspect-tab ${currentAspect === ratio ? "is-active" : ""}`}
              onClick={() => onSelectAspect(ratio)}
            >
              {ratio}
            </button>
          ))}
        </div>
      )}

      <div className="video-preset-bar">
        <select
          value={selectedPreset}
          disabled={disabled}
          onChange={(e) => {
            const name = e.target.value;
            setSelectedPreset(name);
            const found = presets.find((p) => p.name === name);
            if (found) {
              setVideoField({
                videoFont: found.font,
                videoLayouts16x9: normalizeLayoutsForAspect(found.layouts16x9, "16:9"),
                videoLayouts1x1: normalizeLayoutsForAspect(found.layouts1x1, "1:1"),
                videoLayouts9x16: normalizeLayoutsForAspect(found.layouts9x16, "9:16"),
                videoThemes16x9: found.themes16x9,
                videoThemes1x1: found.themes1x1,
                videoThemes9x16: found.themes9x16,
                videoStyle16x9: found.style16x9,
                videoStyle1x1: found.style1x1,
                videoStyle9x16: found.style9x16,
                videoSubtitle16x9: normalizeSubtitleConfig(
                  found.subtitle16x9,
                  "16:9",
                  found.subtitleModes,
                ),
                videoSubtitle1x1: normalizeSubtitleConfig(
                  found.subtitle1x1,
                  "1:1",
                  found.subtitleModes,
                ),
                videoSubtitle9x16: normalizeSubtitleConfig(
                  found.subtitle9x16,
                  "9:16",
                  found.subtitleModes,
                ),
              });
            }
          }}
        >
          <option value="">{t("video.presetSelect", { count: presets.length })}</option>
          {presets.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
        {selectedPreset && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const next = presets.filter((p) => p.name !== selectedPreset);
              setPresets(next);
              saveVideoPresets(next);
              setSelectedPreset("");
            }}
            title={t("video.deletePresetHint")}
          >
            {t("video.deletePreset")}
          </button>
        )}
        {savingPreset ? (
          <>
            <input
              type="text"
              value={presetNameInput}
              onChange={(e) => setPresetNameInput(e.target.value)}
              placeholder={t("video.presetNamePh")}
              style={{ width: 135 }}
              disabled={disabled}
            />
            <button
              type="button"
              className="primary"
              disabled={disabled || !presetNameInput.trim()}
              onClick={() => {
                const name = presetNameInput.trim();
                if (!name) return;
                const nextPreset: VideoStylePreset = {
                  name,
                  font,
                  layouts16x9,
                  layouts1x1,
                  layouts9x16,
                  themes16x9,
                  themes1x1,
                  themes9x16,
                  style16x9,
                  style1x1,
                  style9x16,
                  subtitle16x9,
                  subtitle1x1,
                  subtitle9x16,
                };
                const next = [
                  ...presets.filter((p) => p.name !== name),
                  nextPreset,
                ];
                setPresets(next);
                saveVideoPresets(next);
                setSelectedPreset(name);
                setPresetNameInput("");
                setSavingPreset(false);
              }}
            >
              {t("video.save")}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setSavingPreset(false);
                setPresetNameInput("");
              }}
            >
              {t("video.cancel")}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setSavingPreset(true)}
          >
            {t("video.savePreset")}
          </button>
        )}
      </div>
    </div>
  );
}
