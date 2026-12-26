import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  exportPhotos,
  listenExportProgress,
  pickFolder,
} from "../../lib/tauriApi";
import { useDevelopStore } from "../../store/useDevelopStore";
import { useSortStore } from "../../store/useSortStore";
import {
  cloneRecipe,
  DEFAULT_RECIPE,
  isRecipeModified,
  type ExportFormat,
  type ExportItem,
  type WatermarkPosition,
} from "../../types/develop";
import type { BatchResult, ProgressPayload } from "../../types/photo";

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ExportTarget =
  | "active"
  | "edited"
  | "slot-1"
  | "slot-2"
  | "slot-3"
  | "slot-4"
  | "slot-5";

type ResizePreset = "original" | "2048" | "1920" | "1080" | "custom";

const WATERMARK_POSITIONS: { value: WatermarkPosition; label: string }[] = [
  { value: "bottom-right", label: "Kanan Bawah" },
  { value: "bottom-left", label: "Kiri Bawah" },
  { value: "top-right", label: "Kanan Atas" },
  { value: "top-left", label: "Kiri Atas" },
  { value: "center", label: "Tengah" },
];

function joinSubfolder(baseDir: string | null, folderName: string): string {
  if (!baseDir) return "";
  const sep = baseDir.includes("\\") ? "\\" : "/";
  return `${baseDir.replace(/[\\/]+$/, "")}${sep}${folderName}`;
}

