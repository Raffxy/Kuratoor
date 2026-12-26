import {
  AlertCircle,
  CheckCircle2,
  FolderInput,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  deleteSession,
  executeBatch,
  listenBatchProgress,
  saveSession,
} from "../lib/tauriApi";
import { useDevelopStore } from "../store/useDevelopStore";
import { useSortStore } from "../store/useSortStore";
import type {
  BatchResult,
  ProgressPayload,
  SortAction,
} from "../types/photo";

interface SyncModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalPhase = "review" | "running" | "done";

export function SyncModal({ isOpen, onClose }: SyncModalProps) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const queue = useSortStore((s) => s.queue);
  const slots = useSortStore((s) => s.slots);
  const clearProcessed = useSortStore((s) => s.clearProcessed);

  const [phase, setPhase] = useState<ModalPhase>("review");
  const [progress, setProgress] = useState<ProgressPayload | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [lastActions, setLastActions] = useState<SortAction[]>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPhase("review");
      setProgress(null);
      setResult(null);
      setLastActions([]);
      setFatalError(null);
    }
  }, [isOpen]);

  const { slotSummaries, trashCount, allActions } = useMemo(() => {
    const countsBySlot: Record<number, number> = {};
    let trash = 0;
    const actions: SortAction[] = [];

    for (const [source, decision] of Object.entries(queue)) {
      if (decision.kind === "trash") {
        trash += 1;
        actions.push({ type: "trash", source });
      } else {
        countsBySlot[decision.slotId] =
          (countsBySlot[decision.slotId] ?? 0) + 1;
        actions.push({
          type: "move",
          source,
          destDir: decision.destDir,
        });
      }
    }

    const summaries = slots
      .map((slot) => ({
        slot,
        count: countsBySlot[slot.id] ?? 0,
      }))
      .filter((item) => item.count > 0);

    return {
      slotSummaries: summaries,
      trashCount: trash,
      allActions: actions,
    };
  }, [queue, slots]);

  if (!isOpen) return null;

  const runBatch = async (actionsToRun: SortAction[]) => {
    if (actionsToRun.length === 0) return;

    setPhase("running");
    setFatalError(null);
    setResult(null);
    setLastActions(actionsToRun);
    setProgress({
      current: 0,
      total: actionsToRun.length,
      currentFile: "Mempersiapkan...",
    });

    const unlisten = await listenBatchProgress((payload) => {
      setProgress(payload);
    });

    try {
      const batchRes = await executeBatch(actionsToRun);
      const failedPaths = new Set(batchRes.failed.map(([path]) => path));
      const succeededPaths = actionsToRun
        .map((a) => a.source)
        .filter((path) => !failedPaths.has(path));

      if (succeededPaths.length > 0) {
        clearProcessed(succeededPaths);
        useDevelopStore.getState().removeRecipesForPaths(succeededPaths);
        useSortStore.temporal.getState().clear();
      }

      if (batchRes.failed.length === 0 && sourceDir) {
        const remainingRecipes = useDevelopStore.getState().recipes;
        if (Object.keys(remainingRecipes).length === 0) {
          void deleteSession(sourceDir);
        } else {
          const st = useSortStore.getState();
          void saveSession(
            sourceDir,
            JSON.stringify({
              queue: st.queue,
              currentIndex: st.currentIndex,
              slots: st.slots,
              recipes: remainingRecipes,
              savedAt: new Date().toISOString(),
            }),
          );
        }
      }

      setResult(batchRes);
      setPhase("done");
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : String(err));
      setPhase("done");
    } finally {
      unlisten();
    }
  };

  const handleRetryFailed = () => {
    if (!result || result.failed.length === 0) return;
    const failedPaths = new Set(result.failed.map(([path]) => path));
    const retryActions = lastActions.filter((action) =>
      failedPaths.has(action.source),
    );
    void runBatch(retryActions);
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
        className="w-full max-w-lg rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#262626] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#f5f5f5]">
            {phase === "review" && "Konfirmasi Terapkan Perubahan"}
            {phase === "running" && "Memproses Perubahan..."}
            {phase === "done" && "Hasil Eksekusi Batch"}
          </h2>

          {phase !== "running" && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-neutral-400 hover:text-[#f5f5f5] hover:bg-[#242424] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {phase === "review" && (
            <>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Tinjau ringkasan operasi file di bawah ini sebelum diterapkan ke
                disk. File yang dihapus akan masuk ke Recycle Bin Windows.
              </p>

              <div className="space-y-2">
                {slotSummaries.map(({ slot, count }) => (
                  <div
                    key={slot.id}
                    className="rounded-lg bg-[#121212] border border-[#262626] px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{ backgroundColor: slot.color }}
                        className="w-5 h-5 rounded text-[11px] font-bold text-neutral-950 flex items-center justify-center shrink-0"
                      >
                        {slot.key}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#f5f5f5] flex items-center gap-1.5">
                          <FolderInput className="w-3.5 h-3.5 text-neutral-400" />
                          <span>Pindah ke {slot.name}</span>
                        </div>
                        <p
                          title={slot.destDir}
                          className="text-[11px] font-mono text-neutral-500 truncate"
                        >
                          {slot.destDir}
                        </p>
                      </div>
                    </div>

                    <span className="text-xs font-mono font-semibold text-neutral-200 shrink-0">
                      {count} foto
                    </span>
                  </div>
                ))}

                {trashCount > 0 && (
                  <div className="rounded-lg bg-red-950/20 border border-red-500/30 px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 h-5 rounded bg-red-600 text-white flex items-center justify-center shrink-0">
                        <Trash2 className="w-3 h-3" />
                      </span>
                      <div>
                        <div className="text-xs font-medium text-red-200">
                          Buang ke Recycle Bin
                        </div>
                        <p className="text-[11px] text-red-400/80">
                          Dapat dipulihkan dari Recycle Bin / Trash
                        </p>
                      </div>
                    </div>

                    <span className="text-xs font-mono font-semibold text-red-300 shrink-0">
                      {trashCount} foto
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-1 flex items-center justify-between text-xs text-neutral-400 border-t border-[#262626]">
                <span>Total file diproses</span>
                <span className="font-mono font-semibold text-[#f5f5f5]">
                  {allActions.length} foto
                </span>
              </div>
            </>
          )}

          {phase === "running" && (
            <div className="py-4 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-neutral-200 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Memindahkan / menghapus file...</span>
                </span>
                <span className="font-mono text-neutral-300">
                  {progress?.current ?? 0} / {progress?.total ?? lastActions.length} (
                  {progressPct}%)
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-[#121212] border border-[#262626] overflow-hidden">
                <div
                  style={{ width: `${progressPct}%` }}
                  className="h-full bg-emerald-500 transition-all duration-150"
                />
              </div>

              <p className="text-[11px] font-mono text-neutral-400 truncate">
                {progress?.currentFile ?? ""}
              </p>
            </div>
          )}

          {phase === "done" && (
            <div className="space-y-4">
              {fatalError ? (
                <div className="rounded-lg bg-red-950/30 border border-red-500/40 p-3.5 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-red-200 space-y-1">
                    <p className="font-semibold">Eksekusi Gagal</p>
                    <p className="text-red-300/90 font-mono text-[11px]">
                      {fatalError}
                    </p>
                  </div>
                </div>
              ) : result && result.failed.length === 0 ? (
                <div className="rounded-lg bg-emerald-950/25 border border-emerald-500/35 p-4 flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="text-xs">
                    <p className="font-semibold text-emerald-200">
                      Semua perubahan berhasil diterapkan!
                    </p>
                    <p className="text-neutral-400 mt-0.5">
                      {result.succeeded} file telah diproses dengan aman.
                    </p>
                  </div>
                </div>
              ) : result ? (
                <>
                  <div className="rounded-lg bg-amber-950/25 border border-amber-500/35 p-3.5 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-amber-200">
                        {result.succeeded} berhasil, {result.failed.length} gagal
                      </p>
                      <p className="text-neutral-400">
                        File yang gagal tetap berada di antrean sehingga bisa
                        dicoba ulang.
                      </p>
                    </div>
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                    {result.failed.map(([filePath, error]) => (
                      <div
                        key={filePath}
                        className="rounded-md bg-[#121212] border border-red-500/30 p-2.5 space-y-1"
                      >
                        <p
                          title={filePath}
                          className="text-[11px] font-mono text-neutral-200 truncate"
                        >
                          {filePath}
                        </p>
                        <p className="text-[11px] text-red-400">{error}</p>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#151515] border-t border-[#262626] flex items-center justify-end gap-2.5">
          {phase === "review" && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-md bg-[#242424] hover:bg-[#2e2e2e] border border-[#333333] text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={allActions.length === 0}
                onClick={() => void runBatch(allActions)}
                className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-xs font-semibold text-neutral-950 transition-colors cursor-pointer"
              >
                Eksekusi Sekarang
              </button>
            </>
          )}

          {phase === "done" && (
            <>
              {result && result.failed.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-neutral-950 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Coba Ulang File Gagal</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-md bg-[#242424] hover:bg-[#2e2e2e] border border-[#333333] text-xs font-medium text-[#f5f5f5] transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
