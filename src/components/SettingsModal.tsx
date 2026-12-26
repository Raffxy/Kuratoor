import {
  Check,
  Eraser,
  Laptop,
  Loader2,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { clearCache, getCacheSize } from "../lib/tauriApi";
import {
  useSettingsStore,
  type AppTheme,
} from "../store/useSettingsStore";
import { useSortStore } from "../store/useSortStore";

type SettingsTab = "appearance" | "autosave" | "workflow" | "analysis";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lastSavedLabel: string | null;
  isSavingSession: boolean;
  onSaveSessionNow: () => Promise<boolean>;
}

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: "appearance", label: "Tampilan", icon: <Palette className="w-4 h-4" /> },
  {
    id: "autosave",
    label: "Auto-Save & Sesi",
    icon: <Save className="w-4 h-4" />,
  },
  {
    id: "workflow",
    label: "Sortir & Navigasi",
    icon: <SlidersHorizontal className="w-4 h-4" />,
  },
  {
    id: "analysis",
    label: "Analisis & Cache",
    icon: <Sparkles className="w-4 h-4" />,
  },
];

const THEME_OPTIONS: {
  value: AppTheme;
  label: string;
  desc: string;
  previewBg: string;
  previewSurface: string;
  icon: React.ReactNode;
}[] = [
  {
    value: "dark",
    label: "Dark Netral",
    desc: "#121212 — standar kurasi foto",
    previewBg: "#121212",
    previewSurface: "#1e1e1e",
    icon: <Moon className="w-3.5 h-3.5" />,
  },
  {
    value: "oled",
    label: "OLED Black",
    desc: "#000000 — kontras hitam pekat",
    previewBg: "#000000",
    previewSurface: "#111111",
    icon: <Moon className="w-3.5 h-3.5 fill-current" />,
  },
  {
    value: "light",
    label: "Light",
    desc: "#f5f5f5 — ruangan terang",
    previewBg: "#f5f5f5",
    previewSurface: "#ffffff",
    icon: <Sun className="w-3.5 h-3.5" />,
  },
  {
    value: "system",
    label: "Ikuti Sistem",
    desc: "Otomatis sesuai tema OS",
    previewBg: "linear-gradient(135deg, #121212 50%, #f5f5f5 50%)",
    previewSurface: "#6b7280",
    icon: <Laptop className="w-3.5 h-3.5" />,
  },
];

