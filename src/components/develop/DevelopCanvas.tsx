import {
  Check,
  ChevronsLeftRight,
  FolderOpen,
  ImageOff,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getCachedPreviewSrc,
  getPhotoSrc,
  getPreview,
  loadLutData,
  prefetchPreviews,
} from "../../lib/tauriApi";
import { DevelopWebGLEngine } from "../../lib/webglEngine";
import { useDevelopStore } from "../../store/useDevelopStore";
import { useSortStore } from "../../store/useSortStore";
import {
  createDefaultCrop,
  type CropRect,
  type EditRecipe,
  type LiveHistogramData,
} from "../../types/develop";

interface DevelopCanvasProps {
  activePhotoPath: string | undefined;
  activePhotoName: string | undefined;
  activeRecipe: EditRecipe;
  onLiveHistogram: (data: LiveHistogramData | null) => void;
  onImageAspectChange: (aspect: number) => void;
  onOpenFolder: () => void;
  isScanning: boolean;
}

type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "move";

const HANDLE_LIST: {
  id: Exclude<ResizeHandle, "move">;
  posClass: string;
  cursor: string;
}[] = [
  { id: "nw", posClass: "-top-1.5 -left-1.5", cursor: "cursor-nwse-resize" },
  {
    id: "n",
    posClass: "-top-1.5 left-1/2 -translate-x-1/2",
    cursor: "cursor-ns-resize",
  },
  { id: "ne", posClass: "-top-1.5 -right-1.5", cursor: "cursor-nesw-resize" },
  {
    id: "e",
    posClass: "top-1/2 -right-1.5 -translate-y-1/2",
    cursor: "cursor-ew-resize",
  },
  { id: "se", posClass: "-bottom-1.5 -right-1.5", cursor: "cursor-nwse-resize" },
  {
    id: "s",
    posClass: "-bottom-1.5 left-1/2 -translate-x-1/2",
    cursor: "cursor-ns-resize",
  },
  { id: "sw", posClass: "-bottom-1.5 -left-1.5", cursor: "cursor-nesw-resize" },
  {
    id: "w",
    posClass: "top-1/2 -left-1.5 -translate-y-1/2",
    cursor: "cursor-ew-resize",
  },
];

function getNormalizedAspectLock(
  aspectOption: string | null,
  rotatedImageAspect: number,
): number | null {
  if (!aspectOption) return null;
  let target = rotatedImageAspect;
  if (aspectOption !== "original") {
    const [wStr, hStr] = aspectOption.split(":");
    const rw = parseFloat(wStr);
    const rh = parseFloat(hStr);
    if (rw > 0 && rh > 0) target = rw / rh;
  }
  return target / Math.max(0.05, rotatedImageAspect);
}

