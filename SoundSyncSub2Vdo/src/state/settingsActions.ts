import type { StoreApi } from "zustand";
import {
  makeCaptionLayer,
  nextLayerPosY,
  type CaptionLayer,
} from "../lib/captions/types";
import type { ThemeMode, UiFontId, UiScale } from "../lib/theme";
import { persistSettings, type Layout, type Settings } from "./settings";

export interface SettingsSliceState {
  settings: Settings;
  captionSelectedLayer: string | null;
}

export interface SettingsSliceActions {
  updateCaptionLayer: (id: string, patch: Partial<CaptionLayer>) => void;
  addCaptionLayer: (language: string) => void;
  removeCaptionLayer: (id: string) => void;
  resetCaptionLayer: (id: string) => void;
  selectCaptionLayer: (id: string) => void;
  saveSettings: (s: Settings) => void;
  setLayout: (layout: Layout) => void;
  setTheme: (theme: ThemeMode) => void;
  setUiFont: (uiFont: UiFontId) => void;
  setUiScale: (uiScale: UiScale) => void;
  setShowWaveform: (v: boolean) => void;
  setShowProcessPanel: (v: boolean) => void;
  setPaneWidth: (
    pane: "sidebarWidth" | "processWidth" | "mediaHeight",
    px: number,
  ) => void;
}

export function createSettingsActions<T extends SettingsSliceState>(
  set: StoreApi<T>["setState"],
): SettingsSliceActions {
  return {
    updateCaptionLayer: (id, patch) =>
      set((s) => {
        const settings = {
          ...s.settings,
          captionLayers: s.settings.captionLayers.map((l) =>
            l.id === id ? { ...l, ...patch } : l,
          ),
        };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    addCaptionLayer: (language) =>
      set((s) => {
        const layer = makeCaptionLayer({
          language,
          posY: nextLayerPosY(s.settings.captionLayers),
        });
        const settings = {
          ...s.settings,
          captionLayers: [...s.settings.captionLayers, layer],
        };
        persistSettings(settings);
        return { settings, captionSelectedLayer: layer.id } as Partial<T>;
      }),
    removeCaptionLayer: (id) =>
      set((s) => {
        // Never leave the studio with nothing to style.
        const rest = s.settings.captionLayers.filter((l) => l.id !== id);
        const captionLayers = rest.length > 0 ? rest : [makeCaptionLayer()];
        const settings = { ...s.settings, captionLayers };
        persistSettings(settings);
        return {
          settings,
          captionSelectedLayer:
            s.captionSelectedLayer === id
              ? captionLayers[0].id
              : s.captionSelectedLayer,
        } as Partial<T>;
      }),
    selectCaptionLayer: (captionSelectedLayer) =>
      set({ captionSelectedLayer } as Partial<T>),
    resetCaptionLayer: (id) =>
      set((s) => {
        const settings = {
          ...s.settings,
          captionLayers: s.settings.captionLayers.map((l) =>
            l.id === id
              ? makeCaptionLayer({ id: l.id, language: l.language, posY: l.posY })
              : l,
          ),
        };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    saveSettings: (settings) => {
      persistSettings(settings);
      set({ settings } as Partial<T>);
    },
    setLayout: (layout) =>
      set((s) => {
        const settings = { ...s.settings, layout };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setTheme: (theme) =>
      set((s) => {
        const settings = { ...s.settings, theme };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setUiFont: (uiFont) =>
      set((s) => {
        const settings = { ...s.settings, uiFont };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setUiScale: (uiScale) =>
      set((s) => {
        const settings = { ...s.settings, uiScale };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setShowWaveform: (showWaveform) =>
      set((s) => {
        const settings = { ...s.settings, showWaveform };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setShowProcessPanel: (showProcessPanel) =>
      set((s) => {
        const settings = { ...s.settings, showProcessPanel };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
    setPaneWidth: (pane, px) =>
      set((s) => {
        const settings = { ...s.settings, [pane]: Math.round(px) };
        persistSettings(settings);
        return { settings } as Partial<T>;
      }),
  };
}