const INTERVAL_PRESETS = [1, 2, 5, 10, 15];
const ZOOM_STEP_OPTIONS = [0.15, 0.25, 0.5];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div
      style={{
        backgroundColor: "var(--bg-app)",
        borderColor: "var(--border-color)",
      }}
      className="flex items-center justify-between gap-4 rounded-lg border p-3.5"
    >
      <div className="space-y-0.5">
        <p
          style={{ color: "var(--text-primary)" }}
          className="text-xs font-medium"
        >
          {title}
        </p>
        <p
          style={{ color: "var(--text-muted)" }}
          className="text-[11px] leading-relaxed"
        >
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
          checked ? "bg-emerald-500" : "bg-neutral-600"
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5.5" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsModal({
  isOpen,
  onClose,
  lastSavedLabel,
  isSavingSession,
  onSaveSessionNow,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const [isLoadingCache, setIsLoadingCache] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [saveJustDone, setSaveJustDone] = useState(false);

  const sourceDir = useSortStore((s) => s.sourceDir);

  const theme = useSettingsStore((s) => s.theme);
  const autoSaveEnabled = useSettingsStore((s) => s.autoSaveEnabled);
  const autoSaveIntervalMinutes = useSettingsStore(
    (s) => s.autoSaveIntervalMinutes,
  );
  const autoAdvance = useSettingsStore((s) => s.autoAdvance);
  const defaultSyncZoom = useSettingsStore((s) => s.defaultSyncZoom);
  const zoomStep = useSettingsStore((s) => s.zoomStep);
  const gridColumns = useSettingsStore((s) => s.gridColumns);
  const blurThreshold = useSettingsStore((s) => s.blurThreshold);
  const burstMaxGapSeconds = useSettingsStore((s) => s.burstMaxGapSeconds);
  const burstSimilarityThreshold = useSettingsStore(
    (s) => s.burstSimilarityThreshold,
  );

  const setTheme = useSettingsStore((s) => s.setTheme);
  const setAutoSaveEnabled = useSettingsStore((s) => s.setAutoSaveEnabled);
  const setAutoSaveIntervalMinutes = useSettingsStore(
    (s) => s.setAutoSaveIntervalMinutes,
  );
  const setAutoAdvance = useSettingsStore((s) => s.setAutoAdvance);
  const setDefaultSyncZoom = useSettingsStore((s) => s.setDefaultSyncZoom);
  const setZoomStep = useSettingsStore((s) => s.setZoomStep);
  const setGridColumns = useSettingsStore((s) => s.setGridColumns);
  const setBlurThreshold = useSettingsStore((s) => s.setBlurThreshold);
  const setBurstMaxGapSeconds = useSettingsStore(
    (s) => s.setBurstMaxGapSeconds,
  );
  const setBurstSimilarityThreshold = useSettingsStore(
    (s) => s.setBurstSimilarityThreshold,
  );
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  useEffect(() => {
    if (!isOpen || activeTab !== "analysis") return;
    let cancelled = false;
    setIsLoadingCache(true);
    void getCacheSize()
      .then((size) => {
        if (!cancelled) setCacheBytes(size);
      })
      .catch(() => {
        if (!cancelled) setCacheBytes(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCache(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (!cacheCleared) return;
    const t = window.setTimeout(() => setCacheCleared(false), 2000);
    return () => window.clearTimeout(t);
  }, [cacheCleared]);

  useEffect(() => {
    if (!saveJustDone) return;
    const t = window.setTimeout(() => setSaveJustDone(false), 2000);
    return () => window.clearTimeout(t);
  }, [saveJustDone]);

  if (!isOpen) return null;

  const handleClearCache = async () => {
    setIsClearingCache(true);
    try {
      await clearCache();
      setCacheCleared(true);
      const nextSize = await getCacheSize();
      setCacheBytes(nextSize);
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleManualSave = async () => {
    const ok = await onSaveSessionNow();
    if (ok) {
      setSaveJustDone(true);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
        className="w-full max-w-3xl h-[540px] max-h-[88vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div
          style={{ borderColor: "var(--border-color)" }}
          className="px-5 py-3.5 border-b flex items-center justify-between shrink-0"
        >
          <div>
            <h2 className="text-sm font-semibold">Pengaturan Kuratoor</h2>
            <p style={{ color: "var(--text-muted)" }} className="text-[11px]">
              Semua perubahan tersimpan otomatis di perangkat ini
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ color: "var(--text-muted)" }}
            className="p-1.5 rounded-md hover:bg-black/15 transition-colors cursor-pointer"
            title="Tutup (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content: Left tabs + Right body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <nav
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="w-52 shrink-0 border-r p-3 space-y-1 overflow-y-auto"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                          borderColor: "var(--border-strong)",
                        }
                      : {
                          color: "var(--text-muted)",
                          borderColor: "transparent",
                        }
                  }
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer text-left"
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 min-w-0 p-5 overflow-y-auto space-y-5">
            {activeTab === "appearance" && (
              <>
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider opacity-70">
                    Tema Warna
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    {THEME_OPTIONS.map((opt) => {
                      const active = theme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setTheme(opt.value)}
                          style={{
                            backgroundColor: "var(--bg-app)",
                            borderColor: active
                              ? "#10b981"
                              : "var(--border-color)",
                          }}
                          className="rounded-lg border-2 p-3 text-left transition-all cursor-pointer flex flex-col gap-2"
                        >
                          <div
                            style={{ background: opt.previewBg }}
                            className="h-12 w-full rounded border border-black/20 flex items-center justify-center p-2"
                          >
                            <div
                              style={{ backgroundColor: opt.previewSurface }}
                              className="w-full h-full rounded-sm opacity-90 border border-white/10"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              {opt.icon}
                              <span>{opt.label}</span>
                            </div>
                            {active && (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            )}
                          </div>
                          <p
                            style={{ color: "var(--text-muted)" }}
                            className="text-[11px]"
                          >
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium">
                        Jumlah Kolom Default Mode Grid
                      </p>
                      <p
                        style={{ color: "var(--text-muted)" }}
                        className="text-[11px]"
                      >
                        Mengatur kepadatan thumbnail pada tampilan Grid (G)
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-emerald-500">
                      {gridColumns} kolom
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={8}
                    step={1}
                    value={gridColumns}
                    onChange={(e) => setGridColumns(Number(e.target.value))}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                  <div
                    style={{ color: "var(--text-muted)" }}
                    className="flex justify-between text-[10px] font-mono"
                  >
                    <span>3</span>
                    <span>5</span>
                    <span>8</span>
                  </div>
                </div>
              </>
            )}

            {activeTab === "autosave" && (
              <>
                <ToggleRow
                  title="Aktifkan Auto-Save Sesi"
                  description="Simpan draf antrean staging secara berkala agar tidak hilang saat aplikasi ditutup."
                  checked={autoSaveEnabled}
                  onChange={setAutoSaveEnabled}
                />

                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium">Interval Auto-Save</p>
                      <p
                        style={{ color: "var(--text-muted)" }}
                        className="text-[11px]"
                      >
                        Rentang 1–60 menit
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={autoSaveIntervalMinutes}
                        disabled={!autoSaveEnabled}
                        onChange={(e) =>
                          setAutoSaveIntervalMinutes(Number(e.target.value))
                        }
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-16 px-2 py-1 rounded border text-xs font-mono text-center disabled:opacity-40"
                      />
                      <span
                        style={{ color: "var(--text-muted)" }}
                        className="text-xs"
                      >
                        menit
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {INTERVAL_PRESETS.map((min) => (
                      <button
                        key={min}
                        type="button"
                        disabled={!autoSaveEnabled}
                        onClick={() => setAutoSaveIntervalMinutes(min)}
                        style={
                          autoSaveIntervalMinutes === min
                            ? undefined
                            : {
                                backgroundColor: "var(--bg-surface)",
                                borderColor: "var(--border-color)",
                                color: "var(--text-muted)",
                              }
                        }
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-40 ${
                          autoSaveIntervalMinutes === min
                            ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-semibold"
                            : ""
                        }`}
                      >
                        {min} mnt
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-xs font-medium">Status Sesi Saat Ini</p>
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="text-[11px]"
                    >
                      {lastSavedLabel
                        ? `Tersimpan ${lastSavedLabel}`
                        : sourceDir
                          ? "Belum ada penyimpanan sesi pada folder ini"
                          : "Buka folder terlebih dahulu"}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!sourceDir || isSavingSession}
                    onClick={() => void handleManualSave()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isSavingSession ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : saveJustDone ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {saveJustDone ? "Tersimpan" : "Simpan Sesi Sekarang"}
                    </span>
                  </button>
                </div>
              </>
            )}

            {activeTab === "workflow" && (
              <>
                <ToggleRow
                  title="Auto-Advance Setelah Menandai"
                  description="Otomatis pindah ke foto berikutnya setelah menekan tombol slot 1–5 atau X/Del."
                  checked={autoAdvance}
                  onChange={setAutoAdvance}
                />

                <ToggleRow
                  title="Default Sync Zoom (Mode Bandingkan)"
                  description="Otomatis sinkronkan zoom dan pan kiri-kanan saat masuk Mode Bandingkan (B)."
                  checked={defaultSyncZoom}
                  onChange={setDefaultSyncZoom}
                />

                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 space-y-2.5"
                >
                  <div>
                    <p className="text-xs font-medium">Zoom Step (+ / -)</p>
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="text-[11px]"
                    >
                      Besar perubahan skala zoom per tekanan tombol atau klik
                    </p>
                  </div>

                  <div className="flex gap-2">
                    {ZOOM_STEP_OPTIONS.map((step) => {
                      const active = zoomStep === step;
                      return (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setZoomStep(step)}
                          style={
                            active
                              ? undefined
                              : {
                                  backgroundColor: "var(--bg-surface)",
                                  borderColor: "var(--border-color)",
                                  color: "var(--text-muted)",
                                }
                          }
                          className={`flex-1 py-2 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                            active
                              ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-semibold"
                              : ""
                          }`}
                        >
                          ±{Math.round(step * 100)}%
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {activeTab === "analysis" && (
              <>
                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 space-y-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium">
                        Sensitivitas Deteksi Blur (Laplacian)
                      </p>
                      <span className="text-xs font-mono text-emerald-500">
                        {blurThreshold}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={400}
                      step={5}
                      value={blurThreshold}
                      onChange={(e) => setBlurThreshold(Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="text-[11px]"
                    >
                      Nilai lebih tinggi menandai lebih banyak foto sebagai
                      kurang tajam pada indikator ketajaman &amp; kanvas.
                    </p>
                  </div>

                  <div
                    style={{ borderColor: "var(--border-color)" }}
                    className="pt-3 border-t grid grid-cols-2 gap-3"
                  >
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium block">
                        Jeda Maks. Burst (detik)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={burstMaxGapSeconds}
                        onChange={(e) =>
                          setBurstMaxGapSeconds(Number(e.target.value))
                        }
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-full px-2.5 py-1.5 rounded border text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium block">
                        Batas Kemiripan dHash
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={32}
                        value={burstSimilarityThreshold}
                        onChange={(e) =>
                          setBurstSimilarityThreshold(Number(e.target.value))
                        }
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                        className="w-full px-2.5 py-1.5 rounded border text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }}
                  className="rounded-lg border p-4 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-xs font-medium">
                      Cache Thumbnail &amp; Preview
                    </p>
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="text-[11px] font-mono"
                    >
                      {isLoadingCache
                        ? "Menghitung ukuran..."
                        : cacheBytes !== null
                          ? `Ukuran saat ini: ${formatBytes(cacheBytes)}`
                          : "Tidak dapat membaca ukuran cache"}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isClearingCache}
                    onClick={() => void handleClearCache()}
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-strong)",
                      color: "var(--text-primary)",
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {isClearingCache ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                    ) : cacheCleared ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Eraser className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {cacheCleared ? "Cache Bersih" : "Bersihkan Cache"}
                    </span>
                  </button>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={resetSettings}
                    style={{
                      borderColor: "var(--border-strong)",
                      color: "var(--text-muted)",
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs hover:text-red-400 hover:border-red-500/40 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset ke Pengaturan Awal</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
