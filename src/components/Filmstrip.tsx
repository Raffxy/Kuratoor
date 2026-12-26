import { useVirtualizer } from "@tanstack/react-virtual";
import { ClipboardPaste, Copy, Crown, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getCachedPreviewSrc, getPreview } from "../lib/tauriApi";
import { useDevelopStore } from "../store/useDevelopStore";
import { useSortStore } from "../store/useSortStore";
import {
  DEFAULT_RECIPE,
  extractRecipePatch,
  isRecipeModified,
} from "../types/develop";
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

const THUMB_SIZE = 92;
const THUMB_GAP = 8;

function FilmstripThumbnail({
  photo,
  originalIndex,
  isActive,
  isEdited,
  decision,
  burstMeta,
  slots,
  startOffset,
  onSelect,
}: {
  photo: PhotoItem;
  originalIndex: number;
  isActive: boolean;
  isEdited: boolean;
  decision: StagedDecision | undefined;
  burstMeta: BurstPhotoMeta | undefined;
  slots: SlotConfig[];
  startOffset: number;
  onSelect: (index: number) => void;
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
        if (!cancelled) {
          setThumbSrc(url);
        }
      })
      .catch(() => {
        // Keep placeholder when thumbnail fails to generate
      });

    return () => {
      cancelled = true;
    };
  }, [photo.path]);

  const slot =
    decision?.kind === "move"
      ? slots.find((s) => s.id === decision.slotId)
      : undefined;

  let statusColor: string | undefined;
  if (decision?.kind === "trash") {
    statusColor = "#ef4444";
  } else if (slot) {
    statusColor = slot.color;
  }

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: `${THUMB_SIZE}px`,
        height: `${THUMB_SIZE}px`,
        transform: `translateX(${startOffset}px)`,
      }}
      className="flex items-center justify-center"
    >
      <button
        type="button"
        onClick={() => onSelect(originalIndex)}
        title={photo.name}
        style={
          statusColor
            ? {
                borderColor: statusColor,
                boxShadow: isActive ? "0 0 0 2px #f5f5f5" : undefined,
              }
            : undefined
        }
        className={`relative w-full h-full rounded-md overflow-hidden border-2 transition-transform cursor-pointer ${
          isActive && !statusColor
            ? "scale-[1.03]"
            : !statusColor
              ? "hover:opacity-95"
              : isActive
                ? "scale-[1.03]"
                : "opacity-90 hover:opacity-100"
        }`}
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={photo.name}
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover"
          />
        ) : (
          <div
            style={{ backgroundColor: "var(--bg-elevated)" }}
            className="w-full h-full animate-pulse"
          />
        )}

        {/* Top cyan accent bar & label for Burst Group */}
        {burstMeta && (
          <>
            <div className="absolute inset-x-0 top-0 h-1 bg-cyan-400" />
            <span
              title={`Grup Burst B${burstMeta.groupId} (${burstMeta.indexInGroup}/${burstMeta.totalInGroup})`}
              className="absolute top-1.5 left-1 px-1 py-0.2 rounded bg-cyan-950/90 border border-cyan-400/40 text-[9px] font-mono font-semibold text-cyan-200 leading-tight"
            >
              B{burstMeta.groupId}•{burstMeta.indexInGroup}/
              {burstMeta.totalInGroup}
            </span>
          </>
        )}

        {/* Best Shot crown badge */}
        {burstMeta?.isBestShot && (
          <span
            title="Foto tertajam di grup burst ini"
            className="absolute bottom-2 left-1 inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-400/95 text-neutral-950 text-[8.5px] font-bold leading-tight shadow"
          >
            <Crown className="w-2.5 h-2.5 shrink-0" />
            <span>Tertajam</span>
          </span>
        )}

        {/* Purple ✦ Develop Edited Badge */}
        {isEdited && (
          <span
            title="Foto memiliki resep edit Develop"
            className="absolute bottom-2 right-1 w-4 h-4 rounded bg-purple-600/95 border border-purple-300/40 text-white text-[10px] leading-none flex items-center justify-center shadow"
          >
            ✦
          </span>
        )}

        {decision && (
          <div
            style={{ backgroundColor: statusColor }}
            className="absolute inset-x-0 bottom-0 h-1.5"
          />
        )}

        {decision?.kind === "trash" && (
          <span className="absolute top-1.5 right-1 w-4 h-4 rounded bg-red-600/90 text-white flex items-center justify-center">
            <Trash2 className="w-2.5 h-2.5" />
          </span>
        )}

        {decision?.kind === "move" && slot && (
          <span
            style={{ backgroundColor: slot.color }}
            className="absolute top-1.5 right-1 px-1 rounded text-[10px] font-bold text-neutral-950 leading-tight"
          >
            {slot.key}
          </span>
        )}
      </button>
    </div>
  );
}

