import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface ResizableColumnDef {
  key: string;
  /** Default width in px. Omit for a flexible column that fills remaining space. */
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
}

const DEFAULT_MIN_WIDTH = 36;
const DEFAULT_MAX_WIDTH = 1200;

function clampWidth(
  value: number,
  minWidth = DEFAULT_MIN_WIDTH,
  maxWidth = DEFAULT_MAX_WIDTH,
): number {
  return Math.round(Math.min(maxWidth, Math.max(minWidth, value)));
}

function loadSavedWidths(
  storageKey: string,
  defsByKey: Map<string, ResizableColumnDef>,
): Record<string, number> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const def = defsByKey.get(key);
      if (!def || typeof value !== "number" || !Number.isFinite(value)) {
        continue;
      }
      result[key] = clampWidth(value, def.minWidth, def.maxWidth);
    }
    return result;
  } catch {
    return {};
  }
}

function saveWidths(storageKey: string, widths: Record<string, number>): void {
  try {
    if (Object.keys(widths).length === 0) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(widths));
    }
  } catch {
    // ignore storage errors
  }
}

export function useResizableColumns(
  storageKey: string,
  columns: readonly ResizableColumnDef[],
) {
  const defsByKey = useMemo(() => {
    const map = new Map<string, ResizableColumnDef>();
    for (const col of columns) {
      map.set(col.key, col);
    }
    return map;
  }, [columns]);

  const [savedWidths, setSavedWidths] = useState<Record<string, number>>(() =>
    loadSavedWidths(storageKey, defsByKey),
  );
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    saveWidths(storageKey, savedWidths);
  }, [storageKey, savedWidths]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const getColWidth = useCallback(
    (key: string): number | undefined => {
      if (savedWidths[key] !== undefined) return savedWidths[key];
      return defsByKey.get(key)?.defaultWidth;
    },
    [defsByKey, savedWidths],
  );

  const getColStyle = useCallback(
    (key: string): { width?: number } => {
      const width = getColWidth(key);
      return width !== undefined ? { width } : {};
    },
    [getColWidth],
  );

  const resetWidths = useCallback(() => {
    setSavedWidths({});
  }, []);

  const startResize = useCallback(
    (key: string, e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();

      cleanupRef.current?.();

      const def = defsByKey.get(key);
      if (!def) return;

      const handleEl = e.currentTarget;
      const thEl = handleEl.closest("th");
      const measured = thEl ? thEl.getBoundingClientRect().width : undefined;
      const startWidth =
        measured && Number.isFinite(measured) && measured > 0
          ? measured
          : (getColWidth(key) ?? def.minWidth ?? DEFAULT_MIN_WIDTH);
      const startX = e.clientX;

      document.body.classList.add("col-resizing");
      handleEl.classList.add("is-dragging");

      const onMove = (ev: PointerEvent) => {
        const nextWidth = clampWidth(
          startWidth + (ev.clientX - startX),
          def.minWidth,
          def.maxWidth,
        );
        setSavedWidths((prev) =>
          prev[key] === nextWidth ? prev : { ...prev, [key]: nextWidth },
        );
      };

      const finish = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        document.body.classList.remove("col-resizing");
        handleEl.classList.remove("is-dragging");
        cleanupRef.current = null;
      };

      cleanupRef.current = finish;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [defsByKey, getColWidth],
  );

  const getResizerProps = useCallback(
    (key: string, title?: string) => ({
      className: "col-resizer",
      role: "separator" as const,
      "aria-orientation": "vertical" as const,
      title,
      onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) =>
        startResize(key, e),
      onDoubleClick: (e: React.MouseEvent<HTMLSpanElement>) => {
        e.preventDefault();
        e.stopPropagation();
        resetWidths();
      },
      onClick: (e: React.MouseEvent<HTMLSpanElement>) => {
        e.stopPropagation();
      },
    }),
    [resetWidths, startResize],
  );

  return {
    widths: savedWidths,
    getColWidth,
    getColStyle,
    startResize,
    resetWidths,
    getResizerProps,
  };
}
