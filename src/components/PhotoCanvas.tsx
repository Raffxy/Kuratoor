import {
  Cloud,
  Crown,
  FolderOpen,
  ImageOff,
  Link2,
  Loader2,
  Minus,
  Pin,
  PinOff,
  Plus,
  Trash2,
  Unlink2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  analyzePhoto,
  getCachedPhotoAnalysis,
  getCachedPreviewSrc,
  getPhotoSrc,
  getPreview,
  prefetchPreviews,
} from "../lib/tauriApi";
import { useSettingsStore } from "../store/useSettingsStore";
import { useSortStore } from "../store/useSortStore";
import type {
  PhotoAnalysis,
  PhotoItem,
  SlotConfig,
  StagedDecision,
} from "../types/photo";
import { classifySharpness } from "./HistogramPanel";

interface PhotoCanvasProps {
  onOpenFolder: () => void;
  isScanning: boolean;
}

function clampZoom(level: number): number {
  return Math.round(Math.max(0.5, Math.min(5.0, level)) * 100) / 100;
}

function useSmartPhotoSrc(filePath: string | undefined, useFullRes: boolean) {
  const [src, setSrc] = useState<string | undefined>(() => {
    if (!filePath) return undefined;
    return (
      getCachedPreviewSrc(filePath, "preview") ??
      getCachedPreviewSrc(filePath, "thumb")
    );
  });
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isHdLoaded, setIsHdLoaded] = useState(false);
  const hdActiveRef = useRef(false);

  // Load 1600px preview (with instant 280px thumb fallback)
  useEffect(() => {
    if (!filePath) {
      setSrc(undefined);
      setIsLoadingPreview(false);
      setIsHdLoaded(false);
      hdActiveRef.current = false;
      return;
    }

    hdActiveRef.current = false;
    setIsHdLoaded(false);
    const cachedPreview = getCachedPreviewSrc(filePath, "preview");
    if (cachedPreview) {
      setSrc(cachedPreview);
      setIsLoadingPreview(false);
      return;
    }

    const cachedThumb = getCachedPreviewSrc(filePath, "thumb");
    setSrc(cachedThumb);
    setIsLoadingPreview(true);

    let cancelled = false;
    void getPreview(filePath, "preview")
      .then((previewUrl) => {
        if (!cancelled) {
          if (!hdActiveRef.current) {
            setSrc(previewUrl);
          }
          setIsLoadingPreview(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSrc((prev) => prev ?? getPhotoSrc(filePath));
          setIsLoadingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filePath]);

  // Switch seamlessly to full-resolution original when zoomLevel > 1.5
  useEffect(() => {
    if (!filePath || !useFullRes) {
      hdActiveRef.current = false;
      setIsHdLoaded(false);
      if (filePath) {
        const cachedPreview = getCachedPreviewSrc(filePath, "preview");
        if (cachedPreview) {
          setSrc(cachedPreview);
        }
      }
      return;
    }

    const originalSrc = getPhotoSrc(filePath);
    let cancelled = false;
    const loader = new Image();
    loader.onload = () => {
      if (!cancelled) {
        hdActiveRef.current = true;
        setSrc(originalSrc);
        setIsHdLoaded(true);
      }
    };
    loader.onerror = () => {
      if (!cancelled) {
        hdActiveRef.current = false;
        setIsHdLoaded(false);
      }
    };
    loader.src = originalSrc;

    return () => {
      cancelled = true;
    };
  }, [filePath, useFullRes]);

  return { src, isLoadingPreview, isHdLoaded };
}

function StagingBadge({
  decision,
  slots,
}: {
  decision: StagedDecision | undefined;
  slots: SlotConfig[];
}) {
  if (!decision) return null;

  if (decision.kind === "trash") {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-600/90 text-white text-xs font-semibold shadow-lg backdrop-blur-sm border border-red-400/40">
        <Trash2 className="w-3.5 h-3.5" />
        <span>Recycle Bin</span>
      </div>
    );
  }

  const slot = slots.find((s) => s.id === decision.slotId);
  const badgeColor = slot?.color ?? "#10b981";
  const label = slot ? `${slot.key} • ${slot.name}` : `Slot ${decision.slotId}`;

  return (
    <div
      style={{ backgroundColor: badgeColor }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-neutral-950 text-xs font-bold shadow-lg border border-white/20"
    >
      <span>{label}</span>
    </div>
  );
}

function ComparePane({
  photo,
  label,
  decision,
  slots,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
  extraHeaderAction,
}: {
  photo: PhotoItem | undefined;
  label: string;
  decision: StagedDecision | undefined;
  slots: SlotConfig[];
  zoom: number;
  pan: { x: number; y: number };
  onZoomChange: (nextZoom: number) => void;
  onPanChange: (nextPan: { x: number; y: number }) => void;
  extraHeaderAction?: React.ReactNode;
}) {
  const shouldLoadFullRes = zoom > 1.5;
  const { src, isLoadingPreview, isHdLoaded } = useSmartPhotoSrc(
    photo?.path,
    shouldLoadFullRes,
  );
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  if (!photo) {
    return (
      <div
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
        className="flex-1 h-full border rounded-lg flex flex-col items-center justify-center gap-2 p-6"
      >
        <ImageOff className="w-8 h-8 opacity-40" />
        <p className="text-xs">Foto terakhir — tidak ada foto berikutnya</p>
      </div>
    );
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (zoom <= 1) {
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: 0,
        originY: 0,
        moved: false,
      };
      return;
    }

    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1 || !dragRef.current || !isDragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    onPanChange({
      x: dragRef.current.originX + dx,
      y: dragRef.current.originY + dy,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const moved = dragRef.current?.moved ?? false;
    setIsDragging(false);
    dragRef.current = null;
    if (!moved) {
      onZoomChange(zoom > 1 ? 1 : 2.5);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    onZoomChange(clampZoom(zoom + delta));
  };

  return (
    <div
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      onMouseLeave={() => {
        if (isDragging) {
          setIsDragging(false);
          dragRef.current = null;
        }
      }}
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
      }}
      className={`relative flex-1 h-full border rounded-lg overflow-hidden flex items-center justify-center p-2 select-none ${
        zoom > 1
          ? isDragging
            ? "cursor-grabbing"
            : "cursor-grab"
          : "cursor-zoom-in"
      }`}
    >
      <div className="absolute top-3 left-3 z-20 flex items-center gap-2">
        <span className="px-2 py-0.5 rounded bg-black/70 border border-white/10 text-[11px] font-medium text-neutral-200 backdrop-blur-sm max-w-[200px] truncate">
          {label} • {photo.name}
        </span>
        {extraHeaderAction}
        {isLoadingPreview && (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
        )}
      </div>

      <div className="absolute top-3 right-3 z-20 pointer-events-none flex items-center gap-1.5">
        {shouldLoadFullRes && (
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
              isHdLoaded
                ? "bg-emerald-500/25 text-emerald-300 border border-emerald-500/40"
                : "bg-amber-500/25 text-amber-300 border border-amber-500/40"
            }`}
          >
            HD
          </span>
        )}
        <StagingBadge decision={decision} slots={slots} />
      </div>

      <div className="absolute bottom-3 left-3 z-20 pointer-events-none px-2 py-0.5 rounded bg-black/65 border border-white/10 text-[10px] font-mono text-neutral-200 backdrop-blur-sm">
        {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
      </div>

      {src ? (
        <img
          src={src}
          alt={photo.name}
          decoding="async"
          draggable={false}
          style={{
            imageOrientation: "from-image",
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className={`max-w-full max-h-full object-contain select-none ${
            isDragging ? "" : "transition-transform duration-100 ease-out"
          }`}
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-neutral-500">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
          <span className="text-xs">Memuat preview...</span>
        </div>
      )}
    </div>
  );
}

export function PhotoCanvas({ onOpenFolder, isScanning }: PhotoCanvasProps) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const compareMode = useSortStore((s) => s.compareMode);
  const zoomLevel = useSortStore((s) => s.zoomLevel);
  const setZoomLevel = useSortStore((s) => s.setZoomLevel);
  const zoomIn = useSortStore((s) => s.zoomIn);
  const zoomOut = useSortStore((s) => s.zoomOut);
  const resetZoom = useSortStore((s) => s.resetZoom);
  const queue = useSortStore((s) => s.queue);
  const slots = useSortStore((s) => s.slots);
  const burstMap = useSortStore((s) => s.burstMap);

  const defaultSyncZoom = useSettingsStore((s) => s.defaultSyncZoom);
  const blurThreshold = useSettingsStore((s) => s.blurThreshold);

  // Shared / left pan
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  // Compare mode: sync zoom toggle, pin left photo, and independent right zoom/pan
  const [syncZoom, setSyncZoom] = useState<boolean>(defaultSyncZoom);
  const [pinnedLeftPath, setPinnedLeftPath] = useState<string | null>(null);
  const [rightZoom, setRightZoom] = useState(1);
  const [rightPan, setRightPan] = useState({ x: 0, y: 0 });

  // Reset syncZoom to settings default whenever entering compareMode
  useEffect(() => {
    if (compareMode) {
      setSyncZoom(defaultSyncZoom);
    } else {
      setPinnedLeftPath(null);
    }
  }, [compareMode, defaultSyncZoom]);

  const activePhoto = photos[currentIndex];
  const pinnedPhoto = pinnedLeftPath
    ? photos.find((p) => p.path === pinnedLeftPath)
    : undefined;

  const leftPhoto = compareMode && pinnedPhoto ? pinnedPhoto : activePhoto;
  const rightPhoto =
    compareMode && pinnedPhoto && pinnedPhoto.path !== activePhoto?.path
      ? activePhoto
      : photos[currentIndex + 1];

  const shouldLoadFullRes = zoomLevel > 1.5;

  const {
    src: activeSrc,
    isLoadingPreview,
    isHdLoaded,
  } = useSmartPhotoSrc(activePhoto?.path, shouldLoadFullRes);

  const [activeAnalysis, setActiveAnalysis] = useState<PhotoAnalysis | null>(
    () =>
      activePhoto
        ? (getCachedPhotoAnalysis(activePhoto.path) ?? null)
        : null,
  );

  useEffect(() => {
    if (!activePhoto) {
      setActiveAnalysis(null);
      return;
    }
    const cached = getCachedPhotoAnalysis(activePhoto.path);
    if (cached) {
      setActiveAnalysis(cached);
      return;
    }
    setActiveAnalysis(null);
    let cancelled = false;
    void analyzePhoto(activePhoto.path)
      .then((res) => {
        if (!cancelled) setActiveAnalysis(res);
      })
      .catch(() => {
        if (!cancelled) setActiveAnalysis(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activePhoto?.path]);

  // Reset pan whenever zoom <= 1
  useEffect(() => {
    if (zoomLevel <= 1) {
      setPan({ x: 0, y: 0 });
      setIsDragging(false);
      dragRef.current = null;
    }
  }, [zoomLevel]);

  useEffect(() => {
    if (rightZoom <= 1) {
      setRightPan({ x: 0, y: 0 });
    }
  }, [rightZoom]);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setRightZoom(1);
    setRightPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragRef.current = null;
  }, [activePhoto?.path]);

  // Debounced background prefetch (80ms) for 3 photos ahead and 1 photo behind
  useEffect(() => {
    if (photos.length === 0) return;

    const timer = window.setTimeout(() => {
      const targets: string[] = [];
      for (const offset of [1, 2, 3, -1]) {
        const item = photos[currentIndex + offset];
        if (item) {
          targets.push(item.path);
        }
      }
      if (targets.length > 0) {
        void prefetchPreviews(targets);
      }
    }, 80);

    return () => window.clearTimeout(timer);
  }, [photos, currentIndex]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || compareMode) return;
    if (zoomLevel <= 1) {
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: 0,
        originY: 0,
        moved: false,
      };
      return;
    }

    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoomLevel <= 1 || !dragRef.current || !isDragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setPan({
      x: dragRef.current.originX + dx,
      y: dragRef.current.originY + dy,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || compareMode) return;
    const moved = dragRef.current?.moved ?? false;
    setIsDragging(false);
    dragRef.current = null;
    if (!moved) {
      setZoomLevel(zoomLevel > 1 ? 1 : 2.5);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (compareMode || !activePhoto) return;
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoomLevel(zoomLevel + delta);
  };

  // Empty state: no folder selected yet
  if (!sourceDir) {
    return (
      <section
        style={{ backgroundColor: "var(--bg-app)" }}
        className="flex-1 min-w-0 h-full flex items-center justify-center p-8"
      >
        <div
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-color)",
          }}
          className="max-w-md w-full border rounded-xl p-8 text-center flex flex-col items-center gap-5 shadow-2xl"
        >
          <div
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
            }}
            className="w-14 h-14 rounded-2xl border flex items-center justify-center"
          >
            <FolderOpen className="w-7 h-7 text-emerald-500" />
          </div>

          <div className="space-y-1.5">
            <h2
              style={{ color: "var(--text-primary)" }}
              className="text-lg font-semibold"
            >
              Mulai Kurasi Foto
            </h2>
            <p
              style={{ color: "var(--text-muted)" }}
              className="text-xs leading-relaxed"
            >
              Pilih folder berisi foto untuk disortir cepat dengan pintasan
              keyboard 1–5 tanpa menyentuh file sebelum Anda menekan Terapkan.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenFolder}
            disabled={isScanning}
            className="w-full py-3 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-neutral-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            <span>{isScanning ? "Memindai Folder..." : "Pilih Folder Foto"}</span>
          </button>

          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="w-full rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 text-left"
          >
            <Cloud className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <p
              style={{ color: "var(--text-muted)" }}
              className="text-[11px] leading-relaxed"
            >
              Mendukung folder lokal maupun{" "}
              <span
                style={{ color: "var(--text-primary)" }}
                className="font-medium"
              >
                Google Drive for Desktop
              </span>{" "}
              (mode Stream/Mirror) dengan smart preview cache dan pemindahan
              aman.
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Empty state: folder selected, 0 supported photos
  if (!activePhoto) {
    return (
      <section
        style={{
          backgroundColor: "var(--bg-app)",
          color: "var(--text-muted)",
        }}
        className="flex-1 min-w-0 h-full flex flex-col items-center justify-center p-8 text-center gap-3"
      >
        <ImageOff className="w-10 h-10 opacity-40" />
        <p
          style={{ color: "var(--text-secondary)" }}
          className="text-sm font-medium"
        >
          Tidak ada foto ditemukan di folder ini
        </p>
        <p className="text-xs max-w-sm">
          Format yang didukung: JPG, JPEG, PNG, WEBP, BMP. Coba aktifkan opsi
          &ldquo;Scan Subfolder&rdquo; atau pilih folder lain.
        </p>
      </section>
    );
  }

  const zoomPercentLabel =
    zoomLevel === 1 ? "Fit" : `${Math.round(zoomLevel * 100)}%`;

  // Compare mode (Side-by-Side) with Sync Zoom & Pin Left
  if (compareMode) {
    const isLeftPinned = Boolean(pinnedPhoto);
    const effectiveRightZoom = syncZoom ? zoomLevel : rightZoom;
    const effectiveRightPan = syncZoom ? pan : rightPan;

    const handleResetCompareZoom = () => {
      resetZoom();
      setPan({ x: 0, y: 0 });
      setRightZoom(1);
      setRightPan({ x: 0, y: 0 });
    };

    return (
      <section
        style={{ backgroundColor: "var(--bg-app)" }}
        className="relative flex-1 min-w-0 h-full p-3 flex gap-3 overflow-hidden"
      >
        <ComparePane
          photo={leftPhoto}
          label={isLeftPinned ? "Pinned" : "Aktif"}
          decision={leftPhoto ? queue[leftPhoto.path] : undefined}
          slots={slots}
          zoom={zoomLevel}
          pan={pan}
          onZoomChange={setZoomLevel}
          onPanChange={setPan}
          extraHeaderAction={
            leftPhoto && (
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setPinnedLeftPath(isLeftPinned ? null : leftPhoto.path);
                }}
                title={
                  isLeftPinned
                    ? "Lepas pin foto kiri"
                    : "Pin foto kiri untuk dibandingkan dengan foto-foto berikutnya"
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium backdrop-blur-sm transition-colors cursor-pointer ${
                  isLeftPinned
                    ? "bg-amber-500/25 border-amber-400/50 text-amber-200"
                    : "bg-black/65 border-white/15 text-neutral-300 hover:text-white"
                }`}
              >
                {isLeftPinned ? (
                  <>
                    <PinOff className="w-3 h-3" />
                    <span>Unpin</span>
                  </>
                ) : (
                  <>
                    <Pin className="w-3 h-3" />
                    <span>Pin Kiri</span>
                  </>
                )}
              </button>
            )
          }
        />

        <ComparePane
          photo={rightPhoto}
          label={isLeftPinned ? "Aktif" : "Berikutnya"}
          decision={rightPhoto ? queue[rightPhoto.path] : undefined}
          slots={slots}
          zoom={effectiveRightZoom}
          pan={effectiveRightPan}
          onZoomChange={(next) => {
            if (syncZoom) {
              setZoomLevel(next);
            } else {
              setRightZoom(next);
            }
          }}
          onPanChange={(next) => {
            if (syncZoom) {
              setPan(next);
            } else {
              setRightPan(next);
            }
          }}
        />

        {/* Floating Sync Zoom & Control Bar */}
        <div
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full border shadow-2xl backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => {
              const nextSync = !syncZoom;
              setSyncZoom(nextSync);
              if (nextSync) {
                setRightZoom(zoomLevel);
                setRightPan(pan);
              }
            }}
            title={
              syncZoom
                ? "Sync Zoom aktif — zoom & pan kedua foto tersinkron"
                : "Sync Zoom nonaktif — zoom & pan independen"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
              syncZoom
                ? "bg-sky-500/20 border-sky-500/50 text-sky-400"
                : "bg-transparent border-transparent opacity-70 hover:opacity-100"
            }`}
          >
            {syncZoom ? (
              <Link2 className="w-3.5 h-3.5" />
            ) : (
              <Unlink2 className="w-3.5 h-3.5" />
            )}
            <span>Sync Zoom</span>
          </button>

          <div
            style={{ backgroundColor: "var(--border-strong)" }}
            className="h-3.5 w-px"
          />

          <button
            type="button"
            onClick={zoomOut}
            disabled={zoomLevel <= 0.5}
            title="Zoom Out (-)"
            className="p-1 rounded-full hover:bg-black/15 disabled:opacity-30 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            min={0.5}
            max={5}
            step={0.05}
            value={zoomLevel}
            onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
            aria-label="Compare zoom level"
            className="w-24 h-1.5 accent-emerald-500 cursor-pointer"
          />

          <button
            type="button"
            onClick={zoomIn}
            disabled={zoomLevel >= 5}
            title="Zoom In (+)"
            className="p-1 rounded-full hover:bg-black/15 disabled:opacity-30 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleResetCompareZoom}
            title="Reset Zoom (0)"
            style={{ backgroundColor: "var(--bg-elevated)" }}
            className="min-w-[44px] px-2 py-0.5 rounded-full text-[11px] font-mono font-medium cursor-pointer"
          >
            {zoomPercentLabel}
          </button>
        </div>
      </section>
    );
  }

  const activeDecision = queue[activePhoto.path];
  const activeBurst = burstMap[activePhoto.path];
  const activeSharpness = activeAnalysis
    ? classifySharpness(activeAnalysis.sharpnessScore, blurThreshold)
    : null;

  return (
    <section
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      onMouseLeave={() => {
        if (isDragging) {
          setIsDragging(false);
          dragRef.current = null;
        }
      }}
      style={{ backgroundColor: "var(--bg-app)" }}
      className={`relative flex-1 min-w-0 h-full overflow-hidden flex items-center justify-center select-none ${
        zoomLevel > 1
          ? isDragging
            ? "cursor-grabbing"
            : "cursor-grab"
          : "cursor-zoom-in"
      }`}
    >
      {/* Floating staging badge */}
      <div className="absolute top-4 right-4 z-20 pointer-events-none">
        <StagingBadge decision={activeDecision} slots={slots} />
      </div>

      {/* Top-left subtle status pills: preview loader, sharpness, and burst info */}
      <div className="absolute top-4 left-4 z-20 pointer-events-none flex items-center gap-2">
        {isLoadingPreview && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 border border-white/10 text-[11px] text-neutral-300 backdrop-blur-sm">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            <span>Memuat Smart Preview...</span>
          </div>
        )}

        {activeSharpness && activeAnalysis && (
          <div
            title={`Skor Ketajaman: ${Math.round(activeAnalysis.sharpnessScore)}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-[11px] font-medium text-neutral-200 backdrop-blur-sm"
          >
            <span
              className={`w-2 h-2 rounded-full ${activeSharpness.dotClass}`}
            />
            <span>{activeSharpness.shortLabel}</span>
            <span className="text-[10px] font-mono text-neutral-400">
              {Math.round(activeAnalysis.sharpnessScore)}
            </span>
          </div>
        )}

        {activeBurst && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/85 border border-cyan-400/40 text-[11px] font-semibold text-cyan-200 backdrop-blur-sm">
            <span>
              B{activeBurst.groupId} • {activeBurst.indexInGroup}/
              {activeBurst.totalInGroup}
            </span>
            {activeBurst.isBestShot && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-amber-400 text-neutral-950 text-[10px] font-bold">
                <Crown className="w-2.5 h-2.5" />
                <span>Tertajam</span>
              </span>
            )}
          </div>
        )}
      </div>

      {activeSrc ? (
        <img
          src={activeSrc}
          alt={activePhoto.name}
          decoding="async"
          draggable={false}
          style={{
            imageOrientation: "from-image",
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel})`,
            transformOrigin: "center center",
          }}
          className={`max-w-full max-h-full object-contain p-3 select-none ${
            isDragging ? "" : "transition-transform duration-100 ease-out"
          }`}
        />
      ) : (
        <div className="flex flex-col items-center gap-2.5 text-neutral-500">
          <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
          <span className="text-xs">Menyiapkan preview foto...</span>
        </div>
      )}

      {/* Floating Zoom Control Bar */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
        className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full backdrop-blur-md border shadow-2xl"
      >
        <button
          type="button"
          onClick={zoomOut}
          disabled={zoomLevel <= 0.5}
          title="Zoom Out (-)"
          className="p-1 rounded-full hover:bg-black/15 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <input
          type="range"
          min={0.5}
          max={5}
          step={0.05}
          value={zoomLevel}
          onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
          aria-label="Zoom level"
          className="w-28 h-1.5 accent-emerald-500 cursor-pointer"
        />

        <button
          type="button"
          onClick={zoomIn}
          disabled={zoomLevel >= 5}
          title="Zoom In (+)"
          className="p-1 rounded-full hover:bg-black/15 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <div
          style={{ backgroundColor: "var(--border-strong)" }}
          className="h-3.5 w-px"
        />

        <button
          type="button"
          onClick={resetZoom}
          title="Reset ke Fit (0)"
          style={{ backgroundColor: "var(--bg-elevated)" }}
          className="min-w-[44px] px-2 py-0.5 rounded-full text-[11px] font-mono font-medium transition-colors cursor-pointer"
        >
          {zoomPercentLabel}
        </button>

        <button
          type="button"
          onClick={() => setZoomLevel(2)}
          title="Zoom 200%"
          style={
            zoomLevel === 2
              ? undefined
              : { backgroundColor: "var(--bg-elevated)" }
          }
          className={`px-2 py-0.5 rounded-full text-[11px] font-mono transition-colors cursor-pointer ${
            zoomLevel === 2
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : ""
          }`}
        >
          200%
        </button>

        {shouldLoadFullRes && (
          <span
            title={
              isHdLoaded
                ? "Menampilkan file resolusi asli penuh"
                : "Memuat file resolusi asli..."
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${
              isHdLoaded
                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                : "bg-amber-500/20 text-amber-400 border border-amber-500/40"
            }`}
          >
            HD
          </span>
        )}
      </div>
    </section>
  );
}
