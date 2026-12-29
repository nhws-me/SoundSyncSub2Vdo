import { useEffect, useState } from "react";

const STORAGE_OPEN_KEY = "autopilot-right-open";
const STORAGE_WIDTH_KEY = "autopilot-right-width";
const DEFAULT_WIDTH = 420;
const MIN_WIDTH = 300;
const MAX_WIDTH = 760;
const COLLAPSE_THRESHOLD = 180;

export function useAutopilotSidebarResize() {
  const [rightOpen, setRightOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_OPEN_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_WIDTH_KEY));
      return Number.isFinite(saved) && saved >= MIN_WIDTH && saved <= MAX_WIDTH
        ? saved
        : DEFAULT_WIDTH;
    } catch {
      return DEFAULT_WIDTH;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OPEN_KEY, String(rightOpen));
    } catch {
      // ignore storage errors
    }
  }, [rightOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WIDTH_KEY, String(rightWidth));
    } catch {
      // ignore storage errors
    }
  }, [rightWidth]);

  const startResizeRight = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const wasOpen = rightOpen;
    const startWidth = wasOpen ? rightWidth : 0;
    let didDrag = false;

    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) > 3) {
        didDrag = true;
      }
      const rawWidth = startWidth + (startX - ev.clientX);
      if (wasOpen) {
        if (rawWidth < COLLAPSE_THRESHOLD) {
          setRightOpen(false);
        } else {
          setRightOpen(true);
          setRightWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, rawWidth)));
        }
      } else if (rawWidth > 24) {
        setRightOpen(true);
        setRightWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, rawWidth)));
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!wasOpen && !didDrag) {
        setRightOpen(true);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return { rightOpen, rightWidth, startResizeRight };
}
