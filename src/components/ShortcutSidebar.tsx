import {
  AlertTriangle,
  Calendar,
  Camera,
  FileImage,
  FolderCog,
  Keyboard,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  checkSameDrive,
  getCachedPhotoExif,
  getPhotoExif,
  pickFolder,
} from "../lib/tauriApi";
import { useSortStore } from "../store/useSortStore";
import type { PhotoExif } from "../types/photo";
import { HistogramPanel } from "./HistogramPanel";

const SHORTCUT_HINTS: { keys: string; desc: string }[] = [
  { keys: "← / →", desc: "Foto sebelumnya / berikutnya" },
  { keys: "1 – 5", desc: "Tandai ke slot tujuan" },
  { keys: "X / Del", desc: "Buang ke Recycle Bin" },
  { keys: "U / Bksp", desc: "Batalkan tanda foto aktif" },
  { keys: "D", desc: "Pindah Sortir / Tab Develop" },
  { keys: "G", desc: "Toggle Mode Grid" },
  { keys: "Ctrl+A", desc: "Pilih semua (Grid)" },
  { keys: "+ / - / 0", desc: "Zoom In / Out / Fit" },
  { keys: "Spasi", desc: "Toggle Zoom 250%" },
  { keys: "B", desc: "Bandingkan Side-by-Side" },
  { keys: "Ctrl+Z / Y", desc: "Undo / Redo" },
  { keys: "Ctrl+,", desc: "Buka Pengaturan" },
];

function formatBytesToMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(ms: number): string {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

function orientationBadgeClass(label: string): string {
  if (label === "Portrait") {
    return "bg-purple-500/15 text-purple-300 border-purple-500/35";
  }
  if (label === "Landscape") {
    return "bg-sky-500/15 text-sky-300 border-sky-500/35";
  }
  return "bg-neutral-500/15 text-neutral-300 border-neutral-500/35";
}

export function ShortcutSidebar() {
  const sourceDir = useSortStore((s) => s.sourceDir);
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const slots = useSortStore((s) => s.slots);
  const queue = useSortStore((s) => s.queue);
  const updateSlot = useSortStore((s) => s.updateSlot);
  const stageCurrent = useSortStore((s) => s.stageCurrent);

  const [sameDriveMap, setSameDriveMap] = useState<Record<number, boolean>>({});

  const activePhoto = photos[currentIndex];
  const [exif, setExif] = useState<PhotoExif | null>(() =>
    activePhoto ? (getCachedPhotoExif(activePhoto.path) ?? null) : null,
  );
  const [isLoadingExif, setIsLoadingExif] = useState(false);

  // Count staged items per slot + trash
  const { slotCounts, trashCount } = useMemo(() => {
    const counts: Record<number, number> = {};
    let trash = 0;
    for (const decision of Object.values(queue)) {
      if (decision.kind === "trash") {
        trash += 1;
      } else {
        counts[decision.slotId] = (counts[decision.slotId] ?? 0) + 1;
      }
    }
    return { slotCounts: counts, trashCount: trash };
  }, [queue]);

  // Check whether each slot's destination is on the same drive/partition as sourceDir
  useEffect(() => {
    let cancelled = false;
    if (!sourceDir) {
      setSameDriveMap({});
      return;
    }

    async function verifyDrives() {
      const entries = await Promise.all(
        slots.map(async (slot) => {
          if (!slot.destDir) return [slot.id, true] as const;
          try {
            const same = await checkSameDrive(sourceDir!, slot.destDir);
            return [slot.id, same] as const;
          } catch {
            return [slot.id, true] as const;
          }
        }),
      );
      if (!cancelled) {
        setSameDriveMap(Object.fromEntries(entries));
      }
    }

    void verifyDrives();
    return () => {
      cancelled = true;
    };
  }, [sourceDir, slots]);

  // Load EXIF metadata asynchronously whenever activePhoto changes
  useEffect(() => {
    if (!activePhoto) {
      setExif(null);
      setIsLoadingExif(false);
      return;
    }

    const cached = getCachedPhotoExif(activePhoto.path);
    if (cached) {
      setExif(cached);
      setIsLoadingExif(false);
      return;
    }

    setExif(null);
    setIsLoadingExif(true);
    let cancelled = false;

    void getPhotoExif(activePhoto.path)
      .then((data) => {
        if (!cancelled) {
          setExif(data);
          setIsLoadingExif(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setExif(null);
          setIsLoadingExif(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activePhoto?.path]);

  const handleEditSlotFolder = async (slotId: number) => {
    const chosen = await pickFolder();
    if (chosen) {
      updateSlot(slotId, { destDir: chosen });
    }
  };

  const exposureParts = exif
    ? [exif.focalLength, exif.aperture, exif.shutterSpeed, exif.iso].filter(
        (v): v is string => Boolean(v),
      )
    : [];

  const hasExifMetadata = Boolean(
    exif &&
      (exif.camera ||
        exif.lens ||
        exposureParts.length > 0 ||
        exif.dateTaken),
  );

  return (
    <aside
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
        color: "var(--text-primary)",
      }}
      className="w-80 shrink-0 h-full border-l flex flex-col overflow-y-auto select-none"
    >
      {/* Section 1: Slots 1-5 */}
      <div
        style={{ borderColor: "var(--border-color)" }}
        className="p-3.5 border-b"
      >
        <div className="flex items-center justify-between mb-2.5">
          <h2
            style={{ color: "var(--text-muted)" }}
            className="text-[11px] font-semibold uppercase tracking-wider"
          >
            Slot Tujuan (1–5)
          </h2>
          {trashCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[11px] font-medium text-red-400">
              <Trash2 className="w-3 h-3" />
              <span>{trashCount}</span>
            </span>
          )}
        </div>

        <div className="space-y-2">
          {slots.map((slot) => {
            const count = slotCounts[slot.id] ?? 0;
            const isSameDrive = sameDriveMap[slot.id] ?? true;

            return (
              <div
                key={slot.id}
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-color)",
                }}
                className="group rounded-lg border p-2.5 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!activePhoto || !slot.destDir}
                    onClick={() =>
                      stageCurrent({
                        kind: "move",
                        slotId: slot.id,
                        destDir: slot.destDir,
                      })
                    }
                    className="flex items-center gap-2 min-w-0 flex-1 text-left disabled:opacity-60 cursor-pointer disabled:cursor-default"
                    title={
                      activePhoto
                        ? `Tandai foto aktif ke ${slot.name} (${slot.key})`
                        : slot.name
                    }
                  >
                    <span
                      style={{ backgroundColor: slot.color }}
                      className="w-5 h-5 rounded text-[11px] font-bold text-neutral-950 flex items-center justify-center shrink-0"
                    >
                      {slot.key}
                    </span>
                    <span
                      style={{ color: "var(--text-primary)" }}
                      className="text-xs font-medium truncate"
                    >
                      {slot.name}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {count > 0 && (
                      <span
                        style={{
                          backgroundColor: "var(--bg-elevated)",
                          borderColor: `${slot.color}55`,
                          color: slot.color,
                        }}
                        className="px-1.5 py-0.5 rounded border text-[11px] font-mono font-semibold"
                      >
                        {count}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleEditSlotFolder(slot.id)}
                      title="Ubah folder tujuan"
                      style={{ color: "var(--text-muted)" }}
                      className="p-1 rounded hover:bg-black/15 transition-colors cursor-pointer"
                    >
                      <FolderCog className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p
                    title={slot.destDir || "Belum diatur"}
                    style={{ color: "var(--text-muted)" }}
                    className="text-[11px] font-mono truncate flex-1"
                  >
                    {slot.destDir || "Belum diatur"}
                  </p>

                  {!isSameDrive && slot.destDir && (
                    <span
                      title="Folder tujuan berada di partisi/drive berbeda. Pemindahan akan menggunakan salin & hapus (lebih lambat)."
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-medium text-amber-400 shrink-0"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      <span>Lintas Partisi</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: Histogram RGB & Sharpness / Blur Indicator */}
      <HistogramPanel filePath={activePhoto?.path} />

      {/* Section 3: Active Photo Info & EXIF */}
      <div
        style={{ borderColor: "var(--border-color)" }}
        className="p-3.5 border-b"
      >
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5">
            <FileImage
              style={{ color: "var(--text-muted)" }}
              className="w-3.5 h-3.5"
            />
            <h2
              style={{ color: "var(--text-muted)" }}
              className="text-[11px] font-semibold uppercase tracking-wider"
            >
              Info File &amp; EXIF
            </h2>
          </div>

          {activePhoto && exif && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${orientationBadgeClass(
                exif.orientationLabel,
              )}`}
            >
              {exif.orientationLabel}
            </span>
          )}
        </div>

        {activePhoto ? (
          <div className="space-y-2.5 text-xs">
            <div>
              <p
                style={{ color: "var(--text-muted)" }}
                className="text-[10px]"
              >
                Nama File
              </p>
              <p
                title={activePhoto.name}
                style={{ color: "var(--text-primary)" }}
                className="font-medium truncate"
              >
                {activePhoto.name}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <p
                  style={{ color: "var(--text-muted)" }}
                  className="text-[10px]"
                >
                  Dimensi
                </p>
                {isLoadingExif ? (
                  <div
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                    className="h-3.5 w-20 mt-0.5 rounded animate-pulse"
                  />
                ) : (
                  <p
                    style={{ color: "var(--text-secondary)" }}
                    className="font-mono text-[11px]"
                  >
                    {exif?.width && exif?.height
                      ? `${exif.width} × ${exif.height} px`
                      : "-"}
                  </p>
                )}
              </div>

              <div>
                <p
                  style={{ color: "var(--text-muted)" }}
                  className="text-[10px]"
                >
                  Ukuran &amp; Format
                </p>
                <p
                  style={{ color: "var(--text-secondary)" }}
                  className="font-mono text-[11px]"
                >
                  {formatBytesToMB(activePhoto.size)} •{" "}
                  {activePhoto.extension.toUpperCase()}
                </p>
              </div>
            </div>

            {isLoadingExif ? (
              <div
                style={{ borderColor: "var(--border-color)" }}
                className="space-y-1.5 pt-1 border-t"
              >
                <div
                  style={{ backgroundColor: "var(--bg-elevated)" }}
                  className="h-3 w-40 rounded animate-pulse"
                />
                <div
                  style={{ backgroundColor: "var(--bg-elevated)" }}
                  className="h-3 w-48 rounded animate-pulse"
                />
              </div>
            ) : hasExifMetadata && exif ? (
              <div
                style={{ borderColor: "var(--border-color)" }}
                className="space-y-2 pt-2 border-t"
              >
                {(exif.camera || exif.lens) && (
                  <div className="flex items-start gap-2">
                    <Camera
                      style={{ color: "var(--text-muted)" }}
                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      {exif.camera && (
                        <p
                          title={exif.camera}
                          style={{ color: "var(--text-primary)" }}
                          className="text-[11px] font-medium truncate"
                        >
                          {exif.camera}
                        </p>
                      )}
                      {exif.lens && (
                        <p
                          title={exif.lens}
                          style={{ color: "var(--text-muted)" }}
                          className="text-[11px] truncate"
                        >
                          {exif.lens}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {exposureParts.length > 0 && (
                  <div
                    style={{
                      backgroundColor: "var(--bg-app)",
                      borderColor: "var(--border-color)",
                      color: "var(--text-primary)",
                    }}
                    className="rounded-md border px-2.5 py-1.5 font-mono text-[11px] tracking-tight"
                  >
                    {exposureParts.join("  •  ")}
                  </div>
                )}

                <div
                  style={{ color: "var(--text-muted)" }}
                  className="flex items-center gap-2 text-[11px]"
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {exif.dateTaken ?? formatDate(activePhoto.modifiedAt)}
                  </span>
                </div>
              </div>
            ) : (
              <div
                style={{ borderColor: "var(--border-color)" }}
                className="pt-2 border-t space-y-1"
              >
                <p
                  style={{ color: "var(--text-muted)" }}
                  className="text-[11px] italic"
                >
                  Tidak ada data EXIF
                </p>
                <div
                  style={{ color: "var(--text-muted)" }}
                  className="flex items-center gap-2 text-[11px]"
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>{formatDate(activePhoto.modifiedAt)}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p style={{ color: "var(--text-muted)" }} className="text-xs">
            Tidak ada foto dipilih.
          </p>
        )}
      </div>

      {/* Section 3: Keyboard Shortcut Cheatsheet */}
      <div className="p-3.5">
        <div className="flex items-center gap-1.5 mb-2.5">
          <Keyboard
            style={{ color: "var(--text-muted)" }}
            className="w-3.5 h-3.5"
          />
          <h2
            style={{ color: "var(--text-muted)" }}
            className="text-[11px] font-semibold uppercase tracking-wider"
          >
            Pintasan Keyboard
          </h2>
        </div>

        <ul className="space-y-1.5">
          {SHORTCUT_HINTS.map((hint) => (
            <li
              key={hint.keys}
              className="flex items-center justify-between gap-2 text-[11px]"
            >
              <span style={{ color: "var(--text-muted)" }}>{hint.desc}</span>
              <kbd
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
                className="px-1.5 py-0.5 rounded border font-mono text-[10px] shrink-0"
              >
                {hint.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
