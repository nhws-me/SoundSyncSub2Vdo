import type { CSSProperties } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { useToasts, type ToastKind } from "../state/toasts";
import { useYouTubeQueueStore } from "../state/youtubeQueue";

const ICONS: Record<ToastKind, React.ReactNode> = {
  ok: <CheckCircle2 size={15} />,
  err: <AlertCircle size={15} />,
  info: <Info size={15} />,
};

/** Bottom-right stack; click a toast to dismiss it early. */
export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  const hasYtFloat = useYouTubeQueueStore(
    (s) => s.items.length > 0 || s.minimizedSingle !== null,
  );
  const ytFloatHeight = useYouTubeQueueStore((s) => s.floatHeight);

  if (toasts.length === 0) return null;

  const style: CSSProperties | undefined = hasYtFloat
    ? ({
        "--yt-float-offset": `${Math.max(ytFloatHeight, 108) + 12}px`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      className={`toasts${hasYtFloat ? " toasts-above-float" : ""}`}
      style={style}
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.kind}`}
          onClick={() => dismiss(t.id)}
        >
          <span className="toast-icon">{ICONS[t.kind]}</span>
          <span className="toast-msg">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="toast-action"
              onClick={(e) => {
                e.stopPropagation();
                t.action?.onClick();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