export function ExportModal({ isOpen, onClose }: ExportModalProps) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const queue = useSortStore((s) => s.queue);
  const slots = useSortStore((s) => s.slots);
  const recipes = useDevelopStore((s) => s.recipes);

  const [phase, setPhase] = useState<"config" | "running" | "done">("config");
  const [target, setTarget] = useState<ExportTarget>("edited");
  const [destDir, setDestDir] = useState("");
  const [format, setFormat] = useState<ExportFormat>("jpeg");
  const [quality, setQuality] = useState(92);
  const [resizePreset, setResizePreset] = useState<ResizePreset>("original");
  const [customMaxEdge, setCustomMaxEdge] = useState(2400);
  const [namingPattern, setNamingPattern] = useState("{name}_edited");
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState("© Kuratoor");
  const [watermarkPosition, setWatermarkPosition] =
    useState<WatermarkPosition>("bottom-right");
  const [watermarkOpacityPct, setWatermarkOpacityPct] = useState(65);

  const [progress, setProgress] = useState<ProgressPayload | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const editedPhotos = useMemo(
    () => photos.filter((p) => isRecipeModified(recipes[p.path])),
    [photos, recipes],
  );

  const slotPhotoMap = useMemo(() => {
    const map: Record<number, typeof photos> = {
      1: [],
      2: [],
      3: [],
      4: [],
      5: [],
    };
    for (const photo of photos) {
      const dec = queue[photo.path];
      if (dec?.kind === "move") {
        map[dec.slotId] = [...(map[dec.slotId] ?? []), photo];
      }
    }
    return map;
  }, [photos, queue]);

  useEffect(() => {
    if (!isOpen) return;
    setPhase("config");
    setProgress(null);
    setResult(null);
    setFatalError(null);
    setDestDir((prev) => prev || joinSubfolder(sourceDir, "Export"));
    if (editedPhotos.length > 0) {
      setTarget("edited");
    } else if ((slotPhotoMap[1]?.length ?? 0) > 0) {
      setTarget("slot-1");
    } else {
      setTarget("active");
    }
  }, [isOpen, sourceDir, editedPhotos.length, slotPhotoMap]);

  const targetPhotos = useMemo(() => {
    if (target === "active") {
      const active = photos[currentIndex];
      return active ? [active] : [];
    }
    if (target === "edited") {
      return editedPhotos;
    }
    const slotNum = Number(target.replace("slot-", ""));
    return slotPhotoMap[slotNum] ?? [];
  }, [target, photos, currentIndex, editedPhotos, slotPhotoMap]);

  if (!isOpen) return null;

  const handlePickDest = async () => {
    const chosen = await pickFolder();
    if (chosen) setDestDir(chosen);
  };

  const handleStartExport = async () => {
    if (targetPhotos.length === 0 || !destDir.trim()) return;

    const maxLongEdge =
      resizePreset === "original"
        ? null
        : resizePreset === "custom"
          ? Math.max(200, Math.round(customMaxEdge))
          : Number(resizePreset);

    const items: ExportItem[] = targetPhotos.map((p) => ({
      sourcePath: p.path,
      recipe: cloneRecipe(recipes[p.path] ?? DEFAULT_RECIPE),
    }));

    setPhase("running");
    setFatalError(null);
    setResult(null);
    setProgress({
      current: 0,
      total: items.length,
      currentFile: "Menyiapkan engine Rayon...",
    });

    const unlisten = await listenExportProgress((payload) => {
      setProgress(payload);
    });

    try {
      const res = await exportPhotos(items, {
        destDir: destDir.trim(),
        format,
        quality,
        maxLongEdge,
        namingPattern: namingPattern.trim() || "{name}_edited",
        watermarkText:
          watermarkEnabled && watermarkText.trim()
            ? watermarkText.trim()
            : null,
        watermarkOpacity: watermarkOpacityPct / 100,
        watermarkPosition,
      });
      setResult(res);
      setPhase("done");
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : String(err));
      setPhase("done");
    } finally {
      unlisten();
    }
  };

  const extLabel = format === "jpeg" ? "jpg" : format;
  const sampleStem = (namingPattern.trim() || "{name}_edited")
    .replace("{name}", "IMG_001")
    .replace("{index}", "001");
  const progressPct =
    progress && progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  return (
    <div
      onClick={() => phase !== "running" && onClose()}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
        className="w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh] select-none"
      >
        {/* Header */}
        <div
          style={{ borderColor: "var(--border-color)" }}
          className="px-5 py-3.5 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold">
              {phase === "config" && "Batch Export Foto (Non-Destruktif)"}
              {phase === "running" && "Mengekspor Foto secara Paralel..."}
              {phase === "done" && "Ringkasan Batch Export"}
            </h2>
          </div>

          {phase !== "running" && (
            <button
              type="button"
              onClick={onClose}
              style={{ color: "var(--text-muted)" }}
              className="p-1 rounded hover:bg-black/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {phase === "config" && (
            <>
              {/* 1. Target Ekspor */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium block">
                  Target Foto yang Diekspor
                </label>
                <select
                  value={target}
                  onChange={(e) => setTarget(e.target.value as ExportTarget)}
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer"
                >
                  <option value="active">
                    Foto Aktif Saat Ini ({photos[currentIndex]?.name ?? "0"})
                  </option>
                  <option value="edited">
                    Semua Foto Teredit ({editedPhotos.length} foto)
                  </option>
                  {slots.map((slot) => (
                    <option key={slot.id} value={`slot-${slot.id}`}>
                      Slot {slot.key} • {slot.name} (
                      {slotPhotoMap[slot.id]?.length ?? 0} foto)
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Folder Tujuan */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium block">
                  Folder Tujuan Ekspor
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={destDir}
                    onChange={(e) => setDestDir(e.target.value)}
                    placeholder="Pilih folder tujuan..."
                    style={{
                      backgroundColor: "var(--bg-app)",
                      borderColor: "var(--border-strong)",
                      color: "var(--text-primary)",
                    }}
                    className="flex-1 px-3 py-1.5 rounded-lg border text-xs font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickDest()}
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-strong)",
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Pilih</span>
                  </button>
                </div>
              </div>

              {/* 3. Format, Kualitas & Resize */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium block">
                    Format File
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(["jpeg", "webp", "png"] as ExportFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setFormat(fmt)}
                        style={
                          format === fmt
                            ? undefined
                            : {
                                backgroundColor: "var(--bg-app)",
                                borderColor: "var(--border-color)",
                              }
                        }
                        className={`py-1.5 rounded-md border text-xs font-mono uppercase cursor-pointer ${
                          format === fmt
                            ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-semibold"
                            : ""
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">Kualitas JPEG</span>
                    <span className="font-mono text-emerald-400">
                      {format === "jpeg" ? `${quality}%` : "Lossless"}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={100}
                    step={1}
                    disabled={format !== "jpeg"}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-emerald-500 disabled:opacity-40 cursor-pointer"
                  />
                </div>
              </div>

              {/* 4. Resize & Pola Nama */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium block">
                    Ukuran Sisi Terpanjang
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={resizePreset}
                      onChange={(e) =>
                        setResizePreset(e.target.value as ResizePreset)
                      }
                      style={{
                        backgroundColor: "var(--bg-app)",
                        borderColor: "var(--border-strong)",
                        color: "var(--text-primary)",
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border text-xs outline-none cursor-pointer"
                    >
                      <option value="original">Resolusi Asli</option>
                      <option value="2048">2048 px (Sosmed HD)</option>
                      <option value="1920">1920 px (Full HD)</option>
                      <option value="1080">1080 px (Web Cepat)</option>
                      <option value="custom">Kustom (px)</option>
                    </select>
                    {resizePreset === "custom" && (
                      <input
                        type="number"
                        min={200}
                        max={12000}
                        value={customMaxEdge}
                        onChange={(e) =>
                          setCustomMaxEdge(Number(e.target.value))
                        }
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-20 px-2 py-1.5 rounded-lg border text-xs font-mono"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium">Pola Nama File</label>
                    <span
                      style={{ color: "var(--text-muted)" }}
                      className="text-[10px] font-mono"
                    >
                      {sampleStem}.{extLabel}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={namingPattern}
                    onChange={(e) => setNamingPattern(e.target.value)}
                    placeholder="{name}_edited atau {index}_{name}"
                    style={{
                      backgroundColor: "var(--bg-app)",
                      borderColor: "var(--border-strong)",
                      color: "var(--text-primary)",
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none"
                  />
                </div>
              </div>

              {/* 5. Watermark Teks */}
              <div
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-color)",
                }}
                className="rounded-lg border p-3.5 space-y-3"
              >
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-medium">
                    Sematkan Watermark Teks
                  </span>
                  <input
                    type="checkbox"
                    checked={watermarkEnabled}
                    onChange={(e) => setWatermarkEnabled(e.target.checked)}
                    className="accent-emerald-500 cursor-pointer"
                  />
                </label>

                {watermarkEnabled && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="col-span-2">
                      <input
                        type="text"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder="Contoh: © Studio Nama 2026"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-full px-2.5 py-1.5 rounded border text-xs outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <span
                        style={{ color: "var(--text-muted)" }}
                        className="text-[10.5px] block"
                      >
                        Posisi
                      </span>
                      <select
                        value={watermarkPosition}
                        onChange={(e) =>
                          setWatermarkPosition(
                            e.target.value as WatermarkPosition,
                          )
                        }
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-full px-2 py-1 rounded border text-xs outline-none"
                      >
                        {WATERMARK_POSITIONS.map((pos) => (
                          <option key={pos.value} value={pos.value}>
                            {pos.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[10.5px]">
                        <span style={{ color: "var(--text-muted)" }}>
                          Opasitas
                        </span>
                        <span className="font-mono">{watermarkOpacityPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={watermarkOpacityPct}
                        onChange={(e) =>
                          setWatermarkOpacityPct(Number(e.target.value))
                        }
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {phase === "running" && (
            <div className="py-5 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Merender pipeline warna &amp; menyimpan file...</span>
                </span>
                <span className="font-mono">
                  {progress?.current ?? 0} / {progress?.total ?? 0} (
                  {progressPct}%)
                </span>
              </div>

              <div
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-color)",
                }}
                className="w-full h-2.5 rounded-full border overflow-hidden"
              >
                <div
                  style={{ width: `${progressPct}%` }}
                  className="h-full bg-emerald-500 transition-all duration-150"
                />
              </div>

              <p
                style={{ color: "var(--text-muted)" }}
                className="text-[11px] font-mono truncate"
              >
                {progress?.currentFile ?? ""}
              </p>
            </div>
          )}

          {phase === "done" && (
            <div className="space-y-3">
              {fatalError ? (
                <div className="rounded-lg bg-red-950/30 border border-red-500/40 p-3.5 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-red-200 space-y-1">
                    <p className="font-semibold">Ekspor Gagal</p>
                    <p className="font-mono text-[11px]">{fatalError}</p>
                  </div>
                </div>
              ) : result && result.failed.length === 0 ? (
                <div className="rounded-lg bg-emerald-950/25 border border-emerald-500/35 p-4 flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="text-xs">
                    <p className="font-semibold text-emerald-300">
                      Ekspor Selesai! ({result.succeeded} foto berhasil)
                    </p>
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="mt-0.5 font-mono text-[11px] truncate"
                    >
                      Disimpan ke: {destDir}
                    </p>
                  </div>
                </div>
              ) : result ? (
                <>
                  <div className="rounded-lg bg-amber-950/25 border border-amber-500/35 p-3.5 flex items-start gap-2.5 text-xs">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-amber-200">
                        {result.succeeded} berhasil, {result.failed.length} gagal
                      </p>
                    </div>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {result.failed.map(([filePath, err]) => (
                      <div
                        key={filePath}
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-color)",
                        }}
                        className="rounded border p-2 text-[11px]"
                      >
                        <p className="font-mono truncate">{filePath}</p>
                        <p className="text-red-400">{err}</p>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-color)",
          }}
          className="px-5 py-3 border-t flex items-center justify-between gap-2"
        >
          {phase === "config" ? (
            <>
              <span
                style={{ color: "var(--text-muted)" }}
                className="text-xs font-mono"
              >
                {targetPhotos.length} foto siap diekspor
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                  }}
                  className="px-3.5 py-1.5 rounded-md border text-xs font-medium cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={targetPhotos.length === 0 || !destDir.trim()}
                  onClick={() => void handleStartExport()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Ekspor ({targetPhotos.length})</span>
                </button>
              </div>
            </>
          ) : phase === "done" ? (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onClose}
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                }}
                className="px-4 py-1.5 rounded-md border text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
