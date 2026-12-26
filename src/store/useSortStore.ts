import { temporal } from "zundo";
import { create } from "zustand";
import type { AppTab } from "../types/develop";
import type {
  BurstGroup,
  BurstPhotoMeta,
  FilterMode,
  PhotoItem,
  SavedSessionData,
  SlotConfig,
  StagedDecision,
  ViewMode,
} from "../types/photo";
import { useSettingsStore } from "./useSettingsStore";

const SLOTS_STORAGE_KEY = "kuratoor:slots:v1";
export const ACTIVE_WORKSPACE_KEY = "kuratoor-active-workspace";

export interface ActiveWorkspaceSnapshot {
  sourceDir: string;
  recursive: boolean;
  currentIndex: number;
  viewMode: ViewMode;
  appTab: AppTab;
  updatedAt: number;
}

export function readWorkspaceSnapshot(): ActiveWorkspaceSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveWorkspaceSnapshot>;
    if (
      !parsed ||
      typeof parsed.sourceDir !== "string" ||
      !parsed.sourceDir.trim()
    ) {
      return null;
    }
    return {
      sourceDir: parsed.sourceDir,
      recursive: Boolean(parsed.recursive),
      currentIndex:
        typeof parsed.currentIndex === "number" && parsed.currentIndex >= 0
          ? Math.floor(parsed.currentIndex)
          : 0,
      viewMode: parsed.viewMode === "grid" ? "grid" : "single",
      appTab: parsed.appTab === "develop" ? "develop" : "cull",
      updatedAt:
        typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeWorkspaceSnapshot(
  snapshot: Omit<ActiveWorkspaceSnapshot, "updatedAt">,
): void {
  if (typeof window === "undefined" || !snapshot.sourceDir) return;
  try {
    const payload: ActiveWorkspaceSnapshot = {
      ...snapshot,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(ACTIVE_WORKSPACE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearWorkspaceSnapshot(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface DefaultSlotTemplate {
  id: number;
  key: string;
  name: string;
  color: string;
  folderName: string;
}

const DEFAULT_SLOT_TEMPLATES: DefaultSlotTemplate[] = [
  {
    id: 1,
    key: "1",
    name: "Terpilih",
    color: "#10b981",
    folderName: "01_Terpilih",
  },
  {
    id: 2,
    key: "2",
    name: "Edit",
    color: "#3b82f6",
    folderName: "02_Edit",
  },
  {
    id: 3,
    key: "3",
    name: "Arsip",
    color: "#f59e0b",
    folderName: "03_Arsip",
  },
  {
    id: 4,
    key: "4",
    name: "Referensi",
    color: "#a855f7",
    folderName: "04_Referensi",
  },
  {
    id: 5,
    key: "5",
    name: "Lainnya",
    color: "#ec4899",
    folderName: "05_Lainnya",
  },
];

function joinPath(baseDir: string, subFolder: string): string {
  if (!baseDir) return subFolder;
  const separator = baseDir.includes("\\") ? "\\" : "/";
  const trimmed = baseDir.replace(/[\\/]+$/, "");
  return `${trimmed}${separator}${subFolder}`;
}

function buildDefaultSlots(sourceDir: string | null): SlotConfig[] {
  return DEFAULT_SLOT_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    key: tpl.key,
    name: tpl.name,
    color: tpl.color,
    destDir: sourceDir ? joinPath(sourceDir, tpl.folderName) : "",
  }));
}

function loadStoredSlots(): SlotConfig[] {
  if (typeof window === "undefined") {
    return buildDefaultSlots(null);
  }
  try {
    const raw = window.localStorage.getItem(SLOTS_STORAGE_KEY);
    if (!raw) return buildDefaultSlots(null);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 5) {
      return buildDefaultSlots(null);
    }
    return parsed.map((item, idx) => {
      const tpl = DEFAULT_SLOT_TEMPLATES[idx];
      const record = item as Partial<SlotConfig>;
      return {
        id: typeof record.id === "number" ? record.id : tpl.id,
        key: typeof record.key === "string" ? record.key : tpl.key,
        name: typeof record.name === "string" && record.name.trim() ? record.name : tpl.name,
        color: typeof record.color === "string" && record.color ? record.color : tpl.color,
        destDir: typeof record.destDir === "string" ? record.destDir : "",
      };
    });
  } catch {
    return buildDefaultSlots(null);
  }
}

function saveSlots(slots: SlotConfig[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(slots));
  } catch {
    // Ignore storage quota errors
  }
}

function isDefaultSubfolderOf(destDir: string, prevSourceDir: string | null, folderName: string): boolean {
  if (!destDir) return true;
  if (!prevSourceDir) return false;
  return destDir === joinPath(prevSourceDir, folderName);
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5.0;

function clampZoom(level: number): number {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));
  return Math.round(clamped * 100) / 100;
}

