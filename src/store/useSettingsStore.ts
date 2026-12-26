import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppTheme = "dark" | "oled" | "light" | "system";
export type ResolvedTheme = "dark" | "oled" | "light";

export interface SettingsState {
  theme: AppTheme;

  // Auto-Save
  autoSaveEnabled: boolean;
  autoSaveIntervalMinutes: number;

  // Workflow
  autoAdvance: boolean;
  defaultSyncZoom: boolean;
  zoomStep: number;
  gridColumns: number;

  // Analysis parameters (also used in v1.4)
  blurThreshold: number;
  burstMaxGapSeconds: number;
  burstSimilarityThreshold: number;

  setTheme: (theme: AppTheme) => void;
  setAutoSaveEnabled: (enabled: boolean) => void;
  setAutoSaveIntervalMinutes: (minutes: number) => void;
  setAutoAdvance: (enabled: boolean) => void;
  setDefaultSyncZoom: (enabled: boolean) => void;
  setZoomStep: (step: number) => void;
  setGridColumns: (cols: number) => void;
  setBlurThreshold: (val: number) => void;
  setBurstMaxGapSeconds: (val: number) => void;
  setBurstSimilarityThreshold: (val: number) => void;
  resetSettings: () => void;
}

export const DEFAULT_SETTINGS = {
  theme: "dark" as AppTheme,
  autoSaveEnabled: true,
  autoSaveIntervalMinutes: 2,
  autoAdvance: true,
  defaultSyncZoom: true,
  zoomStep: 0.25,
  gridColumns: 5,
  blurThreshold: 120,
  burstMaxGapSeconds: 3,
  burstSimilarityThreshold: 12,
};

export function resolveTheme(theme: AppTheme): ResolvedTheme {
  if (theme !== "system") return theme;
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolveTheme(theme);
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,

      setTheme: (theme) => set({ theme }),
      setAutoSaveEnabled: (autoSaveEnabled) => set({ autoSaveEnabled }),
      setAutoSaveIntervalMinutes: (minutes) =>
        set({
          autoSaveIntervalMinutes: Math.max(1, Math.min(60, Math.round(minutes) || 1)),
        }),
      setAutoAdvance: (autoAdvance) => set({ autoAdvance }),
      setDefaultSyncZoom: (defaultSyncZoom) => set({ defaultSyncZoom }),
      setZoomStep: (zoomStep) => set({ zoomStep }),
      setGridColumns: (cols) =>
        set({
          gridColumns: Math.max(3, Math.min(8, Math.round(cols))),
        }),
      setBlurThreshold: (blurThreshold) =>
        set({
          blurThreshold: Math.max(10, Math.min(500, Math.round(blurThreshold))),
        }),
      setBurstMaxGapSeconds: (burstMaxGapSeconds) =>
        set({
          burstMaxGapSeconds: Math.max(1, Math.min(30, Math.round(burstMaxGapSeconds))),
        }),
      setBurstSimilarityThreshold: (burstSimilarityThreshold) =>
        set({
          burstSimilarityThreshold: Math.max(
            1,
            Math.min(32, Math.round(burstSimilarityThreshold)),
          ),
        }),
      resetSettings: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: "kuratoor-settings",
    },
  ),
);
