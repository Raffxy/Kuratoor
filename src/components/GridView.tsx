import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Check,
  CheckSquare,
  Crown,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCachedPreviewSrc, getPreview } from "../lib/tauriApi";
import { useSettingsStore } from "../store/useSettingsStore";
import { useSortStore } from "../store/useSortStore";
import type {
  BurstPhotoMeta,
  PhotoItem,
  SlotConfig,
  StagedDecision,
} from "../types/photo";

interface VisibleEntry {
  photo: PhotoItem;
  originalIndex: number;
}

interface MarqueeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GRID_GAP = 12;
const GRID_PADDING = 16;
const DRAG_THRESHOLD_PX = 6;
const AUTO_SCROLL_EDGE_PX = 48;
const AUTO_SCROLL_MAX_SPEED = 18;
const CAPTION_HEIGHT_PX = 32;

function GridCard({
  photo,
  originalIndex,
  isSelected,
  isActive,
  decision,
  burstMeta,
  slots,
  onCardClick,
  onCardDoubleClick,
  onSelectGroupRejects,
}: {
  photo: PhotoItem;
  originalIndex: number;
  isSelected: boolean;
  isActive: boolean;
  decision: StagedDecision | undefined;
  burstMeta: BurstPhotoMeta | undefined;
  slots: SlotConfig[];
  onCardClick: (e: React.MouseEvent, originalIndex: number) => void;
  onCardDoubleClick: (originalIndex: number) => void;
  onSelectGroupRejects: (groupId: number) => void;
}) {
  const [thumbSrc, setThumbSrc] = useState<string | undefined>(() =>
    getCachedPreviewSrc(photo.path, "thumb"),
  );

  useEffect(() => {
    const cached = getCachedPreviewSrc(photo.path, "thumb");
    if (cached) {
      setThumbSrc(cached);
      return;
    }

    setThumbSrc(undefined);
    let cancelled = false;
    void getPreview(photo.path, "thumb")
      .then((url) => {
        if (!cancelled) setThumbSrc(url);
      })
      .catch(() => {
        // Leave placeholder skeleton on failure
      });

    return () => {
      cancelled = true;
    };
  }, [photo.path]);

  const slot =
    decision?.kind === "move"
      ? slots.find((s) => s.id === decision.slotId)
      : undefined;

  let badgeColor: string | undefined;
  if (decision?.kind === "trash") {
    badgeColor = "#ef4444";
  } else if (slot) {
    badgeColor = slot.color;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => onCardClick(e, originalIndex)}
      onDoubleClick={() => onCardDoubleClick(originalIndex)}
      draggable={false}
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: isSelected
          ? "#3b82f6"
          : isActive
            ? "#10b981"
            : "var(--border-color)",
      }}
      className={`group relative rounded-lg border-2 overflow-hidden flex flex-col cursor-pointer transition-colors select-none ${
        isSelected ? "ring-2 ring-blue-500/40" : ""
      }`}
    >
      <div
        style={{ backgroundColor: "var(--bg-app)" }}
        className="relative aspect-square w-full overflow-hidden select-none"
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={photo.name}
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover select-none pointer-events-none"
          />
        ) : (
          <div
            style={{ backgroundColor: "var(--bg-elevated)" }}
            className="w-full h-full animate-pulse pointer-events-none"
          />
        )}

        {/* Top cyan accent bar for Burst Group */}
        {burstMeta && (
          <div className="absolute inset-x-0 top-0 h-1 bg-cyan-400 pointer-events-none" />
        )}

        {/* Multi-select checkbox (always subtly visible on hover, solid blue when selected) */}
        <div
          className={`absolute top-2.5 left-2 w-5 h-5 rounded-full flex items-center justify-center border transition-all pointer-events-none ${
            isSelected
              ? "bg-blue-500 border-blue-300 text-white opacity-100 scale-100 shadow"
              : "bg-black/45 border-white/50 text-white/0 opacity-0 group-hover:opacity-100 group-hover:text-white/70 scale-95 group-hover:scale-100"
          }`}
        >
          <Check className="w-3 h-3 stroke-[3]" />
        </div>

        {/* Staging status badge */}
        {decision?.kind === "trash" && (
          <span className="absolute top-2.5 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600/90 text-white text-[10px] font-bold shadow pointer-events-none">
            <Trash2 className="w-3 h-3" />
            <span>Bin</span>
          </span>
        )}
        {decision?.kind === "move" && slot && (
          <span
            style={{ backgroundColor: slot.color }}
            className="absolute top-2.5 right-2 px-1.5 py-0.5 rounded text-[10px] font-bold text-neutral-950 shadow pointer-events-none"
          >
            {slot.key} • {slot.name}
          </span>
        )}

        {/* Burst group index pill (bottom-left) */}
        {burstMeta && (
          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-cyan-950/90 border border-cyan-400/40 text-cyan-200 text-[10px] font-mono font-semibold shadow pointer-events-none">
            B{burstMeta.groupId} • {burstMeta.indexInGroup}/
            {burstMeta.totalInGroup}
          </span>
        )}

        {/* Best shot crown badge (bottom-right) */}
        {burstMeta?.isBestShot && (
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-neutral-950 text-[10px] font-bold shadow pointer-events-none">
            <Crown className="w-3 h-3 shrink-0" />
            <span>Tertajam</span>
          </span>
        )}

        {/* Bottom color accent bar if staged */}
        {badgeColor && (
          <div
            style={{ backgroundColor: badgeColor }}
            className="absolute inset-x-0 bottom-0 h-1 pointer-events-none"
          />
        )}
      </div>

      <div className="px-2 py-1.5 flex items-center justify-between gap-1.5 select-none">
        <p
          title={photo.name}
          style={{ color: "var(--text-secondary)" }}
          className="text-[11px] truncate font-medium pointer-events-none flex-1 min-w-0"
        >
          {photo.name}
        </p>

        {burstMeta && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSelectGroupRejects(burstMeta.groupId);
            }}
            title={`Pilih semua foto di Grup B${burstMeta.groupId} kecuali Tertajam`}
            className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/35 text-[9.5px] font-semibold text-cyan-300 transition-colors cursor-pointer"
          >
            Pilih Sisa B{burstMeta.groupId}
          </button>
        )}
      </div>
    </div>
  );
}

