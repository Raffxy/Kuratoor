import { useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useDevelopStore } from "../store/useDevelopStore";
import { useSortStore } from "../store/useSortStore";
import { isRecipeModified } from "../types/develop";

interface UseSortHotkeysOptions {
  isModalOpen?: boolean;
  onOpenSettings?: () => void;
  onCloseModals?: () => void;
  onOpenCopyModal?: () => void;
  onPasteRecipe?: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function useSortHotkeys({
  isModalOpen = false,
  onOpenSettings,
  onCloseModals,
  onOpenCopyModal,
  onPasteRecipe,
}: UseSortHotkeysOptions = {}) {
  const nextPhoto = useSortStore((s) => s.nextPhoto);
  const prevPhoto = useSortStore((s) => s.prevPhoto);
  const setIndex = useSortStore((s) => s.setIndex);
  const stageCurrent = useSortStore((s) => s.stageCurrent);
  const unstageCurrent = useSortStore((s) => s.unstageCurrent);
  const stageBatch = useSortStore((s) => s.stageBatch);
  const unstageBatch = useSortStore((s) => s.unstageBatch);
  const zoomIn = useSortStore((s) => s.zoomIn);
  const zoomOut = useSortStore((s) => s.zoomOut);
  const resetZoom = useSortStore((s) => s.resetZoom);
  const setZoomLevel = useSortStore((s) => s.setZoomLevel);
  const toggleCompareMode = useSortStore((s) => s.toggleCompareMode);
  const toggleViewMode = useSortStore((s) => s.toggleViewMode);
  const selectAllVisible = useSortStore((s) => s.selectAllVisible);
  const clearSelection = useSortStore((s) => s.clearSelection);
  const slots = useSortStore((s) => s.slots);

  const toggleAppTab = useDevelopStore((s) => s.toggleAppTab);
  const toggleCropMode = useDevelopStore((s) => s.toggleCropMode);
  const setCropMode = useDevelopStore((s) => s.setCropMode);

  const options = {
    enabled: !isModalOpen,
    enableOnFormTags: false,
  };

  // Hold `\` for momentary Before/After peek, or quick-tap `\` (< 180ms) to toggle Split View
  useEffect(() => {
    if (isModalOpen) return;
    let downAt = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "\\" || e.repeat || isEditableElement(e.target)) return;
      if (useDevelopStore.getState().appTab !== "develop") return;
      downAt = performance.now();
      useDevelopStore.getState().setShowOriginal(true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "\\") return;
      const dev = useDevelopStore.getState();
      if (dev.appTab !== "develop") return;
      dev.setShowOriginal(false);
      if (downAt > 0 && performance.now() - downAt < 180) {
        dev.toggleSplitCompare();
      }
      downAt = 0;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [isModalOpen]);

  // Escape dismisses open modals, exits cropMode, or clears multi-select
  useHotkeys(
    "escape",
    () => {
      if (isModalOpen) {
        onCloseModals?.();
        return;
      }
      const dev = useDevelopStore.getState();
      if (dev.appTab === "develop" && dev.cropMode) {
        setCropMode(false);
        return;
      }
      if (useSortStore.getState().selectedPaths.length > 0) {
        clearSelection();
      }
    },
    { enableOnFormTags: false },
    [isModalOpen, onCloseModals, clearSelection, setCropMode],
  );

  // Ctrl+, opens Settings modal
  useHotkeys(
    "ctrl+comma",
    (event) => {
      event.preventDefault();
      onOpenSettings?.();
    },
    { enableOnFormTags: false },
    [onOpenSettings],
  );

  // D switches between Sortir and Develop tabs
  useHotkeys(
    "d",
    () => {
      toggleAppTab();
    },
    options,
    [toggleAppTab],
  );

  // C toggles Crop Mode in Develop tab
  useHotkeys(
    "c",
    () => {
      if (useDevelopStore.getState().appTab === "develop") {
        toggleCropMode();
      }
    },
    options,
    [toggleCropMode],
  );

  // Enter applies/closes Crop Mode in Develop tab
  useHotkeys(
    "enter",
    (event) => {
      const dev = useDevelopStore.getState();
      if (dev.appTab === "develop" && dev.cropMode) {
        event.preventDefault();
        setCropMode(false);
      }
    },
    options,
    [setCropMode],
  );

  // Ctrl+Shift+C opens Copy Edit dialog
  useHotkeys(
    "ctrl+shift+c",
    (event) => {
      if (useDevelopStore.getState().appTab !== "develop") return;
      event.preventDefault();
      onOpenCopyModal?.();
    },
    options,
    [onOpenCopyModal],
  );

  // Ctrl+Shift+V pastes Edit Recipe to active photo or selectedPaths
  useHotkeys(
    "ctrl+shift+v",
    (event) => {
      if (useDevelopStore.getState().appTab !== "develop") return;
      event.preventDefault();
      onPasteRecipe?.();
    },
    options,
    [onPasteRecipe],
  );

  const stepFilteredDevelop = (dir: 1 | -1) => {
    const { photos, currentIndex, queue } = useSortStore.getState();
    const { developFilter, recipes } = useDevelopStore.getState();
    if (developFilter === "all") {
      if (dir === 1) nextPhoto();
      else prevPhoto();
      return;
    }

    const matches = (path: string) => {
      if (developFilter === "slot1") {
        const d = queue[path];
        return d?.kind === "move" && d.slotId === 1;
      }
      return isRecipeModified(recipes[path]);
    };

    let idx = currentIndex + dir;
    while (idx >= 0 && idx < photos.length) {
      if (matches(photos[idx].path)) {
        setIndex(idx);
        return;
      }
      idx += dir;
    }
  };

  useHotkeys(
    "right",
    () => {
      if (useDevelopStore.getState().appTab === "develop") {
        stepFilteredDevelop(1);
      } else {
        nextPhoto();
      }
    },
    options,
    [nextPhoto, prevPhoto, setIndex],
  );

  useHotkeys(
    "left",
    () => {
      if (useDevelopStore.getState().appTab === "develop") {
        stepFilteredDevelop(-1);
      } else {
        prevPhoto();
      }
    },
    options,
    [nextPhoto, prevPhoto, setIndex],
  );

  useHotkeys(
    "1, 2, 3, 4, 5",
    (event) => {
      const slotNumber = Number(event.key);
      const slot = slots.find((s) => s.id === slotNumber);
      if (!slot || !slot.destDir) return;

      const decision = {
        kind: "move" as const,
        slotId: slot.id,
        destDir: slot.destDir,
      };
      const { viewMode, selectedPaths } = useSortStore.getState();
      const { appTab } = useDevelopStore.getState();
      if (appTab === "cull" && viewMode === "grid" && selectedPaths.length > 0) {
        stageBatch(selectedPaths, decision);
      } else {
        stageCurrent(decision);
      }
    },
    options,
    [slots, stageCurrent, stageBatch],
  );

  useHotkeys(
    "x, delete",
    () => {
      const { viewMode, selectedPaths } = useSortStore.getState();
      const { appTab } = useDevelopStore.getState();
      if (appTab === "cull" && viewMode === "grid" && selectedPaths.length > 0) {
        stageBatch(selectedPaths, { kind: "trash" });
      } else {
        stageCurrent({ kind: "trash" });
      }
    },
    options,
    [stageCurrent, stageBatch],
  );

  useHotkeys(
    "u, backspace",
    () => {
      const { viewMode, selectedPaths } = useSortStore.getState();
      const { appTab } = useDevelopStore.getState();
      if (appTab === "cull" && viewMode === "grid" && selectedPaths.length > 0) {
        unstageBatch(selectedPaths);
      } else {
        unstageCurrent();
      }
    },
    options,
    [unstageCurrent, unstageBatch],
  );

  useHotkeys(
    "equal, shift+equal, add",
    (event) => {
      event.preventDefault();
      zoomIn();
    },
    options,
    [zoomIn],
  );

  useHotkeys(
    "minus, subtract",
    (event) => {
      event.preventDefault();
      zoomOut();
    },
    options,
    [zoomOut],
  );

  useHotkeys(
    "0",
    () => {
      resetZoom();
    },
    options,
    [resetZoom],
  );

  useHotkeys(
    "space",
    (event) => {
      event.preventDefault();
      const { viewMode, zoomLevel } = useSortStore.getState();
      const { appTab } = useDevelopStore.getState();
      if (appTab === "cull" && viewMode !== "single") return;
      setZoomLevel(zoomLevel > 1 ? 1 : 2.5);
    },
    options,
    [setZoomLevel],
  );

  useHotkeys(
    "b",
    () => {
      if (useDevelopStore.getState().appTab === "cull") {
        toggleCompareMode();
      }
    },
    options,
    [toggleCompareMode],
  );

  useHotkeys(
    "g",
    () => {
      const dev = useDevelopStore.getState();
      if (dev.appTab === "develop") {
        dev.setAppTab("cull");
        useSortStore.getState().setViewMode("grid");
      } else {
        toggleViewMode();
      }
    },
    options,
    [toggleViewMode],
  );

  useHotkeys(
    "ctrl+a",
    (event) => {
      const { appTab } = useDevelopStore.getState();
      const { viewMode, photos, filterMode, queue, onlyBurstMode, burstMap } =
        useSortStore.getState();
      if (appTab !== "cull" || viewMode !== "grid") return;
      event.preventDefault();

      const visiblePaths = photos
        .filter((p) => {
          if (onlyBurstMode && !(p.path in burstMap)) return false;
          if (filterMode === "pending") return p.path in queue;
          if (filterMode === "unsorted") return !(p.path in queue);
          return true;
        })
        .map((p) => p.path);
      selectAllVisible(visiblePaths);
    },
    options,
    [selectAllVisible],
  );

  useHotkeys(
    "ctrl+z",
    (event) => {
      event.preventDefault();
      if (useDevelopStore.getState().appTab === "develop") {
        useDevelopStore.temporal.getState().undo();
      } else {
        useSortStore.temporal.getState().undo();
      }
    },
    options,
    [],
  );

  useHotkeys(
    "ctrl+y",
    (event) => {
      event.preventDefault();
      if (useDevelopStore.getState().appTab === "develop") {
        useDevelopStore.temporal.getState().redo();
      } else {
        useSortStore.temporal.getState().redo();
      }
    },
    options,
    [],
  );
}