export function Filmstrip() {
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const filterMode = useSortStore((s) => s.filterMode);
  const queue = useSortStore((s) => s.queue);
  const slots = useSortStore((s) => s.slots);
  const burstMap = useSortStore((s) => s.burstMap);
  const onlyBurstMode = useSortStore((s) => s.onlyBurstMode);
  const setIndex = useSortStore((s) => s.setIndex);

  const appTab = useDevelopStore((s) => s.appTab);
  const developFilter = useDevelopStore((s) => s.developFilter);
  const recipes = useDevelopStore((s) => s.recipes);
  const clipboardRecipe = useDevelopStore((s) => s.clipboardRecipe);
  const setClipboardRecipe = useDevelopStore((s) => s.setClipboardRecipe);
  const updateRecipe = useDevelopStore((s) => s.updateRecipe);
  const resetRecipe = useDevelopStore((s) => s.resetRecipe);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = useMemo<VisibleEntry[]>(() => {
    return photos
      .map((photo, originalIndex) => ({ photo, originalIndex }))
      .filter(({ photo }) => {
        if (appTab === "develop") {
          if (developFilter === "slot1") {
            const dec = queue[photo.path];
            return dec?.kind === "move" && dec.slotId === 1;
          }
          if (developFilter === "edited") {
            return isRecipeModified(recipes[photo.path]);
          }
          return true;
        }
        if (onlyBurstMode && !(photo.path in burstMap)) return false;
        if (filterMode === "pending") return photo.path in queue;
        if (filterMode === "unsorted") return !(photo.path in queue);
        return true;
      });
  }, [
    photos,
    appTab,
    developFilter,
    recipes,
    filterMode,
    queue,
    onlyBurstMode,
    burstMap,
  ]);

  const virtualizer = useVirtualizer({
    count: visibleEntries.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => THUMB_SIZE + THUMB_GAP,
    horizontal: true,
    overscan: 3,
  });

  // Auto-scroll filmstrip to keep currentIndex centered
  useEffect(() => {
    if (visibleEntries.length === 0) return;
    const targetIdx = visibleEntries.findIndex(
      (entry) => entry.originalIndex === currentIndex,
    );
    if (targetIdx !== -1) {
      virtualizer.scrollToIndex(targetIdx, {
        align: "center",
        behavior: "smooth",
      });
    }
  }, [currentIndex, visibleEntries, virtualizer]);

  if (photos.length === 0) {
    return (
      <footer
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
        className="h-28 shrink-0 border-t flex items-center justify-center text-xs select-none"
      >
        Filmstrip akan muncul setelah folder foto dimuat
      </footer>
    );
  }

  if (visibleEntries.length === 0) {
    return (
      <footer
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
        className="h-28 shrink-0 border-t flex items-center justify-center text-xs select-none"
      >
        Tidak ada foto yang cocok dengan filter saat ini
      </footer>
    );
  }

  const activePhoto = photos[currentIndex];
  const activeModified = activePhoto
    ? isRecipeModified(recipes[activePhoto.path])
    : false;

  const handleQuickCopy = () => {
    if (!activePhoto) return;
    const src = recipes[activePhoto.path] ?? DEFAULT_RECIPE;
    const sections = ["light", "color", "hsl", "lut", "effects"] as const;
    setClipboardRecipe({
      recipe: extractRecipePatch(src, [...sections]),
      sections: [...sections],
    });
  };

  const handleQuickPaste = () => {
    if (!activePhoto || !clipboardRecipe) return;
    updateRecipe(activePhoto.path, clipboardRecipe.recipe);
  };

  return (
    <footer
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
      }}
      className="h-28 shrink-0 border-t px-3 py-2 flex items-center gap-2.5 select-none"
    >
      {/* Quick Copy / Paste / Reset vertical strip in Develop tab */}
      {appTab === "develop" && (
        <div
          style={{ borderColor: "var(--border-color)" }}
          className="shrink-0 pr-2.5 border-r h-full flex flex-col justify-center gap-1"
        >
          <button
            type="button"
            disabled={!activePhoto}
            onClick={handleQuickCopy}
            title="Salin cepat warna & efek (tanpa crop)"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
              color: "var(--text-secondary)",
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-2.5 h-2.5" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            disabled={!activePhoto || !clipboardRecipe}
            onClick={handleQuickPaste}
            title="Tempel pengaturan edit"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
              color: "var(--text-secondary)",
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <ClipboardPaste className="w-2.5 h-2.5" />
            <span>Paste</span>
          </button>
          <button
            type="button"
            disabled={!activePhoto || !activeModified}
            onClick={() => activePhoto && resetRecipe(activePhoto.path)}
            title="Reset edit foto aktif"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Reset</span>
          </button>
        </div>
      )}

      <div
        ref={scrollParentRef}
        className="flex-1 min-w-0 h-full overflow-x-auto overflow-y-hidden"
      >
        <div
          style={{
            width: `${virtualizer.getTotalSize()}px`,
            height: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((virtualItem) => {
            const entry = visibleEntries[virtualItem.index];
            if (!entry) return null;

            return (
              <FilmstripThumbnail
                key={entry.photo.path}
                photo={entry.photo}
                originalIndex={entry.originalIndex}
                isActive={entry.originalIndex === currentIndex}
                isEdited={isRecipeModified(recipes[entry.photo.path])}
                decision={queue[entry.photo.path]}
                burstMeta={burstMap[entry.photo.path]}
                slots={slots}
                startOffset={virtualItem.start}
                onSelect={setIndex}
              />
            );
          })}
        </div>
      </div>
    </footer>
  );
}
