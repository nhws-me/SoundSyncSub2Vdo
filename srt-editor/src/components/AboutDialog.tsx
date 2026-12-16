import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { useAppStore } from "../state/store";
import { useT } from "../state/useT";
import { appInfo, type AppInfo } from "../lib/system/info";
import { checkCtcEnv, type CtcEnvStatus } from "../lib/align/client";
import { APP_VERSION } from "../lib/version";

/** What the app is running on — the first thing to ask for in a bug report. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const env = useAppStore((s) => s.env);
  const pythonPath = useAppStore((s) => s.settings.alignment.pythonPath);
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [ctcEnv, setCtcEnv] = useState<CtcEnvStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    appInfo()
      .then(setInfo)
      .catch((e) => setError(String(e)));
    checkCtcEnv(pythonPath)
      .then(setCtcEnv)
      .catch(() => {});
  }, [pythonPath]);

  // The frontend and the Rust bundle carry the version separately; `bun run
  // version` keeps them in step, so a difference means a stale build.
  const mismatch = info != null && info.version !== APP_VERSION;

  const rows: [string, string][] = [
    ["โปรเจกต์", "SoundSyncSub2Vdo"],
    [
      "ผู้ใช้งาน / ช่องทาง",
      "nhws-me · ผู้พัฒนา ws: nhws · ติดต่อ kittiwaro@gmail.com · GitHub: SoundSyncSub2Vdo",
    ],
    [t("about.version"), APP_VERSION],
    ...(info
      ? ([
          [t("about.bundle"), `${info.version}${info.debug ? " (debug)" : ""}`],
          [t("about.identifier"), info.identifier],
          [t("about.tauri"), info.tauri],
          [t("about.platform"), `${info.os} · ${info.arch}`],
        ] as [string, string][])
      : []),
    [
      t("about.database"),
      env.dbSchema != null ? `schema v${env.dbSchema}` : t("about.unavailable"),
    ],
    [t("about.ffmpeg"), env.ffmpeg ?? t("about.unavailable")],
    [
      "Python & PyTorch",
      ctcEnv ? (ctcEnv.pythonOk ? ctcEnv.pythonDetail : `ไม่พร้อม (${ctcEnv.pythonDetail})`) : "กำลังตรวจสอบ…",
    ],
    [
      "โมเดลซิงค์ซับ",
      ctcEnv
        ? ctcEnv.modelReady
          ? `mms-300m-1130-forced-aligner (${ctcEnv.modelSizeMb} MB)`
          : "ยังไม่ได้ดาวน์โหลด (เปิดตั้งค่า ⚙ → ตั้งค่าขั้นสูง)"
        : "กำลังตรวจสอบ…",
    ],
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()}>
        <h2>
          <Info size={16} /> {t("about.title")}
          <span className="spacer" />
          <button className="icon-only" title={t("settings.close")} onClick={onClose}>
            <X size={14} />
          </button>
        </h2>

        <div className="about-head">
          <img className="about-logo" src="/icon.svg" alt="SoundSyncSub2Vdo" />
          <div>
            <strong>SoundSyncSub2Vdo</strong>
            <p className="muted">โปรแกรม ถอดเสียง เป็นซับไตเติ้ล และทำวิดีโอในตัว</p>
          </div>
        </div>

        <dl className="about-grid">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="muted">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {mismatch && <p className="form-error">{t("about.mismatch")}</p>}
        {error && <p className="form-error">{error}</p>}

        <div className="modal-actions">
          <span className="spacer" />
          <button className="primary" onClick={onClose}>
            {t("settings.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
