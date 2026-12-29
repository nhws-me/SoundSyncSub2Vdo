import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Film,
  Loader2,
  Maximize2,
  PauseCircle,
  Rocket,
  Square,
  X,
} from "lucide-react";
import { summarizeAutopilotItems } from "../../lib/autopilot/state";
import { useAutopilotStore } from "../../state/autopilotStore";
import { useAppStore } from "../../state/store";
import { useT } from "../../state/useT";
import { useYouTubeQueueStore } from "../../state/youtubeQueue";

function episodeDisplayName(
  relPath: string | null,
  items: readonly { relPath: string; title: string }[],
): string {
  if (!relPath) return "";
  const found = items.find((it) => it.relPath === relPath);
  if (found?.title?.trim()) return found.title.trim();
  const base = relPath.split("/").pop() ?? relPath;
  return base.replace(/\.[^.]+$/, "");
}

export function AutopilotFloat() {
  const t = useT();
  const workspaceTab = useAppStore((s) => s.workspaceTab);
  const running = useAutopilotStore((s) => s.running);
  const stopMode = useAutopilotStore((s) => s.stopMode);
  const items = useAutopilotStore((s) => s.state.items);
  const activeLanes = useAutopilotStore((s) => s.activeLanes);
  const renderProgress = useAutopilotStore((s) => s.renderProgress);
  const uploadProgress = useAutopilotStore((s) => s.uploadProgress);
  const lastRunSummary = useAutopilotStore((s) => s.lastRunSummary);
  const floatDismissed = useAutopilotStore((s) => s.floatDismissed);
  const openTab = useAutopilotStore((s) => s.openTab);
  const stopAfterCurrent = useAutopilotStore((s) => s.stopAfterCurrent);
  const stopImmediate = useAutopilotStore((s) => s.stopImmediate);
  const dismissFloat = useAutopilotStore((s) => s.dismissFloat);
  const setFloatHeight = useAutopilotStore((s) => s.setFloatHeight);

  const ytFloatHeight = useYouTubeQueueStore((s) => s.floatHeight);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const visible =
    workspaceTab !== "autopilot" &&
    (running || (lastRunSummary !== null && !floatDismissed));

  const summary = useMemo(() => summarizeAutopilotItems(items), [items]);
  const overallPct =
    summary.included > 0
      ? Math.round((summary.done / summary.included) * 100)
      : 0;

  useEffect(() => {
    if (!visible) {
      setFloatHeight(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setFloatHeight(Math.ceil(el.getBoundingClientRect().height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return () => setFloatHeight(0);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      setFloatHeight(0);
    };
  }, [
    visible,
    running,
    stopMode,
    activeLanes.renderingRelPath,
    activeLanes.uploadingRelPath,
    lastRunSummary,
    setFloatHeight,
  ]);

  if (!visible) return null;

  const renderName = episodeDisplayName(activeLanes.renderingRelPath, items);
  const uploadName = episodeDisplayName(activeLanes.uploadingRelPath, items);
  const renderPct = Math.max(0, Math.min(100, Math.round(renderProgress?.pct ?? 0)));
  const uploadPct = Math.max(0, Math.min(100, Math.round(uploadProgress?.pct ?? 0)));

  const hasError =
    !running &&
    (lastRunSummary?.stopReason === "quota-exceeded" ||
      lastRunSummary?.stopReason === "locked-by-other" ||
      (lastRunSummary?.failed ?? 0) > 0);
  const isDone = !running && !hasError;

  const stackStyle: CSSProperties | undefined =
    ytFloatHeight > 0
      ? ({ bottom: `${16 + ytFloatHeight + 10}px` } as CSSProperties)
      : undefined;

  return (
    <div
      ref={containerRef}
      className="ap-float-stack"
      style={stackStyle}
      role="status"
      aria-live="polite"
    >
      <div
        role="button"
        tabIndex={0}
        className={`yt-float-card ap-float-card ${running ? "is-running" : hasError ? "has-error" : isDone ? "is-done" : ""}`}
        onClick={() => openTab()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openTab();
          }
        }}
        title={t("autopilot.floatOpenHint")}
      >
        {/* Header */}
        <div className="ap-float-header">
          {running ? (
            <Rocket
              size={15}
              style={{ color: "var(--accent)", flexShrink: 0 }}
            />
          ) : hasError ? (
            <AlertTriangle
              size={15}
              style={{ color: "var(--err)", flexShrink: 0 }}
            />
          ) : (
            <CheckCircle2
              size={15}
              style={{ color: "var(--ok)", flexShrink: 0 }}
            />
          )}
          <div className="ap-float-title-wrap">
            <div className="ap-float-title">
              <span>{t("autopilot.floatTitle")}</span>
              <span className="muted ap-float-count">
                ({summary.done}/{summary.included} · {overallPct}%)
              </span>
            </div>
            {!running && lastRunSummary && (
              <div className="muted ap-float-sub">
                {lastRunSummary.stopReason === "quota-exceeded"
                  ? t("autopilot.floatQuotaPaused")
                  : lastRunSummary.stopReason === "locked-by-other"
                    ? t("autopilot.floatLockedByOther")
                    : lastRunSummary.stopReason === "aborted"
                      ? t("autopilot.floatStoppedImmediate")
                      : lastRunSummary.stopReason === "stopped-gracefully"
                        ? t("autopilot.floatStoppedGraceful")
                        : t("autopilot.floatFinished", {
                            ok: lastRunSummary.succeeded,
                            fail: lastRunSummary.failed,
                          })}
              </div>
            )}
          </div>
          <Maximize2 size={13} className="muted" style={{ flexShrink: 0 }} />
          {!running && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissFloat();
              }}
              title={t("autopilot.dismiss")}
              style={{ padding: "3px 6px" }}
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Overall queue progress bar */}
        <div className="pct-progress-bar" style={{ height: 5 }}>
          <div
            className="pct-progress-fill"
            style={{ width: `${overallPct}%` }}
          />
        </div>

        {/* 2 Active Lanes */}
        {running && (
          <div className="ap-float-lanes">
            {activeLanes.renderingRelPath && (
              <div className="ap-float-lane is-render">
                <div className="ap-float-lane-top">
                  <span className="ap-lane-icon is-render">
                    <Film size={12} />
                    <Loader2 size={11} className="spin" />
                  </span>
                  <span className="ap-float-lane-text" title={renderName}>
                    {t("autopilot.floatLaneRender", {
                      name: renderName,
                      pct: renderPct,
                    })}
                  </span>
                </div>
                <div className="ap-lane-bar">
                  <div
                    className="ap-lane-bar-fill is-render"
                    style={{ width: `${renderPct}%` }}
                  />
                </div>
              </div>
            )}

            {activeLanes.uploadingRelPath && (
              <div className="ap-float-lane is-upload">
                <div className="ap-float-lane-top">
                  <span className="ap-lane-icon is-upload">
                    <CloudUpload size={12} />
                  </span>
                  <span className="ap-float-lane-text" title={uploadName}>
                    {t("autopilot.floatLaneUpload", {
                      name: uploadName,
                      pct: uploadPct,
                    })}
                  </span>
                </div>
                <div className="ap-lane-bar">
                  <div
                    className="ap-lane-bar-fill is-upload"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              </div>
            )}

            {!activeLanes.renderingRelPath && !activeLanes.uploadingRelPath && (
              <div className="muted ap-float-sub">
                {t("autopilot.floatPreparing")}
              </div>
            )}
          </div>
        )}

        {/* Quick Stop Controls */}
        {running && (
          <div className="ap-float-actions">
            {stopMode === "immediate" ? (
              <button
                type="button"
                className="danger"
                disabled
                onClick={(e) => e.stopPropagation()}
              >
                <Loader2 size={11} className="spin" />{" "}
                {t("autopilot.stoppingImmediate")}
              </button>
            ) : stopMode === "after-current" ? (
              <>
                <span className="ap-badge ap-badge-warn">
                  <Loader2 size={11} className="spin" />{" "}
                  {t("autopilot.stoppingAfterCurrent")}
                </span>
                <button
                  type="button"
                  className="danger"
                  onClick={(e) => {
                    e.stopPropagation();
                    stopImmediate();
                  }}
                  title={t("autopilot.stopImmediateHint")}
                >
                  <Square size={11} /> {t("autopilot.stopImmediateBtn")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    stopAfterCurrent();
                  }}
                  title={t("autopilot.stopAfterCurrentHint")}
                >
                  <PauseCircle size={12} />{" "}
                  {t("autopilot.stopAfterCurrentBtn")}
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={(e) => {
                    e.stopPropagation();
                    stopImmediate();
                  }}
                  title={t("autopilot.stopImmediateHint")}
                >
                  <Square size={11} /> {t("autopilot.stopImmediateBtn")}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
