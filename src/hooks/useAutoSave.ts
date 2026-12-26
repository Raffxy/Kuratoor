import { useCallback, useEffect, useRef, useState } from "react";
import { saveSession } from "../lib/tauriApi";
import { useDevelopStore } from "../store/useDevelopStore";
import { useSettingsStore } from "../store/useSettingsStore";
import {
  useSortStore,
  writeWorkspaceSnapshot,
} from "../store/useSortStore";
import { isRecipeModified, type EditRecipe } from "../types/develop";
import type { SavedSessionData } from "../types/photo";

function formatClockHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function collectModifiedRecipes(
  recipes: Record<string, EditRecipe>,
): Record<string, EditRecipe> {
  const out: Record<string, EditRecipe> = {};
  for (const [path, recipe] of Object.entries(recipes)) {
    if (isRecipeModified(recipe)) {
      out[path] = recipe;
    }
  }
  return out;
}

export function useAutoSave(recursive: boolean) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const queue = useSortStore((s) => s.queue);
  const recipes = useDevelopStore((s) => s.recipes);

  const autoSaveEnabled = useSettingsStore((s) => s.autoSaveEnabled);
  const autoSaveIntervalMinutes = useSettingsStore(
    (s) => s.autoSaveIntervalMinutes,
  );

  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isDirtyRef = useRef(false);
  const recursiveRef = useRef(recursive);
  recursiveRef.current = recursive;
  const inflightSaveRef = useRef<Promise<boolean> | null>(null);

  const markClean = useCallback(() => {
    isDirtyRef.current = false;
  }, []);

  // Track dirty state whenever queue, slots, or develop recipes change
  useEffect(() => {
    let prevQueue = useSortStore.getState().queue;
    let prevSlots = useSortStore.getState().slots;
    let prevSource = useSortStore.getState().sourceDir;

    const unsubSort = useSortStore.subscribe((state) => {
      if (state.sourceDir !== prevSource) {
        prevSource = state.sourceDir;
        prevQueue = state.queue;
        prevSlots = state.slots;
        isDirtyRef.current = false;
        return;
      }
      if (state.queue !== prevQueue || state.slots !== prevSlots) {
        prevQueue = state.queue;
        prevSlots = state.slots;
        if (state.sourceDir) {
          isDirtyRef.current = true;
        }
      }
    });

    let prevRecipes = useDevelopStore.getState().recipes;
    const unsubDev = useDevelopStore.subscribe((state) => {
      if (state.recipes !== prevRecipes) {
        prevRecipes = state.recipes;
        if (useSortStore.getState().sourceDir) {
          isDirtyRef.current = true;
        }
      }
    });

    return () => {
      unsubSort();
      unsubDev();
    };
  }, []);

  const syncWorkspaceToLocalStorage = useCallback(() => {
    const sortState = useSortStore.getState();
    if (!sortState.sourceDir) return;
    writeWorkspaceSnapshot({
      sourceDir: sortState.sourceDir,
      recursive: recursiveRef.current,
      currentIndex: sortState.currentIndex,
      viewMode: sortState.viewMode,
      appTab: useDevelopStore.getState().appTab,
    });
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (inflightSaveRef.current) {
      return inflightSaveRef.current;
    }

    const sortState = useSortStore.getState();
    if (!sortState.sourceDir) return false;

    const targetDir = sortState.sourceDir;
    const modifiedRecipes = collectModifiedRecipes(
      useDevelopStore.getState().recipes,
    );

    const payload: SavedSessionData = {
      queue: sortState.queue,
      currentIndex: sortState.currentIndex,
      slots: sortState.slots,
      recipes: modifiedRecipes,
      savedAt: new Date().toISOString(),
    };

    const run = (async () => {
      setIsSaving(true);
      try {
        await saveSession(targetDir, JSON.stringify(payload));
        isDirtyRef.current = false;
        setLastSavedLabel(formatClockHHMM(new Date()));
        return true;
      } catch {
        return false;
      } finally {
        setIsSaving(false);
        inflightSaveRef.current = null;
      }
    })();

    inflightSaveRef.current = run;
    return run;
  }, []);

  // Reset indicator when folder changes
  useEffect(() => {
    setLastSavedLabel(null);
  }, [sourceDir]);

  // Periodic auto-save when enabled, folder is active, and dirty changes exist
  useEffect(() => {
    if (!autoSaveEnabled || !sourceDir) return;
    const queueCount = Object.keys(queue).length;
    const recipeCount = Object.keys(recipes).length;
    if (queueCount === 0 && recipeCount === 0 && !isDirtyRef.current) return;

    const intervalMs = Math.max(1, autoSaveIntervalMinutes) * 60 * 1000;
    const timer = window.setInterval(() => {
      if (!useSortStore.getState().sourceDir) return;
      if (isDirtyRef.current) {
        void saveNow();
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    autoSaveEnabled,
    autoSaveIntervalMinutes,
    sourceDir,
    queue,
    recipes,
    saveNow,
  ]);

  // Instant save before OS Sleep / Screen Off / WebView Suspend / Window Blur
  useEffect(() => {
    const flushIfNeeded = () => {
      syncWorkspaceToLocalStorage();
      if (!useSortStore.getState().sourceDir) return;
      if (!isDirtyRef.current) return;
      void saveNow();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushIfNeeded();
      }
    };

    const handlePageHide = () => {
      flushIfNeeded();
    };

    const handleWindowBlur = () => {
      flushIfNeeded();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [saveNow, syncWorkspaceToLocalStorage]);

  return {
    lastSavedLabel,
    isSaving,
    saveNow,
    markClean,
  };
}
