import { CheckCircle2, RotateCcw, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import { Filmstrip } from "./components/Filmstrip";
import { GridView } from "./components/GridView";
import { PhotoCanvas } from "./components/PhotoCanvas";
import { SettingsModal } from "./components/SettingsModal";
import { ShortcutSidebar } from "./components/ShortcutSidebar";
import { SyncModal } from "./components/SyncModal";
import { TopBar } from "./components/TopBar";
import { CopyRecipeModal } from "./components/develop/CopyRecipeModal";
import { DevelopWorkspace } from "./components/develop/DevelopWorkspace";
import { ExportModal } from "./components/develop/ExportModal";
import { useAutoSave } from "./hooks/useAutoSave";
import { useSortHotkeys } from "./hooks/useSortHotkeys";
import {
  deleteSession,
  loadSession,
  pickFolder,
  scanPhotos,
} from "./lib/tauriApi";
import { useDevelopStore } from "./store/useDevelopStore";
import {
  applyThemeToDocument,
  useSettingsStore,
} from "./store/useSettingsStore";
import {
  clearWorkspaceSnapshot,
  readWorkspaceSnapshot,
  useSortStore,
  writeWorkspaceSnapshot,
} from "./store/useSortStore";
import type { SavedSessionData } from "./types/photo";

function formatSessionTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function App() {
  const loadFolder = useSortStore((s) => s.loadFolder);
  const closeFolder = useSortStore((s) => s.closeFolder);
  const restoreSession = useSortStore((s) => s.restoreSession);
  const setIndex = useSortStore((s) => s.setIndex);
  const setViewMode = useSortStore((s) => s.setViewMode);
  const viewMode = useSortStore((s) => s.viewMode);
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const selectedPaths = useSortStore((s) => s.selectedPaths);

  const appTab = useDevelopStore((s) => s.appTab);
  const setAppTab = useDevelopStore((s) => s.setAppTab);
  const clipboardRecipe = useDevelopStore((s) => s.clipboardRecipe);
  const updateRecipe = useDevelopStore((s) => s.updateRecipe);
  const applyRecipeToMany = useDevelopStore((s) => s.applyRecipeToMany);
  const loadRecipesFromSession = useDevelopStore(
    (s) => s.loadRecipesFromSession,
  );
  const clearAllRecipes = useDevelopStore((s) => s.clearAllRecipes);

  const theme = useSettingsStore((s) => s.theme);

  const [recursive, setRecursive] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [pendingSession, setPendingSession] = useState<SavedSessionData | null>(
    null,
  );
  const [restoreToast, setRestoreToast] = useState<string | null>(null);

  const hasAttemptedMountRestoreRef = useRef(false);

  const { lastSavedLabel, isSaving, saveNow, markClean } =
    useAutoSave(recursive);

  // Auto-dismiss recovery toast after 3 seconds
  useEffect(() => {
    if (!restoreToast) return;
    const timer = window.setTimeout(() => setRestoreToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [restoreToast]);

  // Keep document theme synced with settings store and OS preference
  useEffect(() => {
    applyThemeToDocument(theme);
    if (theme !== "system" || typeof window.matchMedia !== "function") return;

    const media = window.matchMedia("(prefers-color-scheme: light)");
    const listener = () => applyThemeToDocument("system");
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [theme]);

  // Persist lightweight active workspace snapshot whenever active workspace state changes
  useEffect(() => {
    if (!sourceDir) return;
    writeWorkspaceSnapshot({
      sourceDir,
      recursive,
      currentIndex,
      viewMode,
      appTab,
    });
  }, [sourceDir, recursive, currentIndex, viewMode, appTab]);

  // Automatic Silent Workspace & Session Recovery on Mount (e.g. after Laptop Sleep / WebView Reload)
  useEffect(() => {
    if (hasAttemptedMountRestoreRef.current) return;
    hasAttemptedMountRestoreRef.current = true;

    const snapshot = readWorkspaceSnapshot();
    if (!snapshot || !snapshot.sourceDir) return;

    const restoreFromSnapshot = async () => {
      setRecursive(snapshot.recursive);
      setIsScanning(true);
      setScanError(null);

      try {
        const scannedPhotos = await scanPhotos(
          snapshot.sourceDir,
          snapshot.recursive,
        );
        loadFolder(snapshot.sourceDir, scannedPhotos);
        clearAllRecipes();

        // Automatically restore saved session draft (queue, slots, develop recipes) without intrusive dialog
        const rawSession = await loadSession(snapshot.sourceDir);
        if (rawSession) {
          try {
            const parsed = JSON.parse(rawSession) as SavedSessionData;
            if (parsed && typeof parsed === "object") {
              restoreSession(parsed);
              if (parsed.recipes) {
                loadRecipesFromSession(parsed.recipes);
              }
            }
          } catch {
            // Ignore malformed session draft
          }
        }

        // Restore exact active photo index, viewMode, and appTab from fresh workspace snapshot
        if (scannedPhotos.length > 0) {
          const clampedIdx = Math.max(
            0,
            Math.min(snapshot.currentIndex, scannedPhotos.length - 1),
          );
          setIndex(clampedIdx);
        }
        setViewMode(snapshot.viewMode);
        setAppTab(snapshot.appTab);

        useSortStore.temporal.getState().clear();
        useDevelopStore.temporal.getState().clear();
        markClean();
        setRestoreToast("Sesi & folder terakhir otomatis dipulihkan");
      } catch {
        // Folder/drive is no longer accessible (e.g. removable drive unplugged): clean up safely
        clearWorkspaceSnapshot();
        closeFolder();
        clearAllRecipes();
      } finally {
        setIsScanning(false);
      }
    };

    void restoreFromSnapshot();
  }, [
    loadFolder,
    clearAllRecipes,
    restoreSession,
    loadRecipesFromSession,
    setIndex,
    setViewMode,
    setAppTab,
    markClean,
    closeFolder,
  ]);

  const handleCloseModals = useCallback(() => {
    setIsSyncModalOpen(false);
    setIsSettingsOpen(false);
    setIsCopyModalOpen(false);
    setIsExportModalOpen(false);
  }, []);

  const handlePasteRecipe = useCallback(() => {
    if (!clipboardRecipe) return;
    if (selectedPaths.length > 1) {
      applyRecipeToMany(selectedPaths, clipboardRecipe.recipe);
      return;
    }
    const active = photos[currentIndex];
    if (active) {
      updateRecipe(active.path, clipboardRecipe.recipe);
    }
  }, [
    clipboardRecipe,
    selectedPaths,
    photos,
    currentIndex,
    applyRecipeToMany,
    updateRecipe,
  ]);

  const isAnyModalOpen =
    isSyncModalOpen || isSettingsOpen || isCopyModalOpen || isExportModalOpen;

  useSortHotkeys({
    isModalOpen: isAnyModalOpen,
    onOpenSettings: () => setIsSettingsOpen(true),
    onCloseModals: handleCloseModals,
    onOpenCopyModal: () => setIsCopyModalOpen(true),
    onPasteRecipe: handlePasteRecipe,
  });

  const handleOpenFolder = useCallback(async () => {
    const folder = await pickFolder();
    if (!folder) return;

    // Flush any unsaved changes on the previous folder before switching
    if (useSortStore.getState().sourceDir) {
      await saveNow();
    }

    setIsScanning(true);
    setScanError(null);
    setPendingSession(null);

    try {
      const scannedPhotos = await scanPhotos(folder, recursive);
      loadFolder(folder, scannedPhotos);
      clearAllRecipes();
      useSortStore.temporal.getState().clear();
      useDevelopStore.temporal.getState().clear();
      markClean();

      writeWorkspaceSnapshot({
        sourceDir: folder,
        recursive,
        currentIndex: 0,
        viewMode: useSortStore.getState().viewMode,
        appTab: useDevelopStore.getState().appTab,
      });

      // Check for existing auto-saved session draft (sort queue or develop recipes)
      const rawSession = await loadSession(folder);
      if (rawSession) {
        try {
          const parsed = JSON.parse(rawSession) as SavedSessionData;
          const queueLen = parsed?.queue ? Object.keys(parsed.queue).length : 0;
          const recipeLen = parsed?.recipes
            ? Object.keys(parsed.recipes).length
            : 0;
          if (queueLen > 0 || recipeLen > 0) {
            setPendingSession(parsed);
          }
        } catch {
          // Ignore malformed session draft
        }
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsScanning(false);
    }
  }, [recursive, loadFolder, clearAllRecipes, saveNow, markClean]);

  const handleCloseFolder = useCallback(async () => {
    if (useSortStore.getState().sourceDir) {
      await saveNow();
    }
    setPendingSession(null);
    setScanError(null);
    closeFolder();
    clearAllRecipes();
    setAppTab("cull");
    useSortStore.temporal.getState().clear();
    useDevelopStore.temporal.getState().clear();
    markClean();
  }, [saveNow, closeFolder, clearAllRecipes, setAppTab, markClean]);

  const handleResumeSession = () => {
    if (!pendingSession) return;
    restoreSession(pendingSession);
    if (pendingSession.recipes) {
      loadRecipesFromSession(pendingSession.recipes);
    }
    useSortStore.temporal.getState().clear();
    useDevelopStore.temporal.getState().clear();
    markClean();
    setPendingSession(null);
  };

  const handleStartFresh = () => {
    if (sourceDir) {
      void deleteSession(sourceDir);
    }
    markClean();
    setPendingSession(null);
  };

  const pendingQueueCount = pendingSession?.queue
    ? Object.keys(pendingSession.queue).length
    : 0;
  const pendingRecipeCount = pendingSession?.recipes
    ? Object.keys(pendingSession.recipes).length
    : 0;

  return (
    <div
      style={{
        backgroundColor: "var(--bg-app)",
        color: "var(--text-primary)",
      }}
      className="relative h-screen w-screen overflow-hidden flex flex-col"
    >
      <TopBar
        recursive={recursive}
        onRecursiveChange={setRecursive}
        onOpenFolder={() => void handleOpenFolder()}
        onCloseFolder={() => void handleCloseFolder()}
        isScanning={isScanning}
        scanError={scanError}
        onOpenSyncModal={() => setIsSyncModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenCopyModal={() => setIsCopyModalOpen(true)}
        onPasteRecipe={handlePasteRecipe}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        lastSavedLabel={lastSavedLabel}
      />

      {/* Resume Draft Session Banner (only when manually opening a folder) */}
      {pendingSession && (
        <div
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
          }}
          className="shrink-0 px-4 py-2 border-b flex items-center justify-between gap-4 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <p className="truncate">
              Ditemukan sesi belum selesai dari{" "}
              <span className="font-semibold">
                {formatSessionTimestamp(pendingSession.savedAt)}
              </span>{" "}
              ({pendingQueueCount} tanda sortir
              {pendingRecipeCount > 0 ? `, ${pendingRecipeCount} edit foto` : ""}
              ). Lanjutkan sesi atau mulai baru?
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResumeSession}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Lanjutkan Sesi</span>
            </button>
            <button
              type="button"
              onClick={handleStartFresh}
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
              }}
              className="px-3 py-1 rounded-md border font-medium hover:opacity-90 transition-colors cursor-pointer"
            >
              Mulai Baru
            </button>
            <button
              type="button"
              onClick={() => setPendingSession(null)}
              style={{ color: "var(--text-muted)" }}
              className="p-1 rounded hover:bg-black/15 cursor-pointer"
              title="Tutup banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {appTab === "develop" ? (
        <DevelopWorkspace
          onOpenFolder={() => void handleOpenFolder()}
          isScanning={isScanning}
          onOpenCopyModal={() => setIsCopyModalOpen(true)}
          onPasteRecipe={handlePasteRecipe}
        />
      ) : (
        <>
          <main className="flex-1 min-h-0 flex overflow-hidden">
            {viewMode === "grid" ? (
              <GridView />
            ) : (
              <PhotoCanvas
                onOpenFolder={() => void handleOpenFolder()}
                isScanning={isScanning}
              />
            )}
            <ShortcutSidebar />
          </main>

          {viewMode === "single" && <Filmstrip />}
        </>
      )}

      {/* Subtle 3-second Auto-Restore Toast Notification */}
      {restoreToast && (
        <div
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border shadow-2xl backdrop-blur-md text-xs font-medium pointer-events-none"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{restoreToast}</span>
        </div>
      )}

      <SyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        lastSavedLabel={lastSavedLabel}
        isSavingSession={isSaving}
        onSaveSessionNow={saveNow}
      />

      <CopyRecipeModal
        isOpen={isCopyModalOpen}
        activePhotoPath={photos[currentIndex]?.path}
        onClose={() => setIsCopyModalOpen(false)}
      />

      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />
    </div>
  );
}

export default App;