export function DevelopCanvas({
  activePhotoPath,
  activePhotoName,
  activeRecipe,
  onLiveHistogram,
  onImageAspectChange,
  onOpenFolder,
  isScanning,
}: DevelopCanvasProps) {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const zoomLevel = useSortStore((s) => s.zoomLevel);
  const setZoomLevel = useSortStore((s) => s.setZoomLevel);
  const zoomIn = useSortStore((s) => s.zoomIn);
  const zoomOut = useSortStore((s) => s.zoomOut);
  const resetZoom = useSortStore((s) => s.resetZoom);

  const splitCompare = useDevelopStore((s) => s.splitCompare);
  const splitPosition = useDevelopStore((s) => s.splitPosition);
  const setSplitPosition = useDevelopStore((s) => s.setSplitPosition);
  const showOriginal = useDevelopStore((s) => s.showOriginal);
  const cropMode = useDevelopStore((s) => s.cropMode);
  const setCropMode = useDevelopStore((s) => s.setCropMode);
  const updateRecipe = useDevelopStore((s) => s.updateRecipe);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DevelopWebGLEngine | null>(null);

  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });
  const [rawDims, setRawDims] = useState({ width: 1600, height: 1067 });
  const [isImageReady, setIsImageReady] = useState(false);
  const [isHdLoaded, setIsHdLoaded] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [lutReadyTick, setLutReadyTick] = useState(0);
  const [contextRestoredTick, setContextRestoredTick] = useState(0);
  const hasCanvasMounted = Boolean(sourceDir && activePhotoPath);

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const histTimerRef = useRef<number | null>(null);
  const lastHistComputeRef = useRef<number>(0);

  // Measure viewport container
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        width: Math.max(200, el.clientWidth - 32),
        height: Math.max(200, el.clientHeight - 64),
      });
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sourceDir, activePhotoPath]);

  // Initialize & dispose WebGL2 engine (with automatic GPU sleep recovery callback)
  useEffect(() => {
    if (!hasCanvasMounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new DevelopWebGLEngine(canvas, () => {
        setContextRestoredTick((n) => n + 1);
      });
      engineRef.current = engine;
      setWebglError(null);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : String(err));
    }
    return () => {
      if (histTimerRef.current !== null) {
        window.clearTimeout(histTimerRef.current);
      }
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [sourceDir, hasCanvasMounted]);

  // Prefetch neighbors
  useEffect(() => {
    if (photos.length === 0) return;
    const t = window.setTimeout(() => {
      const targets: string[] = [];
      for (const offset of [1, 2, 3, -1]) {
        const item = photos[currentIndex + offset];
        if (item) targets.push(item.path);
      }
      if (targets.length > 0) void prefetchPreviews(targets);
    }, 80);
    return () => window.clearTimeout(t);
  }, [photos, currentIndex]);

  // Reset pan when photo changes, cropMode activates, or zoom <= 1
  useEffect(() => {
    if (zoomLevel <= 1 || cropMode) {
      setPan({ x: 0, y: 0 });
      setIsPanning(false);
    }
  }, [zoomLevel, cropMode]);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setIsPanning(false);
    setIsHdLoaded(false);
  }, [activePhotoPath]);

  // Load 1600px preview texture immediately on photo switch
  useEffect(() => {
    const engine = engineRef.current;
    if (!activePhotoPath || !engine) {
      setIsImageReady(false);
      onLiveHistogram(null);
      return;
    }

    let cancelled = false;
    setIsImageReady(false);

    const uploadFromUrl = (url: string, isFullRes: boolean) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (cancelled || !engineRef.current) return;
        engineRef.current.setImage(img);
        setRawDims({
          width: img.naturalWidth || 1600,
          height: img.naturalHeight || 1067,
        });
        setIsImageReady(true);
        setIsHdLoaded(isFullRes);
      };
      img.src = url;
    };

    const cachedPreview = getCachedPreviewSrc(activePhotoPath, "preview");
    if (cachedPreview) {
      uploadFromUrl(cachedPreview, false);
    } else {
      const cachedThumb = getCachedPreviewSrc(activePhotoPath, "thumb");
      if (cachedThumb) {
        uploadFromUrl(cachedThumb, false);
      }
      void getPreview(activePhotoPath, "preview")
        .then((previewUrl) => {
          if (!cancelled) uploadFromUrl(previewUrl, false);
        })
        .catch(() => {
          if (!cancelled) uploadFromUrl(getPhotoSrc(activePhotoPath), true);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [activePhotoPath, hasCanvasMounted, onLiveHistogram]);

  // Upgrade WebGL texture seamlessly to full-resolution original when zoomLevel > 1.5
  useEffect(() => {
    if (!activePhotoPath || zoomLevel <= 1.5 || isHdLoaded) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled || !engineRef.current) return;
      engineRef.current.setImage(img);
      setRawDims({
        width: img.naturalWidth || 1600,
        height: img.naturalHeight || 1067,
      });
      setIsHdLoaded(true);
    };
    img.src = getPhotoSrc(activePhotoPath);
    return () => {
      cancelled = true;
    };
  }, [activePhotoPath, zoomLevel, isHdLoaded]);

  // Load 3D LUT texture when recipe.lutPath changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const lutPath = activeRecipe.lutPath;

    if (!lutPath) {
      if (engine.getCurrentLutPath() !== null) {
        engine.uploadIdentityLut();
        setLutReadyTick((n) => n + 1);
      }
      return;
    }

    if (engine.getCurrentLutPath() === lutPath) return;

    let cancelled = false;
    void loadLutData(lutPath)
      .then((data) => {
        if (cancelled || !engineRef.current) return;
        engineRef.current.uploadLutTexture(lutPath, data);
        setLutReadyTick((n) => n + 1);
      })
      .catch(() => {
        if (!cancelled && engineRef.current) {
          engineRef.current.uploadIdentityLut();
          setLutReadyTick((n) => n + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeRecipe.lutPath, hasCanvasMounted]);

  // Compute rotated base aspect ratio & fitted canvas dimensions
  const rot = ((activeRecipe.rotate90 % 360) + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  const baseW = swapped ? rawDims.height : rawDims.width;
  const baseH = swapped ? rawDims.width : rawDims.height;
  const rotatedAspect = Math.max(0.1, baseW / Math.max(1, baseH));

  useEffect(() => {
    onImageAspectChange(rotatedAspect);
  }, [rotatedAspect, onImageAspectChange]);

  const displayAspect = cropMode
    ? rotatedAspect
    : Math.max(
        0.1,
        (baseW * Math.max(0.02, activeRecipe.crop.width)) /
          Math.max(1, baseH * Math.max(0.02, activeRecipe.crop.height)),
      );

  let fittedW = viewportSize.width;
  let fittedH = fittedW / displayAspect;
  if (fittedH > viewportSize.height) {
    fittedH = viewportSize.height;
    fittedW = fittedH * displayAspect;
  }
  fittedW = Math.max(64, Math.round(fittedW));
  fittedH = Math.max(64, Math.round(fittedH));

  // Render WebGL2 frame at 60fps + throttled (~60ms) Live Histogram readout
  useEffect(() => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas || !isImageReady) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPxW = Math.max(64, Math.round(fittedW * dpr));
    const targetPxH = Math.max(64, Math.round(fittedH * dpr));
    if (canvas.width !== targetPxW || canvas.height !== targetPxH) {
      canvas.width = targetPxW;
      canvas.height = targetPxH;
    }

    engine.render({
      recipe: activeRecipe,
      cropMode,
      splitCompare: splitCompare && !cropMode,
      splitPosition,
      showOriginal,
    });

    const runHistogram = () => {
      if (!engineRef.current) return;
      lastHistComputeRef.current = performance.now();
      const data = engineRef.current.computeLiveHistogram(activeRecipe);
      onLiveHistogram(data);
    };

    const elapsed = performance.now() - lastHistComputeRef.current;
    if (histTimerRef.current !== null) {
      window.clearTimeout(histTimerRef.current);
      histTimerRef.current = null;
    }

    if (elapsed >= 60) {
      runHistogram();
    } else {
      histTimerRef.current = window.setTimeout(runHistogram, 60 - elapsed);
    }
  }, [
    activeRecipe,
    cropMode,
    splitCompare,
    splitPosition,
    showOriginal,
    isImageReady,
    isHdLoaded,
    lutReadyTick,
    contextRestoredTick,
    fittedW,
    fittedH,
    onLiveHistogram,
  ]);

  // Split handle drag
  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const wrapper = frameWrapperRef.current;
    if (!wrapper) return;

    const updateSplit = (clientX: number) => {
      const rect = wrapper.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pos = (clientX - rect.left) / rect.width;
      setSplitPosition(pos);
    };
    updateSplit(e.clientX);

    const onMove = (ev: PointerEvent) => updateSplit(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Interactive Crop drag / 8-handle resize with aspect-ratio lock
  const startCropInteraction = useCallback(
    (e: React.PointerEvent, handle: ResizeHandle) => {
      e.stopPropagation();
      e.preventDefault();
      if (!activePhotoPath) return;
      const wrapper = frameWrapperRef.current;
      if (!wrapper) return;

      const rect = wrapper.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const initial: CropRect = { ...activeRecipe.crop };
      const normLock = getNormalizedAspectLock(
        initial.aspectRatio,
        rotatedAspect,
      );

      let movedTicks = 0;
      useDevelopStore.temporal.getState().resume();

      const onMove = (ev: PointerEvent) => {
        const dx = (ev.clientX - startClientX) / rect.width;
        const dy = (ev.clientY - startClientY) / rect.height;

        const minSize = 0.05;
        let nx = initial.x;
        let ny = initial.y;
        let nw = initial.width;
        let nh = initial.height;

        if (handle === "move") {
          nx = Math.max(0, Math.min(1 - nw, initial.x + dx));
          ny = Math.max(0, Math.min(1 - nh, initial.y + dy));
        } else {
          let left = initial.x;
          let right = initial.x + initial.width;
          let top = initial.y;
          let bottom = initial.y + initial.height;

          if (handle.includes("w")) {
            left = Math.max(0, Math.min(right - minSize, left + dx));
          }
          if (handle.includes("e")) {
            right = Math.min(1, Math.max(left + minSize, right + dx));
          }
          if (handle.includes("n")) {
            top = Math.max(0, Math.min(bottom - minSize, top + dy));
          }
          if (handle.includes("s")) {
            bottom = Math.min(1, Math.max(top + minSize, bottom + dy));
          }

          nw = right - left;
          nh = bottom - top;
          nx = left;
          ny = top;

          if (normLock) {
            if (handle === "n" || handle === "s") {
              nw = nh * normLock;
              const centerX = initial.x + initial.width * 0.5;
              if (nw > 1) {
                nw = 1;
                nh = nw / normLock;
                if (handle === "n") ny = bottom - nh;
              }
              nx = Math.max(0, Math.min(1 - nw, centerX - nw * 0.5));
            } else {
              nh = nw / normLock;
              if (handle === "e" || handle === "w") {
                const centerY = initial.y + initial.height * 0.5;
                if (nh > 1) {
                  nh = 1;
                  nw = nh * normLock;
                  if (handle === "w") nx = right - nw;
                }
                ny = Math.max(0, Math.min(1 - nh, centerY - nh * 0.5));
              } else {
                // Corner handle
                const maxAllowedH = handle.includes("n") ? bottom : 1 - top;
                if (nh > maxAllowedH) {
                  nh = maxAllowedH;
                  nw = nh * normLock;
                  if (handle.includes("w")) {
                    nx = right - nw;
                  }
                }
                if (handle.includes("n")) {
                  ny = bottom - nh;
                }
              }
            }
          }
        }

        updateRecipe(activePhotoPath, {
          crop: {
            x: nx,
            y: ny,
            width: nw,
            height: nh,
            aspectRatio: initial.aspectRatio,
          },
        });

        movedTicks += 1;
        if (movedTicks === 1) {
          useDevelopStore.temporal.getState().pause();
        }
      };

      const onUp = () => {
        useDevelopStore.temporal.getState().resume();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [activePhotoPath, activeRecipe.crop, rotatedAspect, updateRecipe],
  );

  // Canvas drag-to-pan (when zoomLevel > 1 and not in cropMode)
  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || cropMode || zoomLevel <= 1) return;
    setIsPanning(true);
    panStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  };

  const handleViewportMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    setPan({
      x: panStartRef.current.originX + (e.clientX - panStartRef.current.startX),
      y: panStartRef.current.originY + (e.clientY - panStartRef.current.startY),
    });
  };

  const handleViewportMouseUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!activePhotoPath || cropMode) return;
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoomLevel(zoomLevel + delta);
  };

  if (!sourceDir) {
    return (
      <section
        ref={viewportRef}
        style={{ backgroundColor: "var(--bg-app)" }}
        className="flex-1 min-w-0 h-full flex items-center justify-center p-8"
      >
        <div
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-color)",
          }}
          className="max-w-md w-full border rounded-xl p-8 text-center flex flex-col items-center gap-4 shadow-2xl"
        >
          <FolderOpen className="w-10 h-10 text-emerald-500" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Tab Develop (WebGL2)</h2>
            <p
              style={{ color: "var(--text-muted)" }}
              className="text-xs leading-relaxed"
            >
              Buka folder foto terlebih dahulu untuk mengedit warna, 3D LUT
              `.cube`, HSL, Crop, dan Batch Export non-destruktif.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFolder}
            disabled={isScanning}
            className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-semibold text-xs cursor-pointer"
          >
            {isScanning ? "Memindai..." : "Pilih Folder Foto"}
          </button>
        </div>
      </section>
    );
  }

  if (!activePhotoPath) {
    return (
      <section
        ref={viewportRef}
        style={{
          backgroundColor: "var(--bg-app)",
          color: "var(--text-muted)",
        }}
        className="flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-2 p-8 text-center"
      >
        <ImageOff className="w-9 h-9 opacity-40" />
        <p className="text-xs">
          Tidak ada foto yang cocok dengan filter Develop saat ini.
        </p>
      </section>
    );
  }

  const effectiveZoom = cropMode ? 1 : zoomLevel;
  const zoomPercentLabel =
    effectiveZoom === 1 ? "Fit" : `${Math.round(effectiveZoom * 100)}%`;

  return (
    <section
      ref={viewportRef}
      onMouseDown={handleViewportMouseDown}
      onMouseMove={handleViewportMouseMove}
      onMouseUp={handleViewportMouseUp}
      onMouseLeave={handleViewportMouseUp}
      onWheel={handleWheel}
      style={{ backgroundColor: "var(--bg-app)" }}
      className={`relative flex-1 min-w-0 h-full overflow-hidden flex items-center justify-center select-none ${
        !cropMode && effectiveZoom > 1
          ? isPanning
            ? "cursor-grabbing"
            : "cursor-grab"
          : ""
      }`}
    >
      {webglError && (
        <div className="absolute top-4 left-4 z-30 rounded-lg bg-red-950/80 border border-red-500/40 px-3 py-2 text-xs text-red-200">
          {webglError}
        </div>
      )}

      {/* Top status pills */}
      <div className="absolute top-3 left-3 z-20 pointer-events-none flex items-center gap-2">
        {activePhotoName && (
          <span className="px-2.5 py-1 rounded-full bg-black/65 border border-white/10 text-[11px] text-neutral-200 backdrop-blur-sm">
            {activePhotoName}
          </span>
        )}
        {showOriginal && (
          <span className="px-2.5 py-1 rounded-full bg-amber-500 text-neutral-950 text-[11px] font-bold shadow">
            BEFORE (Asli)
          </span>
        )}
      </div>

      {/* Fitted Canvas Wrapper (exact aspect ratio for 1:1 Split & Crop alignment) */}
      <div
        ref={frameWrapperRef}
        style={{
          width: `${fittedW}px`,
          height: `${fittedH}px`,
          transform: cropMode
            ? undefined
            : `translate(${pan.x}px, ${pan.y}px) scale(${effectiveZoom})`,
          transformOrigin: "center center",
        }}
        className={`relative shadow-2xl ${
          isPanning ? "" : "transition-transform duration-75 ease-out"
        }`}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full block rounded-xs"
        />

        {!isImageReady && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
          </div>
        )}

        {/* Split Before/After Draggable Divider */}
        {splitCompare && !cropMode && (
          <>
            <span className="absolute top-3 left-3 z-20 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-bold tracking-wider text-neutral-200 pointer-events-none">
              BEFORE
            </span>
            <span className="absolute top-3 right-3 z-20 px-2 py-0.5 rounded bg-emerald-500/90 text-neutral-950 text-[10px] font-bold tracking-wider pointer-events-none">
              AFTER
            </span>

            <div
              style={{ left: `${splitPosition * 100}%` }}
              onPointerDown={handleSplitPointerDown}
              className="absolute inset-y-0 -translate-x-1/2 w-5 z-20 cursor-ew-resize flex items-center justify-center"
            >
              <div className="h-full w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]" />
              <div className="absolute w-7 h-7 rounded-full bg-white text-neutral-900 shadow-lg flex items-center justify-center border border-neutral-300">
                <ChevronsLeftRight className="w-3.5 h-3.5" />
              </div>
            </div>
          </>
        )}

        {/* Interactive Crop Overlay (Rule of Thirds + 8 Resize Handles) */}
        {cropMode && (
          <div className="absolute inset-0 overflow-hidden z-20">
            <div
              onPointerDown={(e) => startCropInteraction(e, "move")}
              style={{
                left: `${activeRecipe.crop.x * 100}%`,
                top: `${activeRecipe.crop.y * 100}%`,
                width: `${activeRecipe.crop.width * 100}%`,
                height: `${activeRecipe.crop.height * 100}%`,
                boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.62)",
              }}
              className="absolute border-2 border-white cursor-move"
            >
              {/* Rule of Thirds 3x3 Grid */}
              <div className="absolute inset-0 grid grid-cols-3 pointer-events-none">
                <div className="border-r border-white/40" />
                <div className="border-r border-white/40" />
                <div />
              </div>
              <div className="absolute inset-0 grid grid-rows-3 pointer-events-none">
                <div className="border-b border-white/40" />
                <div className="border-b border-white/40" />
                <div />
              </div>

              {/* 8 Resize Handles */}
              {HANDLE_LIST.map((h) => (
                <div
                  key={h.id}
                  onPointerDown={(e) => startCropInteraction(e, h.id)}
                  className={`absolute w-3 h-3 rounded-xs bg-white border border-neutral-900 shadow ${h.posClass} ${h.cursor}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Floating Bar: Crop Action Bar OR Zoom Control Bar */}
      {cropMode ? (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 rounded-full border shadow-2xl backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => setCropMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-semibold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Terapkan Crop (Enter)</span>
          </button>
          <button
            type="button"
            onClick={() =>
              updateRecipe(activePhotoPath, {
                crop: createDefaultCrop(),
                straighten: 0,
              })
            }
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
            }}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full border text-xs font-medium cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      ) : (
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
            aria-label="Develop zoom level"
            className="w-28 h-1.5 accent-emerald-500 cursor-pointer"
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

          <div
            style={{ backgroundColor: "var(--border-strong)" }}
            className="h-3.5 w-px"
          />

          <button
            type="button"
            onClick={resetZoom}
            title="Reset ke Fit (0)"
            style={{ backgroundColor: "var(--bg-elevated)" }}
            className="min-w-[44px] px-2 py-0.5 rounded-full text-[11px] font-mono font-medium cursor-pointer"
          >
            {zoomPercentLabel}
          </button>

          <button
            type="button"
            onClick={() => setZoomLevel(2)}
            style={
              zoomLevel === 2
                ? undefined
                : { backgroundColor: "var(--bg-elevated)" }
            }
            className={`px-2 py-0.5 rounded-full text-[11px] font-mono cursor-pointer ${
              zoomLevel === 2
                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                : ""
            }`}
          >
            200%
          </button>

          {zoomLevel > 1.5 && (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                isHdLoaded
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                  : "bg-amber-500/20 text-amber-400 border border-amber-500/40"
              }`}
            >
              HD
            </span>
          )}
        </div>
      )}
    </section>
  );
}
