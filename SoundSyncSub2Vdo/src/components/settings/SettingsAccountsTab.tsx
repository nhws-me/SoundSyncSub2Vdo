import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Plug } from "lucide-react";
import {
  youtubeAuthLogout,
  youtubeAuthStart,
  youtubeAuthStatus,
  type YouTubeAuthStatus,
} from "../../lib/youtube/client";
import type { Settings } from "../../state/store";
import { toast } from "../../state/toasts";
import { useT } from "../../state/useT";

interface SettingsAccountsTabProps {
  draft: Settings;
  onPatch: (fields: Partial<Settings>) => void;
}

export function SettingsAccountsTab({
  draft,
  onPatch,
}: SettingsAccountsTabProps) {
  const t = useT();
  const [ytStatus, setYtStatus] = useState<YouTubeAuthStatus | null>(null);
  const [ytConnecting, setYtConnecting] = useState(false);

  const ytCfg = draft.youtube ?? {
    clientId: "",
    clientSecret: "",
    defaultPrivacy: "private" as const,
    defaultTags: "ธรรมะ, เคสสตั๊ดดี้",
    defaultDescription: "",
  };
  const tiktokCfg = draft.tiktok ?? {
    defaultCaption: "",
    defaultHashtags: "#ธรรมะ #เคสสตั๊ดดี้",
  };

  useEffect(() => {
    void youtubeAuthStatus().then(setYtStatus).catch(() => {});
  }, []);

  const handleConnectYouTube = async () => {
    setYtConnecting(true);
    try {
      const st = await youtubeAuthStart(
        draft.alignment.pythonPath,
        ytCfg.clientId,
        ytCfg.clientSecret,
      );
      setYtStatus(st);
      toast.ok(
        st.channelTitle
          ? t("settings.ytConnected", { channel: st.channelTitle })
          : t("settings.ytConnectedPlain"),
      );
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    } finally {
      setYtConnecting(false);
    }
  };

  const handleLogoutYouTube = async () => {
    try {
      await youtubeAuthLogout();
      setYtStatus({ connected: false, channelTitle: "", channelId: "" });
      toast.info(t("settings.ytDisconnected"));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
      >
        <strong>{t("settings.accSec1")}</strong>
        <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
          {t("settings.accYtHelp")}
        </div>
        <div className="align-grid">
          <label>
            <span>Google OAuth Client ID</span>
            <input
              type="text"
              value={ytCfg.clientId}
              onChange={(e) =>
                onPatch({ youtube: { ...ytCfg, clientId: e.target.value } })
              }
              placeholder="xxxx.apps.googleusercontent.com"
            />
          </label>
          <label>
            <span>Google OAuth Client Secret</span>
            <input
              type="password"
              value={ytCfg.clientSecret}
              onChange={(e) =>
                onPatch({ youtube: { ...ytCfg, clientSecret: e.target.value } })
              }
              placeholder="GOCSPX-..."
            />
          </label>
        </div>
        <div className="align-grid">
          <label>
            <span>{t("settings.accDefaultPrivacy")}</span>
            <select
              value={ytCfg.defaultPrivacy}
              onChange={(e) =>
                onPatch({
                  youtube: {
                    ...ytCfg,
                    defaultPrivacy: e.target.value as
                      | "private"
                      | "unlisted"
                      | "public",
                  },
                })
              }
            >
              <option value="private">{t("settings.accPrivacyPrivate")}</option>
              <option value="unlisted">{t("settings.accPrivacyUnlisted")}</option>
              <option value="public">{t("settings.accPrivacyPublic")}</option>
            </select>
          </label>
          <label>
            <span>{t("settings.accDefaultTags")}</span>
            <input
              type="text"
              value={ytCfg.defaultTags}
              onChange={(e) =>
                onPatch({ youtube: { ...ytCfg, defaultTags: e.target.value } })
              }
            />
          </label>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {ytStatus?.connected ? (
            <>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "var(--space-2)",
                  fontSize: "var(--fs-sm)",
                  color: "var(--ok)",
                }}
              >
                <CheckCircle2 size={15} /> {t("settings.accConnected")}
                {ytStatus.channelTitle ? `: ${ytStatus.channelTitle}` : ""}
              </span>
              <button type="button" onClick={() => void handleLogoutYouTube()}>
                {t("settings.accDisconnect")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={
                ytConnecting ||
                !ytCfg.clientId.trim() ||
                !ytCfg.clientSecret.trim()
              }
              onClick={() => void handleConnectYouTube()}
            >
              {ytConnecting ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Plug size={14} />
              )}
              {ytConnecting
                ? t("settings.accWaitingAuth")
                : t("settings.accConnectYt")}
            </button>
          )}
        </div>
      </div>

      <div
        className="ui-card"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
      >
        <strong>{t("settings.accSec2")}</strong>
        <div className="muted" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.5 }}>
          {t("settings.accTikTokHelp")}
        </div>
        <label>
          <span>{t("settings.accTikTokCaption")}</span>
          <textarea
            rows={2}
            value={tiktokCfg.defaultCaption}
            onChange={(e) =>
              onPatch({
                tiktok: { ...tiktokCfg, defaultCaption: e.target.value },
              })
            }
            placeholder={t("settings.accTikTokCaptionPh")}
          />
        </label>
        <label>
          <span>{t("settings.accTikTokHashtags")}</span>
          <input
            type="text"
            value={tiktokCfg.defaultHashtags}
            onChange={(e) =>
              onPatch({
                tiktok: { ...tiktokCfg, defaultHashtags: e.target.value },
              })
            }
            placeholder={t("settings.accTikTokHashtagsPh")}
          />
        </label>
      </div>
    </div>
  );
}
