import { useT } from "../../state/useT";
import type { AspectRatioKey } from "../../lib/ambient/layouts";

type VideoAspectPillTabsProps = {
  use16x9: boolean;
  use1x1: boolean;
  use9x16: boolean;
  activeAspect: AspectRatioKey;
  onSelectAspect: (ratio: AspectRatioKey) => void;
  onToggleAspect: (ratio: AspectRatioKey, checked: boolean) => void;
  disabled: boolean;
};

function RatioIcon({ ratio }: { ratio: AspectRatioKey }) {
  if (ratio === "16:9") {
    return (
      <svg width="16" height="10" viewBox="0 0 18 11" aria-hidden="true">
        <rect
          x="0.75"
          y="0.75"
          width="16.5"
          height="9.5"
          rx="1.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
    );
  }
  if (ratio === "1:1") {
    return (
      <svg width="12" height="12" viewBox="0 0 13 13" aria-hidden="true">
        <rect
          x="0.75"
          y="0.75"
          width="11.5"
          height="11.5"
          rx="1.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
    );
  }
  return (
    <svg width="9" height="14" viewBox="0 0 10 16" aria-hidden="true">
      <rect
        x="0.75"
        y="0.75"
        width="8.5"
        height="14.5"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function VideoAspectPillTabs({
  use16x9,
  use1x1,
  use9x16,
  activeAspect,
  onSelectAspect,
  onToggleAspect,
  disabled,
}: VideoAspectPillTabsProps) {
  const t = useT();

  const items: Array<{ ratio: AspectRatioKey; checked: boolean; hint: string }> = [
    { ratio: "16:9", checked: use16x9, hint: t("video.hint16x9") },
    { ratio: "1:1", checked: use1x1, hint: t("video.hint1x1") },
    { ratio: "9:16", checked: use9x16, hint: t("video.hint9x16") },
  ];

  return (
    <div
      className="video-pill-tabs"
      role="tablist"
      aria-label={t("video.step1")}
    >
      {items.map(({ ratio, checked, hint }) => {
        const isActive = activeAspect === ratio;
        return (
          <div
            key={ratio}
            className={`video-pill-tab ${isActive ? "is-active" : ""} ${checked ? "" : "is-unchecked"}`}
            title={hint}
          >
            <label
              className="video-pill-tab-check"
              title={t("video.aspectIncludeHint", { ratio })}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                aria-label={t("video.aspectIncludeHint", { ratio })}
                onChange={(e) => onToggleAspect(ratio, e.target.checked)}
              />
            </label>
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              className="video-pill-tab-btn"
              onClick={() => onSelectAspect(ratio)}
            >
              <span>{ratio}</span>
              <RatioIcon ratio={ratio} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
