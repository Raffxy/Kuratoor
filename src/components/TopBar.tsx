import {
  Check,
  ClipboardPaste,
  Columns2,
  Copy,
  Download,
  FolderOpen,
  Layers,
  LayoutGrid,
  Loader2,
  Play,
  Redo2,
  Settings,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { detectBursts, listenBurstProgress } from "../lib/tauriApi";
import { useDevelopStore } from "../store/useDevelopStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { useSortStore } from "../store/useSortStore";
import { isRecipeModified, type DevelopFilter } from "../types/develop";
import type { FilterMode } from "../types/photo";

interface TopBarProps {
  recursive: boolean;
  onRecursiveChange: (value: boolean) => void;
  onOpenFolder: () => void;
  onCloseFolder: () => void;
  isScanning: boolean;
  scanError: string | null;
  onOpenSyncModal: () => void;
  onOpenSettings: () => void;
  onOpenCopyModal: () => void;
  onPasteRecipe: () => void;
  onOpenExportModal: () => void;
  lastSavedLabel: string | null;
}

const FILTER_OPTIONS: { value: FilterMode; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "unsorted", label: "Belum Disortir" },
  { value: "pending", label: "Tertanda" },
];

const DEVELOP_FILTER_OPTIONS: { value: DevelopFilter; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "slot1", label: "Slot 1" },
  { value: "edited", label: "Teredit" },
];

