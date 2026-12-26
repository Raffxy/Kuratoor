import { temporal } from "zundo";
import { create } from "zustand";
import {
  cloneRecipe,
  createDefaultHsl,
  DEFAULT_RECIPE,
  isRecipeModified,
  mergeRecipePatch,
  type AppTab,
  type DevelopFilter,
  type DevelopPreset,
  type EditRecipe,
  type LutInfo,
  type RecipeSection,
} from "../types/develop";

const PRESETS_STORAGE_KEY = "kuratoor-develop-presets";

export const BUILTIN_PRESETS: DevelopPreset[] = [
  {
    id: "builtin-clean-vivid",
    name: "Clean Vivid",
    builtIn: true,
    recipe: {
      exposure: 0.15,
      contrast: 16,
      highlights: -22,
      shadows: 18,
      whites: 10,
      blacks: -8,
      vibrance: 24,
      saturation: 6,
      sharpen: 22,
    },
  },
  {
    id: "builtin-cinematic-warm",
    name: "Cinematic Warm",
    builtIn: true,
    recipe: {
      exposure: 0.05,
      contrast: 18,
      highlights: -30,
      shadows: 24,
      whites: -6,
      blacks: 8,
      temperature: 18,
      tint: 4,
      vibrance: 12,
      saturation: -8,
      vignette: -22,
      grain: 14,
      hsl: {
        ...createDefaultHsl(),
        orange: { hue: -4, sat: 12, lum: 6 },
        aqua: { hue: -8, sat: 18, lum: -6 },
        blue: { hue: -14, sat: 10, lum: -12 },
      },
    },
  },
  {
    id: "builtin-moody-street",
    name: "Moody Street",
    builtIn: true,
    recipe: {
      exposure: -0.1,
      contrast: 26,
      highlights: -38,
      shadows: 14,
      whites: -12,
      blacks: -14,
      temperature: -8,
      vibrance: -12,
      saturation: -18,
      vignette: -28,
      sharpen: 28,
      grain: 18,
      hsl: {
        ...createDefaultHsl(),
        green: { hue: 10, sat: -45, lum: -18 },
        yellow: { hue: -12, sat: -30, lum: -10 },
        blue: { hue: -6, sat: -20, lum: -16 },
      },
    },
  },
  {
    id: "builtin-bw-contrast",
    name: "B&W Contrast",
    builtIn: true,
    recipe: {
      exposure: 0.1,
      contrast: 34,
      highlights: -20,
      shadows: 12,
      whites: 16,
      blacks: -18,
      temperature: 0,
      tint: 0,
      vibrance: 0,
      saturation: -100,
      vignette: -20,
      sharpen: 30,
      grain: 22,
    },
  },
];

function loadCustomPresets(): DevelopPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DevelopPreset =>
        Boolean(
          item &&
            typeof item === "object" &&
            typeof (item as DevelopPreset).id === "string" &&
            typeof (item as DevelopPreset).name === "string" &&
            typeof (item as DevelopPreset).recipe === "object",
        ),
    );
  } catch {
    return [];
  }
}