function buildBurstMap(groups: BurstGroup[]): Record<string, BurstPhotoMeta> {
  const map: Record<string, BurstPhotoMeta> = {};
  for (const group of groups) {
    const totalInGroup = group.paths.length;
    group.paths.forEach((path, idx) => {
      map[path] = {
        groupId: group.groupId,
        indexInGroup: idx + 1,
        totalInGroup,
        isBestShot: group.bestShotPath === path,
      };
    });
  }
  return map;
}

export interface SortState {
  sourceDir: string | null;
  photos: PhotoItem[];
  currentIndex: number;
  compareMode: boolean;
  viewMode: ViewMode;
  zoomLevel: number;
  filterMode: FilterMode;
  slots: SlotConfig[];
  queue: Record<string, StagedDecision>;
  selectedPaths: string[];
  lastSelectedIndex: number | null;
  burstGroups: BurstGroup[];
  burstMap: Record<string, BurstPhotoMeta>;
  onlyBurstMode: boolean;

  loadFolder: (sourceDir: string, photos: PhotoItem[]) => void;
  closeFolder: () => void;
  restoreSession: (session: SavedSessionData) => void;
  stageCurrent: (decision: StagedDecision) => void;
  unstageCurrent: () => void;
  stageBatch: (paths: string[], decision: StagedDecision) => void;
  unstageBatch: (paths: string[]) => void;
  setIndex: (index: number) => void;
  nextPhoto: () => void;
  prevPhoto: () => void;
  toggleCompareMode: () => void;
  toggleViewMode: () => void;
  setViewMode: (mode: ViewMode) => void;
  selectPhoto: (index: number, mode: "single" | "toggle" | "range") => void;
  selectAllVisible: (paths: string[]) => void;
  setSelectedPaths: (paths: string[]) => void;
  clearSelection: () => void;
  setZoomLevel: (level: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setFilterMode: (mode: FilterMode) => void;
  setBurstGroups: (groups: BurstGroup[]) => void;
  clearBurstGroups: () => void;
  setOnlyBurstMode: (enabled: boolean) => void;
  toggleOnlyBurstMode: () => void;
  updateSlot: (slotId: number, patch: Partial<Omit<SlotConfig, "id" | "key">>) => void;
  clearProcessed: (succeededPaths: string[]) => void;
}

export const useSortStore = create<SortState>()(
  temporal(
    (set, get) => ({
      sourceDir: null,
      photos: [],
      currentIndex: 0,
      compareMode: false,
      viewMode: "single",
      zoomLevel: 1,
      filterMode: "all",
      slots: loadStoredSlots(),
      queue: {},
      selectedPaths: [],
      lastSelectedIndex: null,
      burstGroups: [],
      burstMap: {},
      onlyBurstMode: false,

      loadFolder: (sourceDir, photos) => {
        const prevSourceDir = get().sourceDir;
        const nextSlots = get().slots.map((slot, idx) => {
          const tpl = DEFAULT_SLOT_TEMPLATES[idx];
          if (isDefaultSubfolderOf(slot.destDir, prevSourceDir, tpl.folderName)) {
            return {
              ...slot,
              destDir: joinPath(sourceDir, tpl.folderName),
            };
          }
          return slot;
        });
        saveSlots(nextSlots);

        set({
          sourceDir,
          photos,
          currentIndex: 0,
          zoomLevel: 1,
          slots: nextSlots,
          queue: {},
          selectedPaths: [],
          lastSelectedIndex: null,
          burstGroups: [],
          burstMap: {},
          onlyBurstMode: false,
        });
      },

      closeFolder: () => {
        clearWorkspaceSnapshot();
        set({
          sourceDir: null,
          photos: [],
          currentIndex: 0,
          compareMode: false,
          viewMode: "single",
          zoomLevel: 1,
          filterMode: "all",
          queue: {},
          selectedPaths: [],
          lastSelectedIndex: null,
          burstGroups: [],
          burstMap: {},
          onlyBurstMode: false,
        });
      },

      restoreSession: (session) => {
        const { photos } = get();
        const validPaths = new Set(photos.map((p) => p.path));
        const filteredQueue: Record<string, StagedDecision> = {};
        for (const [path, decision] of Object.entries(session.queue)) {
          if (validPaths.has(path)) {
            filteredQueue[path] = decision;
          }
        }

        const clampedIndex =
          photos.length === 0
            ? 0
            : Math.max(0, Math.min(session.currentIndex, photos.length - 1));

        const nextSlots =
          Array.isArray(session.slots) && session.slots.length === 5
            ? session.slots
            : get().slots;
        saveSlots(nextSlots);

        set({
          queue: filteredQueue,
          currentIndex: clampedIndex,
          slots: nextSlots,
          zoomLevel: 1,
          selectedPaths: [],
          lastSelectedIndex: null,
        });
      },

      stageCurrent: (decision) => {
        const { photos, currentIndex, queue } = get();
        const activePhoto = photos[currentIndex];
        if (!activePhoto) return;

        const shouldAutoAdvance = useSettingsStore.getState().autoAdvance;
        const nextIndex =
          shouldAutoAdvance && photos.length > 0
            ? Math.min(currentIndex + 1, photos.length - 1)
            : currentIndex;

        set({
          queue: {
            ...queue,
            [activePhoto.path]: decision,
          },
          currentIndex: nextIndex,
          zoomLevel: nextIndex !== currentIndex ? 1 : get().zoomLevel,
        });
      },

      unstageCurrent: () => {
        const { photos, currentIndex, queue } = get();
        const activePhoto = photos[currentIndex];
        if (!activePhoto || !(activePhoto.path in queue)) return;

        const nextQueue = { ...queue };
        delete nextQueue[activePhoto.path];
        set({ queue: nextQueue });
      },

      stageBatch: (paths, decision) => {
        if (paths.length === 0) return;
        const nextQueue = { ...get().queue };
        for (const path of paths) {
          nextQueue[path] = decision;
        }
        set({ queue: nextQueue });
      },

      unstageBatch: (paths) => {
        if (paths.length === 0) return;
        const prevQueue = get().queue;
        let changed = false;
        const nextQueue = { ...prevQueue };
        for (const path of paths) {
          if (path in nextQueue) {
            delete nextQueue[path];
            changed = true;
          }
        }
        if (changed) {
          set({ queue: nextQueue });
        }
      },

      setIndex: (index) => {
        const { photos } = get();
        if (photos.length === 0) {
          set({ currentIndex: 0, zoomLevel: 1 });
          return;
        }
        const clamped = Math.max(0, Math.min(index, photos.length - 1));
        set({ currentIndex: clamped, zoomLevel: 1 });
      },

      nextPhoto: () => {
        const { photos, currentIndex } = get();
        if (photos.length === 0) return;
        const nextIndex = Math.min(currentIndex + 1, photos.length - 1);
        if (nextIndex !== currentIndex) {
          set({ currentIndex: nextIndex, zoomLevel: 1 });
        }
      },

      prevPhoto: () => {
        const { photos, currentIndex } = get();
        if (photos.length === 0) return;
        const prevIndex = Math.max(currentIndex - 1, 0);
        if (prevIndex !== currentIndex) {
          set({ currentIndex: prevIndex, zoomLevel: 1 });
        }
      },

      toggleCompareMode: () => {
        set((state) => ({
          compareMode: !state.compareMode,
          viewMode: !state.compareMode ? "single" : state.viewMode,
        }));
      },

      toggleViewMode: () => {
        set((state) => ({
          viewMode: state.viewMode === "single" ? "grid" : "single",
        }));
      },

      setViewMode: (viewMode) => {
        set({ viewMode });
      },

      selectPhoto: (index, mode) => {
        const { photos, selectedPaths, lastSelectedIndex } = get();
        const photo = photos[index];
        if (!photo) return;

        if (mode === "single") {
          set({
            selectedPaths: [photo.path],
            lastSelectedIndex: index,
            currentIndex: index,
          });
          return;
        }

        if (mode === "toggle") {
          const exists = selectedPaths.includes(photo.path);
          const nextSelected = exists
            ? selectedPaths.filter((p) => p !== photo.path)
            : [...selectedPaths, photo.path];
          set({
            selectedPaths: nextSelected,
            lastSelectedIndex: index,
            currentIndex: index,
          });
          return;
        }

        // range selection
        const anchor = lastSelectedIndex ?? index;
        const start = Math.min(anchor, index);
        const end = Math.max(anchor, index);
        const rangePaths: string[] = [];
        for (let i = start; i <= end; i++) {
          const item = photos[i];
          if (item) rangePaths.push(item.path);
        }
        const merged = Array.from(new Set([...selectedPaths, ...rangePaths]));
        set({
          selectedPaths: merged,
          currentIndex: index,
        });
      },

      selectAllVisible: (paths) => {
        set({ selectedPaths: [...paths] });
      },

      setSelectedPaths: (paths) => {
        set({ selectedPaths: paths });
      },

      clearSelection: () => {
        set({ selectedPaths: [], lastSelectedIndex: null });
      },

      setZoomLevel: (level) => {
        set({ zoomLevel: clampZoom(level) });
      },

      zoomIn: () => {
        const step = useSettingsStore.getState().zoomStep;
        set((state) => ({ zoomLevel: clampZoom(state.zoomLevel + step) }));
      },

      zoomOut: () => {
        const step = useSettingsStore.getState().zoomStep;
        set((state) => ({ zoomLevel: clampZoom(state.zoomLevel - step) }));
      },

      resetZoom: () => {
        set({ zoomLevel: 1 });
      },

      setFilterMode: (filterMode) => {
        set({ filterMode });
      },

      setBurstGroups: (groups) => {
        set({
          burstGroups: groups,
          burstMap: buildBurstMap(groups),
          onlyBurstMode: groups.length === 0 ? false : get().onlyBurstMode,
        });
      },

      clearBurstGroups: () => {
        set({
          burstGroups: [],
          burstMap: {},
          onlyBurstMode: false,
        });
      },

      setOnlyBurstMode: (onlyBurstMode) => {
        set({ onlyBurstMode });
      },

      toggleOnlyBurstMode: () => {
        set((state) => ({ onlyBurstMode: !state.onlyBurstMode }));
      },

      updateSlot: (slotId, patch) => {
        const nextSlots = get().slots.map((slot) =>
          slot.id === slotId ? { ...slot, ...patch } : slot,
        );
        saveSlots(nextSlots);
        set({ slots: nextSlots });
      },

      clearProcessed: (succeededPaths) => {
        if (succeededPaths.length === 0) return;
        const processedSet = new Set(succeededPaths);
        const { photos, queue, currentIndex, selectedPaths, burstGroups, onlyBurstMode } =
          get();

        const remainingPhotos = photos.filter((p) => !processedSet.has(p.path));
        const nextQueue: Record<string, StagedDecision> = {};
        for (const [path, decision] of Object.entries(queue)) {
          if (!processedSet.has(path)) {
            nextQueue[path] = decision;
          }
        }
        const nextSelected = selectedPaths.filter((p) => !processedSet.has(p));

        const nextBurstGroups: BurstGroup[] = burstGroups
          .map((group) => {
            const remainingGroupPaths = group.paths.filter(
              (p) => !processedSet.has(p),
            );
            const nextScores: Record<string, number> = {};
            let bestShotPath: string | null = null;
            let bestScore = -Infinity;
            for (const p of remainingGroupPaths) {
              const s = group.scores[p] ?? 0;
              nextScores[p] = s;
              if (s > bestScore) {
                bestScore = s;
                bestShotPath = p;
              }
            }
            return {
              groupId: group.groupId,
              paths: remainingGroupPaths,
              bestShotPath,
              scores: nextScores,
            };
          })
          .filter((group) => group.paths.length >= 2);

        const nextIndex =
          remainingPhotos.length === 0
            ? 0
            : Math.min(currentIndex, remainingPhotos.length - 1);

        set({
          photos: remainingPhotos,
          queue: nextQueue,
          selectedPaths: nextSelected,
          burstGroups: nextBurstGroups,
          burstMap: buildBurstMap(nextBurstGroups),
          onlyBurstMode: nextBurstGroups.length === 0 ? false : onlyBurstMode,
          currentIndex: nextIndex,
          zoomLevel: 1,
        });
      },
    }),
    {
      partialize: (state) => ({
        queue: state.queue,
        currentIndex: state.currentIndex,
      }),
    },
  ),
);