function getFolderName(path: string | null): string {
  if (!path) return "Belum ada folder";
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function TopBar({
  recursive,
  onRecursiveChange,
  onOpenFolder,
  onCloseFolder,
  isScanning,
  scanError,
  onOpenSyncModal,
  onOpenSettings,
  onOpenCopyModal,
  onPasteRecipe,
  onOpenExportModal,
  lastSavedLabel,
}: TopBarProps) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const filterMode = useSortStore((s) => s.filterMode);
  const setFilterMode = useSortStore((s) => s.setFilterMode);
  const setIndex = useSortStore((s) => s.setIndex);
  const compareMode = useSortStore((s) => s.compareMode);
  const toggleCompareMode = useSortStore((s) => s.toggleCompareMode);
  const viewMode = useSortStore((s) => s.viewMode);
  const toggleViewMode = useSortStore((s) => s.toggleViewMode);
  const queue = useSortStore((s) => s.queue);
  const burstGroups = useSortStore((s) => s.burstGroups);
  const burstMap = useSortStore((s) => s.burstMap);
  const onlyBurstMode = useSortStore((s) => s.onlyBurstMode);
  const setBurstGroups = useSortStore((s) => s.setBurstGroups);
  const clearBurstGroups = useSortStore((s) => s.clearBurstGroups);
  const toggleOnlyBurstMode = useSortStore((s) => s.toggleOnlyBurstMode);

  const appTab = useDevelopStore((s) => s.appTab);
  const setAppTab = useDevelopStore((s) => s.setAppTab);
  const developFilter = useDevelopStore((s) => s.developFilter);
  const setDevelopFilter = useDevelopStore((s) => s.setDevelopFilter);
  const recipes = useDevelopStore((s) => s.recipes);
  const clipboardRecipe = useDevelopStore((s) => s.clipboardRecipe);
  const splitCompare = useDevelopStore((s) => s.splitCompare);
  const toggleSplitCompare = useDevelopStore((s) => s.toggleSplitCompare);

  const burstMaxGapSeconds = useSettingsStore((s) => s.burstMaxGapSeconds);
  const burstSimilarityThreshold = useSettingsStore(
    (s) => s.burstSimilarityThreshold,
  );

  const canUndoSort = useStore(
    useSortStore.temporal,
    (s) => s.pastStates.length > 0,
  );
  const canRedoSort = useStore(
    useSortStore.temporal,
    (s) => s.futureStates.length > 0,
  );
  const canUndoDev = useStore(
    useDevelopStore.temporal,
    (s) => s.pastStates.length > 0,
  );
  const canRedoDev = useStore(
    useDevelopStore.temporal,
    (s) => s.futureStates.length > 0,
  );

  const canUndo = appTab === "develop" ? canUndoDev : canUndoSort;
  const canRedo = appTab === "develop" ? canRedoDev : canRedoSort;

  const [isDetectingBurst, setIsDetectingBurst] = useState(false);
  const [burstProgressPct, setBurstProgressPct] = useState(0);
  const [noBurstFoundNotice, setNoBurstFoundNotice] = useState(false);

  useEffect(() => {
    setNoBurstFoundNotice(false);
  }, [sourceDir]);

  useEffect(() => {
    if (!noBurstFoundNotice) return;
    const timer = window.setTimeout(() => setNoBurstFoundNotice(false), 3000);
    return () => window.clearTimeout(timer);
  }, [noBurstFoundNotice]);

  const queuedCount = useMemo(() => Object.keys(queue).length, [queue]);
  const editedCount = useMemo(
    () => Object.values(recipes).filter((r) => isRecipeModified(r)).length,
    [recipes],
  );

  const handleSelectFilter = (nextMode: FilterMode) => {
    setFilterMode(nextMode);
    if (photos.length === 0) return;

    const matchesFilter = (path: string) => {
      if (onlyBurstMode && !(path in burstMap)) return false;
      if (nextMode === "pending") return path in queue;
      if (nextMode === "unsorted") return !(path in queue);
      return true;
    };

    const currentPhoto = photos[currentIndex];
    if (!currentPhoto || !matchesFilter(currentPhoto.path)) {
      const firstMatchIdx = photos.findIndex((p) => matchesFilter(p.path));
      if (firstMatchIdx !== -1) {
        setIndex(firstMatchIdx);
      }
    }
  };

  const handleSelectDevelopFilter = (nextFilter: DevelopFilter) => {
    setDevelopFilter(nextFilter);
    if (photos.length === 0 || nextFilter === "all") return;

    const matches = (path: string) => {
      if (nextFilter === "slot1") {
        const d = queue[path];
        return d?.kind === "move" && d.slotId === 1;
      }
      return isRecipeModified(recipes[path]);
    };

    const currentPhoto = photos[currentIndex];
    if (!currentPhoto || !matches(currentPhoto.path)) {
      const firstIdx = photos.findIndex((p) => matches(p.path));
      if (firstIdx !== -1) setIndex(firstIdx);
    }
  };

  const handleDetectBursts = async () => {
    if (isDetectingBurst || photos.length < 2) return;
    setIsDetectingBurst(true);
    setBurstProgressPct(0);
    setNoBurstFoundNotice(false);

    const unlisten = await listenBurstProgress((payload) => {
      if (payload.total > 0) {
        setBurstProgressPct(
          Math.round((payload.current / payload.total) * 100),
        );
      }
    });

    try {
      const paths = photos.map((p) => p.path);
      const groups = await detectBursts(
        paths,
        burstMaxGapSeconds,
        burstSimilarityThreshold,
      );
      setBurstGroups(groups);
      if (groups.length === 0) {
        setNoBurstFoundNotice(true);
      }
    } finally {
      unlisten();
      setIsDetectingBurst(false);
    }
  };

  const handleToggleOnlyBurst = () => {
    const nextOnlyBurst = !onlyBurstMode;
    toggleOnlyBurstMode();
    if (nextOnlyBurst && photos.length > 0) {
      const currentPhoto = photos[currentIndex];
      if (!currentPhoto || !(currentPhoto.path in burstMap)) {
        const firstBurstIdx = photos.findIndex((p) => p.path in burstMap);
        if (firstBurstIdx !== -1) {
          setIndex(firstBurstIdx);
        }
      }
    }
  };

  const handleUndo = () => {
    if (appTab === "develop") {
      useDevelopStore.temporal.getState().undo();
    } else {
      useSortStore.temporal.getState().undo();
    }
  };

  const handleRedo = () => {
    if (appTab === "develop") {
      useDevelopStore.temporal.getState().redo();
    } else {
      useSortStore.temporal.getState().redo();
    }
  };

  const folderLabel = getFolderName(sourceDir);
  const progressText =
    photos.length > 0
      ? `${currentIndex + 1} / ${photos.length}`
      : "0 / 0";

  return (
    <header
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
        color: "var(--text-primary)",
      }}
      className="h-14 shrink-0 border-b px-3.5 flex items-center justify-between gap-2 select-none"
    >
      {/* Left: Open folder, recursive toggle, active folder info, Mode Switcher */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenFolder}
          disabled={isScanning}
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium disabled:opacity-50 transition-colors cursor-pointer shrink-0 hover:opacity-90"
        >
          {isScanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
          ) : (
            <FolderOpen className="w-3.5 h-3.5 opacity-80" />
          )}
          <span>{isScanning ? "Memindai..." : "Buka Folder"}</span>
        </button>

        {appTab === "cull" && (
          <label
            style={{ color: "var(--text-muted)" }}
            className="hidden lg:inline-flex items-center gap-1 text-xs cursor-pointer shrink-0 hover:opacity-90"
          >
            <input
              type="checkbox"
              checked={recursive}
              onChange={(e) => onRecursiveChange(e.target.checked)}
              className="rounded border-neutral-600 accent-emerald-500 cursor-pointer"
            />
            <span>Subfolder</span>
          </label>
        )}

        <div className="flex items-center gap-1.5 min-w-0">
          <span
            title={sourceDir ?? undefined}
            className="text-xs font-medium truncate max-w-[110px]"
          >
            {folderLabel}
          </span>
          {sourceDir && (
            <button
              type="button"
              onClick={onCloseFolder}
              disabled={isScanning}
              title="Tutup folder aktif"
              style={{ color: "var(--text-muted)" }}
              className="p-0.5 rounded hover:bg-black/15 hover:text-red-400 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <span
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
              color: "var(--text-muted)",
            }}
            className="text-xs font-mono border px-1.5 py-0.5 rounded shrink-0"
          >
            {progressText}
          </span>
          {lastSavedLabel && (
            <span
              title="Draf sesi tersimpan otomatis"
              className="hidden 2xl:inline-flex items-center gap-1 text-[11px] text-emerald-500 shrink-0"
            >
              <Check className="w-3 h-3" />
              <span>{lastSavedLabel}</span>
            </span>
          )}
          {scanError && (
            <span
              title={scanError}
              className="text-xs text-red-400 truncate max-w-[130px]"
            >
              {scanError}
            </span>
          )}
        </div>

        <div
          style={{ backgroundColor: "var(--border-color)" }}
          className="h-4 w-px mx-0.5 shrink-0"
        />

        {/* Segmented Tab Switcher: Sortir | Develop (D) */}
        <div
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-strong)",
          }}
          className="inline-flex items-center border rounded-lg p-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => setAppTab("cull")}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              appTab === "cull"
                ? "bg-emerald-500 text-neutral-950 shadow-xs"
                : "opacity-70 hover:opacity-100"
            }`}
          >
            Sortir
          </button>
          <button
            type="button"
            onClick={() => setAppTab("develop")}
            title="Pindah ke Tab Develop (D)"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              appTab === "develop"
                ? "bg-purple-500 text-white shadow-xs"
                : "opacity-70 hover:opacity-100"
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Develop</span>
            <kbd className="text-[9.5px] font-mono px-1 rounded bg-black/20">
              D
            </kbd>
          </button>
        </div>
      </div>

      {/* Center: Mode-specific toolbar */}
      {appTab === "cull" ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center border rounded-md p-0.5"
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = filterMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectFilter(opt.value)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                        }
                      : { color: "var(--text-muted)" }
                  }
                  className="px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer"
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {burstGroups.length > 0 && !isDetectingBurst ? (
            <div
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-color)",
              }}
              className="inline-flex items-center gap-1 border rounded-md p-0.5 pl-2"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-400 pr-1">
                <Layers className="w-3.5 h-3.5" />
                <span>{burstGroups.length} Burst</span>
              </span>

              <button
                type="button"
                onClick={handleToggleOnlyBurst}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  onlyBurstMode
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                    : "hover:bg-black/15 opacity-80 hover:opacity-100"
                }`}
              >
                Hanya Burst
              </button>

              <button
                type="button"
                onClick={clearBurstGroups}
                title="Reset hasil deteksi burst"
                style={{ color: "var(--text-muted)" }}
                className="p-1 rounded hover:bg-black/15 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleDetectBursts()}
              disabled={photos.length < 2 || isScanning || isDetectingBurst}
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-color)",
                color: isDetectingBurst
                  ? "#22d3ee"
                  : noBurstFoundNotice
                    ? "var(--text-primary)"
                    : "var(--text-muted)",
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium disabled:opacity-40 transition-colors cursor-pointer"
            >
              {isDetectingBurst ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  <span className="font-mono">Burst {burstProgressPct}%</span>
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    {noBurstFoundNotice ? "0 Burst" : "Deteksi Burst"}
                  </span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleViewMode}
            title="Toggle Mode Grid (G)"
            style={
              viewMode === "grid"
                ? undefined
                : {
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-muted)",
                  }
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              viewMode === "grid"
                ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-500"
                : ""
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Grid</span>
          </button>

          <button
            type="button"
            onClick={toggleCompareMode}
            title="Mode Bandingkan Side-by-Side (B)"
            style={
              compareMode
                ? undefined
                : {
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-muted)",
                  }
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              compareMode
                ? "bg-sky-500/15 border-sky-500/50 text-sky-400"
                : ""
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Bandingkan</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 shrink-0">
          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center border rounded-md p-0.5"
          >
            {DEVELOP_FILTER_OPTIONS.map((opt) => {
              const active = developFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectDevelopFilter(opt.value)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                        }
                      : { color: "var(--text-muted)" }
                  }
                  className="px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer"
                >
                  {opt.label}
                  {opt.value === "edited" && editedCount > 0
                    ? ` (${editedCount})`
                    : ""}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={toggleSplitCompare}
            title="Split Before/After (Tap \ atau tahan \ untuk intip foto asli)"
            style={
              splitCompare
                ? undefined
                : {
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-muted)",
                  }
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              splitCompare
                ? "bg-purple-500/20 border-purple-500/50 text-purple-300"
                : ""
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            <span>Before / After</span>
            <kbd className="text-[10px] font-mono px-1 rounded bg-black/20">
              \
            </kbd>
          </button>

          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center border rounded-md p-0.5"
          >
            <button
              type="button"
              disabled={photos.length === 0}
              onClick={onOpenCopyModal}
              title="Salin Pengaturan Edit (Ctrl+Shift+C)"
              style={{ color: "var(--text-secondary)" }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium hover:bg-black/15 disabled:opacity-40 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              disabled={photos.length === 0 || !clipboardRecipe}
              onClick={onPasteRecipe}
              title="Tempel Pengaturan Edit (Ctrl+Shift+V)"
              style={{ color: "var(--text-secondary)" }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium hover:bg-black/15 disabled:opacity-40 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste</span>
            </button>
          </div>
        </div>
      )}

      {/* Right: Undo/Redo, Settings & Primary Action (Apply Sort OR Export) */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-color)",
          }}
          className="inline-flex items-center border rounded-md p-0.5"
        >
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded hover:bg-black/15 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="p-1.5 rounded hover:bg-black/15 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Pengaturan (Ctrl+,)"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-color)",
            color: "var(--text-secondary)",
          }}
          className="p-1.5 rounded-md border hover:opacity-90 transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>

        {appTab === "cull" ? (
          <button
            type="button"
            onClick={onOpenSyncModal}
            disabled={queuedCount === 0}
            style={
              queuedCount > 0
                ? undefined
                : {
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-muted)",
                  }
            }
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
              queuedCount > 0
                ? "bg-emerald-500 hover:bg-emerald-400 text-neutral-950 shadow-sm shadow-emerald-500/20 cursor-pointer"
                : "border cursor-not-allowed"
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Terapkan ({queuedCount})</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenExportModal}
            disabled={photos.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-xs font-semibold shadow-sm shadow-emerald-500/20 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        )}
      </div>
    </header>
  );
}