export function GridView() {
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const filterMode = useSortStore((s) => s.filterMode);
  const queue = useSortStore((s) => s.queue);
  const slots = useSortStore((s) => s.slots);
  const burstGroups = useSortStore((s) => s.burstGroups);
  const burstMap = useSortStore((s) => s.burstMap);
  const onlyBurstMode = useSortStore((s) => s.onlyBurstMode);
  const selectedPaths = useSortStore((s) => s.selectedPaths);
  const selectPhoto = useSortStore((s) => s.selectPhoto);
  const selectAllVisible = useSortStore((s) => s.selectAllVisible);
  const setSelectedPaths = useSortStore((s) => s.setSelectedPaths);
  const clearSelection = useSortStore((s) => s.clearSelection);
  const setIndex = useSortStore((s) => s.setIndex);
  const setViewMode = useSortStore((s) => s.setViewMode);
  const stageBatch = useSortStore((s) => s.stageBatch);
  const unstageBatch = useSortStore((s) => s.unstageBatch);

  const gridColumns = useSettingsStore((s) => s.gridColumns);
  const setGridColumns = useSettingsStore((s) => s.setGridColumns);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [marqueeBox, setMarqueeBox] = useState<MarqueeBox | null>(null);

  // Refs for marquee drag state so listeners never suffer stale closures
  const justDraggedRef = useRef(false);
  const dragStateRef = useRef<{
    active: boolean;
    dragging: boolean;
    startClientX: number;
    startClientY: number;
    startContentX: number;
    startContentY: number;
    lastClientX: number;
    lastClientY: number;
    baseSelection: string[];
  } | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = scrollParentRef.current;
    if (!el) return;

    const updateWidth = () => {
      setContainerWidth(Math.max(320, el.clientWidth));
    };
    updateWidth();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibleEntries = useMemo<VisibleEntry[]>(() => {
    return photos
      .map((photo, originalIndex) => ({ photo, originalIndex }))
      .filter(({ photo }) => {
        if (onlyBurstMode && !(photo.path in burstMap)) return false;
        if (filterMode === "pending") return photo.path in queue;
        if (filterMode === "unsorted") return !(photo.path in queue);
        return true;
      });
  }, [photos, filterMode, queue, onlyBurstMode, burstMap]);

  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);

  const rowCount = Math.ceil(visibleEntries.length / gridColumns);
  const innerWidth = Math.max(200, containerWidth - GRID_PADDING * 2);
  const cardWidth = Math.max(
    100,
    (innerWidth - GRID_GAP * (gridColumns - 1)) / gridColumns,
  );
  const cardHeight = cardWidth + CAPTION_HEIGHT_PX;
  const estimatedRowHeight = Math.round(cardHeight + GRID_GAP);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: 2,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [gridColumns, estimatedRowHeight, rowVirtualizer]);

  // Keep latest geometry & entries in refs for global mousemove/RAF updates
  const layoutRef = useRef({
    visibleEntries,
    gridColumns,
    cardWidth,
    cardHeight,
    rowStride: estimatedRowHeight,
    rowCount,
  });
  layoutRef.current = {
    visibleEntries,
    gridColumns,
    cardWidth,
    cardHeight,
    rowStride: estimatedRowHeight,
    rowCount,
  };

  const updateMarqueeSelection = useCallback(
    (clientX: number, clientY: number) => {
      const container = scrollParentRef.current;
      const drag = dragStateRef.current;
      if (!container || !drag || !drag.dragging) return;

      const rect = container.getBoundingClientRect();
      // Coordinates relative to the inner padded content wrapper
      const currentContentX =
        clientX - rect.left + container.scrollLeft - GRID_PADDING;
      const currentContentY =
        clientY - rect.top + container.scrollTop - GRID_PADDING;

      const left = Math.min(drag.startContentX, currentContentX);
      const top = Math.min(drag.startContentY, currentContentY);
      const right = Math.max(drag.startContentX, currentContentX);
      const bottom = Math.max(drag.startContentY, currentContentY);

      setMarqueeBox({
        left,
        top,
        width: right - left,
        height: bottom - top,
      });

      const {
        visibleEntries: entries,
        gridColumns: cols,
        cardWidth: cw,
        cardHeight: ch,
        rowStride,
        rowCount: rCount,
      } = layoutRef.current;

      if (entries.length === 0 || cols <= 0 || rCount <= 0) return;

      const colStride = cw + GRID_GAP;
      const minCol = Math.max(0, Math.floor(left / colStride));
      const maxCol = Math.min(cols - 1, Math.floor(right / colStride));
      const minRow = Math.max(0, Math.floor(top / rowStride));
      const maxRow = Math.min(rCount - 1, Math.floor(bottom / rowStride));

      const nextSet = new Set(drag.baseSelection);

      for (let r = minRow; r <= maxRow; r++) {
        const itemTop = r * rowStride;
        const itemBottom = itemTop + ch;
        if (itemBottom < top || itemTop > bottom) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const itemLeft = c * colStride;
          const itemRight = itemLeft + cw;
          if (itemRight < left || itemLeft > right) continue;

          const idx = r * cols + c;
          const entry = entries[idx];
          if (entry) {
            nextSet.add(entry.photo.path);
          }
        }
      }

      setSelectedPaths(Array.from(nextSet));
    },
    [setSelectedPaths],
  );

  const stopAutoScroll = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const stepAutoScroll = useCallback(() => {
    const container = scrollParentRef.current;
    const drag = dragStateRef.current;
    if (!container || !drag || !drag.dragging) {
      stopAutoScroll();
      return;
    }

    const rect = container.getBoundingClientRect();
    let deltaY = 0;

    if (drag.lastClientY < rect.top + AUTO_SCROLL_EDGE_PX) {
      const dist = Math.min(
        AUTO_SCROLL_EDGE_PX,
        rect.top + AUTO_SCROLL_EDGE_PX - drag.lastClientY,
      );
      deltaY = -Math.ceil((dist / AUTO_SCROLL_EDGE_PX) * AUTO_SCROLL_MAX_SPEED);
    } else if (drag.lastClientY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
      const dist = Math.min(
        AUTO_SCROLL_EDGE_PX,
        drag.lastClientY - (rect.bottom - AUTO_SCROLL_EDGE_PX),
      );
      deltaY = Math.ceil((dist / AUTO_SCROLL_EDGE_PX) * AUTO_SCROLL_MAX_SPEED);
    }

    if (deltaY !== 0) {
      const prevScrollTop = container.scrollTop;
      container.scrollTop += deltaY;
      if (container.scrollTop !== prevScrollTop) {
        updateMarqueeSelection(drag.lastClientX, drag.lastClientY);
      }
    }

    rafRef.current = window.requestAnimationFrame(stepAutoScroll);
  }, [stopAutoScroll, updateMarqueeSelection]);

  const cleanupListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopAutoScroll();
      cleanupListenersRef.current?.();
    };
  }, [stopAutoScroll]);

  const handleContainerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const container = scrollParentRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const startContentX =
      e.clientX - rect.left + container.scrollLeft - GRID_PADDING;
    const startContentY =
      e.clientY - rect.top + container.scrollTop - GRID_PADDING;

    dragStateRef.current = {
      active: true,
      dragging: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startContentX,
      startContentY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      baseSelection: [...useSortStore.getState().selectedPaths],
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const drag = dragStateRef.current;
      if (!drag || !drag.active) return;

      drag.lastClientX = moveEvent.clientX;
      drag.lastClientY = moveEvent.clientY;

      if (!drag.dragging) {
        const dx = moveEvent.clientX - drag.startClientX;
        const dy = moveEvent.clientY - drag.startClientY;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
          return;
        }
        drag.dragging = true;
        rafRef.current = window.requestAnimationFrame(stepAutoScroll);
      }

      moveEvent.preventDefault();
      updateMarqueeSelection(moveEvent.clientX, moveEvent.clientY);
    };

    const handleMouseUp = () => {
      const drag = dragStateRef.current;
      if (drag?.dragging) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 0);
      }

      dragStateRef.current = null;
      setMarqueeBox(null);
      stopAutoScroll();
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      cleanupListenersRef.current = null;
    };

    cleanupListenersRef.current?.();
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    cleanupListenersRef.current = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  };

  const handleCardClick = (e: React.MouseEvent, originalIndex: number) => {
    if (justDraggedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (e.shiftKey) {
      selectPhoto(originalIndex, "range");
    } else {
      // Plain click (or Ctrl+Click) always toggles without clearing other selections
      selectPhoto(originalIndex, "toggle");
    }
  };

  const handleCardDoubleClick = (originalIndex: number) => {
    if (justDraggedRef.current) return;
    setIndex(originalIndex);
    setViewMode("single");
  };

  const handleSelectAll = () => {
    selectAllVisible(visibleEntries.map((entry) => entry.photo.path));
  };

  // Select all non-best-shot photos in a single burst group (merged into current selection)
  const handleSelectGroupRejects = useCallback(
    (groupId: number) => {
      const group = burstGroups.find((g) => g.groupId === groupId);
      if (!group) return;
      const rejects = group.paths.filter((p) => p !== group.bestShotPath);
      if (rejects.length === 0) return;

      const current = useSortStore.getState().selectedPaths;
      const merged = Array.from(new Set([...current, ...rejects]));
      setSelectedPaths(merged);
    },
    [burstGroups, setSelectedPaths],
  );

  // Select all non-best-shot photos across all currently visible burst groups
  const handleSelectAllBurstRejects = useCallback(() => {
    const visiblePathSet = new Set(visibleEntries.map((e) => e.photo.path));
    const rejects: string[] = [];
    for (const group of burstGroups) {
      for (const path of group.paths) {
        if (path !== group.bestShotPath && visiblePathSet.has(path)) {
          rejects.push(path);
        }
      }
    }
    setSelectedPaths(rejects);
  }, [burstGroups, visibleEntries, setSelectedPaths]);

  return (
    <section
      style={{ backgroundColor: "var(--bg-app)" }}
      className="relative flex-1 min-w-0 h-full flex flex-col overflow-hidden select-none"
    >
      {/* Mini header toolbar */}
      <div
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
        }}
        className="shrink-0 h-11 px-4 border-b flex items-center justify-between gap-3 select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleSelectAll}
            disabled={visibleEntries.length === 0}
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium disabled:opacity-40 cursor-pointer shrink-0"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Pilih Semua</span>
          </button>

          <button
            type="button"
            onClick={clearSelection}
            disabled={selectedPaths.length === 0}
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-secondary)",
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Batal Pilih</span>
          </button>

          {burstGroups.length > 0 && (
            <button
              type="button"
              onClick={handleSelectAllBurstRejects}
              title="Pilih otomatis semua foto dalam grup burst kecuali foto Tertajam di tiap grup (siap tekan X untuk buang)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Pilih Semua Kecuali Tertajam</span>
            </button>
          )}

          <span
            style={{ color: "var(--text-muted)" }}
            className="text-xs font-mono truncate"
          >
            {selectedPaths.length > 0
              ? `${selectedPaths.length} terpilih dari ${visibleEntries.length} foto`
              : `${visibleEntries.length} foto • Klik: Toggle • Shift+Klik: Rentang • Seret: Blok`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            style={{ color: "var(--text-muted)" }}
            className="text-[11px]"
          >
            Kolom
          </span>
          <input
            type="range"
            min={3}
            max={8}
            step={1}
            value={gridColumns}
            onChange={(e) => setGridColumns(Number(e.target.value))}
            className="w-24 accent-emerald-500 cursor-pointer"
          />
          <span
            style={{ color: "var(--text-primary)" }}
            className="text-xs font-mono w-4 text-center"
          >
            {gridColumns}
          </span>
        </div>
      </div>

      {/* Virtualized grid body with rubber-band marquee selection */}
      {visibleEntries.length === 0 ? (
        <div
          style={{ color: "var(--text-muted)" }}
          className="flex-1 flex items-center justify-center text-xs"
        >
          Tidak ada foto yang cocok dengan filter saat ini
        </div>
      ) : (
        <div
          ref={scrollParentRef}
          onMouseDown={handleContainerMouseDown}
          className="flex-1 min-h-0 overflow-y-auto select-none"
          style={{ padding: `${GRID_PADDING}px` }}
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
              paddingBottom: selectedPaths.length > 0 ? "72px" : "0px",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const startIdx = virtualRow.index * gridColumns;
              const rowItems = visibleEntries.slice(
                startIdx,
                startIdx + gridColumns,
              );

              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                    display: "grid",
                    gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                    gap: `${GRID_GAP}px`,
                  }}
                >
                  {rowItems.map((entry) => (
                    <GridCard
                      key={entry.photo.path}
                      photo={entry.photo}
                      originalIndex={entry.originalIndex}
                      isSelected={selectedSet.has(entry.photo.path)}
                      isActive={entry.originalIndex === currentIndex}
                      decision={queue[entry.photo.path]}
                      burstMeta={burstMap[entry.photo.path]}
                      slots={slots}
                      onCardClick={handleCardClick}
                      onCardDoubleClick={handleCardDoubleClick}
                      onSelectGroupRejects={handleSelectGroupRejects}
                    />
                  ))}
                </div>
              );
            })}

            {/* Marquee / Rubber-Band Selection Box */}
            {marqueeBox && (
              <div
                style={{
                  position: "absolute",
                  left: `${marqueeBox.left}px`,
                  top: `${marqueeBox.top}px`,
                  width: `${marqueeBox.width}px`,
                  height: `${marqueeBox.height}px`,
                }}
                className="z-20 border border-sky-400 bg-sky-500/15 rounded-xs pointer-events-none"
              />
            )}
          </div>
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedPaths.length > 0 && (
        <div
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full border shadow-2xl backdrop-blur-md"
        >
          <span className="text-xs font-semibold px-2 text-blue-400 font-mono">
            {selectedPaths.length} dipilih
          </span>

          <div
            style={{ backgroundColor: "var(--border-strong)" }}
            className="h-4 w-px"
          />

          {slots.map((slot) => (
            <button
              key={slot.id}
              type="button"
              disabled={!slot.destDir}
              onClick={() =>
                stageBatch(selectedPaths, {
                  kind: "move",
                  slotId: slot.id,
                  destDir: slot.destDir,
                })
              }
              title={`Tandai ${selectedPaths.length} foto ke ${slot.name} (${slot.key})`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-neutral-950 transition-transform hover:scale-105 disabled:opacity-40 cursor-pointer"
              style={{ backgroundColor: slot.color }}
            >
              <span>{slot.key}</span>
              <span className="hidden sm:inline">{slot.name}</span>
            </button>
          ))}

          <div
            style={{ backgroundColor: "var(--border-strong)" }}
            className="h-4 w-px"
          />

          <button
            type="button"
            onClick={() => stageBatch(selectedPaths, { kind: "trash" })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            title="Buang semua foto terpilih ke Recycle Bin (X)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Buang (X)</span>
          </button>

          <button
            type="button"
            onClick={() => unstageBatch(selectedPaths)}
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer"
            title="Reset tanda foto terpilih (U)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset (U)</span>
          </button>

          <button
            type="button"
            onClick={clearSelection}
            style={{ color: "var(--text-muted)" }}
            className="p-1 rounded-full hover:bg-black/20 transition-colors cursor-pointer"
            title="Batal Seleksi (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </section>
  );
}
