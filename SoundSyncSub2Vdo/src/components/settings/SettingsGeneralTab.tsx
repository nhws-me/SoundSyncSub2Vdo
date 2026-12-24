import { open, save } from "@tauri-apps/plugin-dialog";
import { Download, Upload } from "lucide-react";
import { readTextFile, saveTextFile } from "../../lib/audio/tauri";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "../../state/store";
import { toast } from "../../state/toasts";
import { useT } from "../../state/useT";
import { isThemeMode } from "../../lib/theme";
import { UI_LANGUAGES, isUiLanguage } from "../../lib/i18n";
import { languageLabel } from "../../lib/i18n/languages";
import { APP_VERSION } from "../../lib/version";

interface SettingsGeneralTabProps {
  draft: Settings;
  overlayChoices: string[];
  onPatch: (fields: Partial<Settings>) => void;
  onReplaceDraft: (next: Settings) => void;
}

export function SettingsGeneralTab({
  draft,
  overlayChoices,
  onPatch,
  onReplaceDraft,
}: SettingsGeneralTabProps) {
  const t = useT();

  const toggleOverlay = (code: string) =>
    onPatch({
      overlayLanguages: draft.overlayLanguages.includes(code)
        ? draft.overlayLanguages.filter((c) => c !== code)
        : [...draft.overlayLanguages, code],
    });

  const handleExportSettings = async () => {
    try {
      const path = await save({
        defaultPath: "soundsync-settings-backup.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      const payload = {
        app: "SoundSyncSub2Vdo",
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        settings: draft,
      };
      await saveTextFile(path, JSON.stringify(payload, null, 2));
      toast.ok(t("settings.exportOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  const handleImportSettings = async () => {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      const raw = await readTextFile(path);
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const incoming =
        parsed &&
        typeof parsed === "object" &&
        parsed.settings &&
        typeof parsed.settings === "object"
          ? (parsed.settings as Partial<Settings>)
          : (parsed as Partial<Settings>);
      if (!incoming || typeof incoming !== "object") {
        throw new Error(t("settings.importBadJson"));
      }
      onReplaceDraft(mergeSettings(DEFAULT_SETTINGS, incoming));
      toast.ok(t("settings.importOk"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <label>
        {t("settings.uiLanguage")}
        <select
          value={draft.uiLanguage}
          onChange={(e) =>
            isUiLanguage(e.target.value) && onPatch({ uiLanguage: e.target.value })
          }
        >
          {UI_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("settings.theme")}
        <select
          value={draft.theme}
          onChange={(e) =>
            isThemeMode(e.target.value) && onPatch({ theme: e.target.value })
          }
        >
          <option value="dark">{t("settings.themeDark")}</option>
          <option value="light">{t("settings.themeLight")}</option>
          <option value="system">{t("settings.themeSystem")}</option>
        </select>
      </label>
      <label>
        {t("settings.layout")}
        <select
          value={draft.layout}
          onChange={(e) =>
            onPatch({ layout: e.target.value === "side" ? "side" : "top" })
          }
        >
          <option value="top">{t("settings.layoutTop")}</option>
          <option value="side">{t("settings.layoutSide")}</option>
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={draft.showTranslations}
          onChange={(e) => onPatch({ showTranslations: e.target.checked })}
        />
        {t("settings.showTranslations")}
      </label>
      <fieldset className="language-picker">
        <legend>{t("settings.overlayLanguages")}</legend>
        {overlayChoices.length === 0 ? (
          <small className="muted">{t("settings.overlayNoLanguages")}</small>
        ) : (
          <>
            <div className="language-grid">
              {overlayChoices.map((code) => (
                <label key={code} className="check">
                  <input
                    type="checkbox"
                    checked={draft.overlayLanguages.includes(code)}
                    onChange={() => toggleOverlay(code)}
                  />
                  {languageLabel(code)}
                </label>
              ))}
            </div>
            <span className="field-row">
              <button onClick={() => onPatch({ overlayLanguages: overlayChoices })}>
                {t("settings.selectAll")}
              </button>
              <button onClick={() => onPatch({ overlayLanguages: [] })}>
                {t("settings.selectNone")}
              </button>
            </span>
          </>
        )}
        <small className="muted">{t("settings.overlayHint")}</small>
      </fieldset>
      <div
        className="ui-card"
        style={{
          flexDirection: "column",
          alignItems: "stretch",
          gap: 8,
          marginTop: 6,
        }}
      >
        <strong>{t("settings.backupTitle")}</strong>
        <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
          {t("settings.backupHelp")}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={() => void handleExportSettings()}>
            <Download size={14} /> {t("settings.backupExport")}
          </button>
          <button type="button" onClick={() => void handleImportSettings()}>
            <Upload size={14} /> {t("settings.backupImport")}
          </button>
        </div>
      </div>
    </>
  );
}