function saveCustomPresets(allPresets: DevelopPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    const customOnly = allPresets.filter((p) => !p.builtIn);
    window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export interface DevelopState {
  appTab: AppTab;
  developFilter: DevelopFilter;
  recipes: Record<string, EditRecipe>;
  clipboardRecipe: {
    recipe: Partial<EditRecipe>;
    sections: RecipeSection[];
  } | null;
  presets: DevelopPreset[];
  luts: LutInfo[];
  splitCompare: boolean;
  splitPosition: number;
  showOriginal: boolean;
  cropMode: boolean;

  setAppTab: (tab: AppTab) => void;
  toggleAppTab: () => void;
  setDevelopFilter: (filter: DevelopFilter) => void;
  updateRecipe: (path: string, patch: Partial<EditRecipe>) => void;
  resetRecipe: (path: string) => void;
  applyRecipeToMany: (paths: string[], patch: Partial<EditRecipe>) => void;
  setClipboardRecipe: (
    payload: { recipe: Partial<EditRecipe>; sections: RecipeSection[] } | null,
  ) => void;
  savePreset: (name: string, recipe: EditRecipe) => void;
  deletePreset: (id: string) => void;
  setLuts: (luts: LutInfo[]) => void;
  setSplitCompare: (enabled: boolean) => void;
  toggleSplitCompare: () => void;
  setSplitPosition: (pos: number) => void;
  setShowOriginal: (show: boolean) => void;
  setCropMode: (enabled: boolean) => void;
  toggleCropMode: () => void;
  loadRecipesFromSession: (recipes: Record<string, EditRecipe>) => void;
  removeRecipesForPaths: (paths: string[]) => void;
  clearAllRecipes: () => void;
}

export const useDevelopStore = create<DevelopState>()(
  temporal(
    (set, get) => ({
      appTab: "cull",
      developFilter: "all",
      recipes: {},
      clipboardRecipe: null,
      presets: [...BUILTIN_PRESETS, ...loadCustomPresets()],
      luts: [],
      splitCompare: false,
      splitPosition: 0.5,
      showOriginal: false,
      cropMode: false,

      setAppTab: (appTab) =>
        set({
          appTab,
          cropMode: false,
          showOriginal: false,
        }),

      toggleAppTab: () =>
        set((state) => ({
          appTab: state.appTab === "cull" ? "develop" : "cull",
          cropMode: false,
          showOriginal: false,
        })),

      setDevelopFilter: (developFilter) => set({ developFilter }),

      updateRecipe: (path, patch) => {
        if (!path) return;
        const prev = get().recipes[path] ?? DEFAULT_RECIPE;
        const merged = mergeRecipePatch(prev, patch);
        const nextRecipes = { ...get().recipes };
        if (isRecipeModified(merged)) {
          nextRecipes[path] = merged;
        } else {
          delete nextRecipes[path];
        }
        set({ recipes: nextRecipes });
      },

      resetRecipe: (path) => {
        if (!path || !(path in get().recipes)) return;
        const nextRecipes = { ...get().recipes };
        delete nextRecipes[path];
        set({ recipes: nextRecipes });
      },

      applyRecipeToMany: (paths, patch) => {
        if (paths.length === 0) return;
        const nextRecipes = { ...get().recipes };
        for (const path of paths) {
          const prev = nextRecipes[path] ?? DEFAULT_RECIPE;
          const merged = mergeRecipePatch(prev, patch);
          if (isRecipeModified(merged)) {
            nextRecipes[path] = merged;
          } else {
            delete nextRecipes[path];
          }
        }
        set({ recipes: nextRecipes });
      },

      setClipboardRecipe: (clipboardRecipe) => set({ clipboardRecipe }),

      savePreset: (name, recipe) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        const cloned = cloneRecipe(recipe);
        // Save tone/color/effects/LUT look without overwriting photo-specific crop geometry
        const presetPatch: Partial<EditRecipe> = {
          exposure: cloned.exposure,
          contrast: cloned.contrast,
          highlights: cloned.highlights,
          shadows: cloned.shadows,
          whites: cloned.whites,
          blacks: cloned.blacks,
          temperature: cloned.temperature,
          tint: cloned.tint,
          vibrance: cloned.vibrance,
          saturation: cloned.saturation,
          hsl: cloned.hsl,
          lutPath: cloned.lutPath,
          lutIntensity: cloned.lutIntensity,
          vignette: cloned.vignette,
          sharpen: cloned.sharpen,
          grain: cloned.grain,
        };

        const newPreset: DevelopPreset = {
          id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: trimmed,
          builtIn: false,
          recipe: presetPatch,
        };
        const nextPresets = [...get().presets, newPreset];
        saveCustomPresets(nextPresets);
        set({ presets: nextPresets });
      },

      deletePreset: (id) => {
        const nextPresets = get().presets.filter((p) => p.builtIn || p.id !== id);
        saveCustomPresets(nextPresets);
        set({ presets: nextPresets });
      },

      setLuts: (luts) => set({ luts }),

      setSplitCompare: (splitCompare) => set({ splitCompare }),

      toggleSplitCompare: () =>
        set((state) => ({ splitCompare: !state.splitCompare })),

      setSplitPosition: (pos) =>
        set({ splitPosition: Math.max(0.05, Math.min(0.95, pos)) }),

      setShowOriginal: (showOriginal) => set({ showOriginal }),

      setCropMode: (cropMode) => set({ cropMode }),

      toggleCropMode: () =>
        set((state) => ({
          cropMode: !state.cropMode,
          splitCompare: !state.cropMode ? false : state.splitCompare,
        })),

      loadRecipesFromSession: (incoming) => {
        const sanitized: Record<string, EditRecipe> = {};
        if (incoming && typeof incoming === "object") {
          for (const [path, raw] of Object.entries(incoming)) {
            if (raw && typeof raw === "object") {
              const merged = mergeRecipePatch(DEFAULT_RECIPE, raw);
              if (isRecipeModified(merged)) {
                sanitized[path] = merged;
              }
            }
          }
        }
        set({ recipes: sanitized });
      },

      clearAllRecipes: () => {
        set({
          recipes: {},
          cropMode: false,
          showOriginal: false,
        });
      },

      removeRecipesForPaths: (paths) => {
        if (paths.length === 0) return;
        const removeSet = new Set(paths);
        const current = get().recipes;
        let changed = false;
        const next: Record<string, EditRecipe> = {};
        for (const [p, r] of Object.entries(current)) {
          if (removeSet.has(p)) {
            changed = true;
          } else {
            next[p] = r;
          }
        }
        if (changed) {
          set({ recipes: next });
        }
      },
    }),
    {
      limit: 60,
      partialize: (state) => ({
        recipes: state.recipes,
      }),
    },
  ),
);
