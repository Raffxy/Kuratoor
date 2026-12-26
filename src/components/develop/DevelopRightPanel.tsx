import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useDevelopStore } from "../../store/useDevelopStore";
import {
  createDefaultCrop,
  createDefaultHsl,
  HSL_CHANNELS,
  isCropModified,
  isRecipeModified,
  type CropRect,
  type EditRecipe,
  type HslChannel,
  type LiveHistogramData,
} from "../../types/develop";
import { DevelopSlider } from "./DevelopSlider";

interface DevelopRightPanelProps {
  activePhotoPath: string | undefined;
  activeRecipe: EditRecipe;
  liveHistogram: LiveHistogramData | null;
  imageAspectRatio: number;
  onOpenCopyModal: () => void;
  onPasteRecipe: () => void;
}

const SVG_W = 127;
const SVG_H = 84;

const ASPECT_OPTIONS: { label: string; value: string | null }[] = [
  { label: "Free", value: null },
  { label: "Original", value: "original" },
  { label: "1:1", value: "1:1" },
  { label: "4:5", value: "4:5" },
  { label: "16:9", value: "16:9" },
  { label: "3:2", value: "3:2" },
];

function smoothBins(bins: number[]): number[] {
  const len = bins.length;
  if (len < 3) return bins;
  const out = new Array<number>(len);
  out[0] = (bins[0] * 2 + bins[1]) / 3;
  for (let i = 1; i < len - 1; i++) {
    out[i] = (bins[i - 1] + bins[i] * 2 + bins[i + 1]) / 4;
  }
  out[len - 1] = (bins[len - 2] + bins[len - 1] * 2) / 3;
  return out;
}

function computePeak(channels: number[][]): number {
  let interiorMax = 0;
  let edgeMax = 0;
  for (const bins of channels) {
    for (let i = 0; i < bins.length; i++) {
      const v = bins[i] ?? 0;
      if (i <= 1 || i >= bins.length - 2) {
        if (v > edgeMax) edgeMax = v;
      } else if (v > interiorMax) {
        interiorMax = v;
      }
    }
  }
  return Math.max(interiorMax, edgeMax * 0.35, 1);
}

function buildPaths(rawBins: number[], peak: number) {
  const bins = smoothBins(rawBins);
  if (bins.length === 0) return { area: "", line: "" };
  const stepX = SVG_W / Math.max(1, bins.length - 1);
  const pts: string[] = [];
  for (let i = 0; i < bins.length; i++) {
    const x = (i * stepX).toFixed(2);
    const ratio = Math.min(1, (bins[i] ?? 0) / peak);
    const y = (SVG_H - ratio * (SVG_H - 4)).toFixed(2);
    pts.push(`${x} ${y}`);
  }
  return {
    line: `M ${pts.join(" L ")}`,
    area: `M 0 ${SVG_H} L ${pts.join(" L ")} L ${SVG_W} ${SVG_H} Z`,
  };
}

export function fitCenteredCropForAspect(
  aspectOption: string | null,
  rotatedImageAspect: number,
): CropRect {
  if (!aspectOption) {
    return {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      aspectRatio: null,
    };
  }

  let targetRatio = rotatedImageAspect;
  if (aspectOption !== "original") {
    const [wStr, hStr] = aspectOption.split(":");
    const rw = parseFloat(wStr);
    const rh = parseFloat(hStr);
    if (rw > 0 && rh > 0) {
      targetRatio = rw / rh;
    }
  }

  // Normalized crop (w_norm * rotatedImageAspect) / h_norm == targetRatio
  // => w_norm / h_norm == targetRatio / rotatedImageAspect
  const normRatio = targetRatio / Math.max(0.05, rotatedImageAspect);
  let width = 1;
  let height = 1;
  if (normRatio >= 1) {
    width = 1;
    height = 1 / normRatio;
  } else {
    height = 1;
    width = normRatio;
  }

  return {
    x: (1 - width) * 0.5,
    y: (1 - height) * 0.5,
    width,
    height,
    aspectRatio: aspectOption,
  };
}

function AccordionSection({
  title,
  badge,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{ borderColor: "var(--border-color)" }}
      className="border-b select-none"
    >
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-black/10 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-1.5">
          {isOpen ? (
            <ChevronDown
              style={{ color: "var(--text-muted)" }}
              className="w-3.5 h-3.5"
            />
          ) : (
            <ChevronRight
              style={{ color: "var(--text-muted)" }}
              className="w-3.5 h-3.5"
            />
          )}
          <span
            style={{ color: "var(--text-muted)" }}
            className="text-[11px] font-semibold uppercase tracking-wider"
          >
            {title}
          </span>
        </div>
        {badge}
      </button>

      {isOpen && <div className="px-3.5 pb-3.5 pt-1 space-y-2.5">{children}</div>}
    </div>
  );
}

export function DevelopRightPanel({
  activePhotoPath,
  activeRecipe,
  liveHistogram,
  imageAspectRatio,
  onOpenCopyModal,
  onPasteRecipe,
}: DevelopRightPanelProps) {
  const updateRecipe = useDevelopStore((s) => s.updateRecipe);
  const resetRecipe = useDevelopStore((s) => s.resetRecipe);
  const clipboardRecipe = useDevelopStore((s) => s.clipboardRecipe);
  const cropMode = useDevelopStore((s) => s.cropMode);
  const toggleCropMode = useDevelopStore((s) => s.toggleCropMode);

  const [histMode, setHistMode] = useState<"rgb" | "luma">("rgb");
  const [selectedHsl, setSelectedHsl] = useState<HslChannel>("red");
  const [openSections, setOpenSections] = useState({
    light: true,
    color: true,
    hsl: false,
    effects: false,
    geometry: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const histGeometry = useMemo(() => {
    if (!liveHistogram) return null;
    if (histMode === "luma") {
      const peak = computePeak([liveHistogram.histLuma]);
      return {
        mode: "luma" as const,
        luma: buildPaths(liveHistogram.histLuma, peak),
      };
    }
    const peak = computePeak([
      liveHistogram.histR,
      liveHistogram.histG,
      liveHistogram.histB,
    ]);
    return {
      mode: "rgb" as const,
      r: buildPaths(liveHistogram.histR, peak),
      g: buildPaths(liveHistogram.histG, peak),
      b: buildPaths(liveHistogram.histB, peak),
    };
  }, [liveHistogram, histMode]);

  const disabled = !activePhotoPath;
  const modified = isRecipeModified(activeRecipe);

  const patch = (partial: Partial<EditRecipe>) => {
    if (!activePhotoPath) return;
    updateRecipe(activePhotoPath, partial);
  };

  const currentHslBand = activeRecipe.hsl[selectedHsl];
  const currentChannelMeta = HSL_CHANNELS.find((c) => c.key === selectedHsl)!;

  const updateHslField = (field: "hue" | "sat" | "lum", val: number) => {
    if (!activePhotoPath) return;
    patch({
      hsl: {
        ...activeRecipe.hsl,
        [selectedHsl]: {
          ...currentHslBand,
          [field]: val,
        },
      },
    });
  };

  const hasShadowClip = (liveHistogram?.clippedShadowsPct ?? 0) > 2;
  const hasHighlightClip = (liveHistogram?.clippedHighlightsPct ?? 0) > 2;

  return (
    <aside
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
        color: "var(--text-primary)",
      }}
      className="w-80 shrink-0 h-full border-l flex flex-col overflow-y-auto select-none"
    >
      {/* Live GPU Histogram */}
      <div
        style={{ borderColor: "var(--border-color)" }}
        className="p-3.5 border-b space-y-2"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span
              style={{ color: "var(--text-muted)" }}
              className="text-[11px] font-semibold uppercase tracking-wider"
            >
              Live Histogram
            </span>
          </div>

          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center rounded border p-0.5 text-[10px] font-medium"
          >
            <button
              type="button"
              onClick={() => setHistMode("rgb")}
              style={
                histMode === "rgb"
                  ? {
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--text-primary)",
                    }
                  : { color: "var(--text-muted)" }
              }
              className="px-1.5 py-0.5 rounded-xs cursor-pointer"
            >
              RGB
            </button>
            <button
              type="button"
              onClick={() => setHistMode("luma")}
              style={
                histMode === "luma"
                  ? {
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--text-primary)",
                    }
                  : { color: "var(--text-muted)" }
              }
              className="px-1.5 py-0.5 rounded-xs cursor-pointer"
            >
              Luma
            </button>
          </div>
        </div>

        <div className="relative h-[84px] w-full rounded-lg bg-[#0d0d0d] border border-[#2a2a2a] overflow-hidden">
          <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
            <div className="border-r border-white/[0.06]" />
            <div className="border-r border-white/[0.06]" />
            <div className="border-r border-white/[0.06]" />
            <div />
          </div>

          {histGeometry ? (
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              preserveAspectRatio="none"
              className="w-full h-full block"
            >
              {histGeometry.mode === "rgb" ? (
                <>
                  <g style={{ mixBlendMode: "screen" }}>
                    <path
                      d={histGeometry.r.area}
                      fill="rgba(239, 68, 68, 0.48)"
                    />
                    <path
                      d={histGeometry.r.line}
                      fill="none"
                      stroke="rgba(248, 113, 113, 0.9)"
                      strokeWidth="1"
                    />
                  </g>
                  <g style={{ mixBlendMode: "screen" }}>
                    <path
                      d={histGeometry.g.area}
                      fill="rgba(34, 197, 94, 0.48)"
                    />
                    <path
                      d={histGeometry.g.line}
                      fill="none"
                      stroke="rgba(74, 222, 128, 0.9)"
                      strokeWidth="1"
                    />
                  </g>
                  <g style={{ mixBlendMode: "screen" }}>
                    <path
                      d={histGeometry.b.area}
                      fill="rgba(59, 130, 246, 0.52)"
                    />
                    <path
                      d={histGeometry.b.line}
                      fill="none"
                      stroke="rgba(96, 165, 250, 0.95)"
                      strokeWidth="1"
                    />
                  </g>
                </>
              ) : (
                <>
                  <path
                    d={histGeometry.luma.area}
                    fill="rgba(229, 231, 235, 0.45)"
                  />
                  <path
                    d={histGeometry.luma.line}
                    fill="none"
                    stroke="rgba(245, 245, 245, 0.95)"
                    strokeWidth="1.1"
                  />
                </>
              )}
            </svg>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] text-neutral-500">
              {disabled ? "Pilih foto" : "Menyiapkan GPU..."}
            </div>
          )}
        </div>

        {liveHistogram && (
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span
              className={
                hasShadowClip
                  ? "inline-flex items-center gap-1 text-sky-300 font-semibold"
                  : "text-neutral-500"
              }
            >
              {hasShadowClip && <AlertTriangle className="w-2.5 h-2.5" />}
              Shadow {liveHistogram.clippedShadowsPct.toFixed(1)}%
            </span>
            <span
              className={
                hasHighlightClip
                  ? "inline-flex items-center gap-1 text-amber-300 font-semibold"
                  : "text-neutral-500"
              }
            >
              {hasHighlightClip && <AlertTriangle className="w-2.5 h-2.5" />}
              Highlight {liveHistogram.clippedHighlightsPct.toFixed(1)}%
            </span>
          </div>
        )}

        {/* Quick Copy / Paste / Reset Strip */}
        <div className="grid grid-cols-3 gap-1.5 pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onOpenCopyModal}
            title="Salin pengaturan edit (Ctrl+Shift+C)"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center justify-center gap-1 py-1 rounded border text-[11px] font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </button>

          <button
            type="button"
            disabled={disabled || !clipboardRecipe}
            onClick={onPasteRecipe}
            title="Tempel pengaturan edit (Ctrl+Shift+V)"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center justify-center gap-1 py-1 rounded border text-[11px] font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <ClipboardPaste className="w-3 h-3" />
            <span>Paste</span>
          </button>

          <button
            type="button"
            disabled={disabled || !modified}
            onClick={() => activePhotoPath && resetRecipe(activePhotoPath)}
            title="Reset semua edit pada foto ini"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center justify-center gap-1 py-1 rounded border text-[11px] font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Accordion 1: Light */}
      <AccordionSection
        title="Light"
        isOpen={openSections.light}
        onToggle={() => toggleSection("light")}
      >
        <DevelopSlider
          label="Exposure"
          value={activeRecipe.exposure}
          min={-3}
          max={3}
          step={0.05}
          decimals={2}
          suffix=" EV"
          disabled={disabled}
          onChange={(v) => patch({ exposure: v })}
        />
        <DevelopSlider
          label="Contrast"
          value={activeRecipe.contrast}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ contrast: v })}
        />
        <DevelopSlider
          label="Highlights"
          value={activeRecipe.highlights}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ highlights: v })}
        />
        <DevelopSlider
          label="Shadows"
          value={activeRecipe.shadows}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ shadows: v })}
        />
        <DevelopSlider
          label="Whites"
          value={activeRecipe.whites}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ whites: v })}
        />
        <DevelopSlider
          label="Blacks"
          value={activeRecipe.blacks}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ blacks: v })}
        />
      </AccordionSection>

      {/* Accordion 2: Color */}
      <AccordionSection
        title="Color"
        isOpen={openSections.color}
        onToggle={() => toggleSection("color")}
      >
        <DevelopSlider
          label="Temperature"
          value={activeRecipe.temperature}
          min={-100}
          max={100}
          trackGradient="linear-gradient(90deg, rgba(59,130,246,0.65), rgba(245,158,11,0.65))"
          disabled={disabled}
          onChange={(v) => patch({ temperature: v })}
        />
        <DevelopSlider
          label="Tint"
          value={activeRecipe.tint}
          min={-100}
          max={100}
          trackGradient="linear-gradient(90deg, rgba(34,197,94,0.65), rgba(236,72,153,0.65))"
          disabled={disabled}
          onChange={(v) => patch({ tint: v })}
        />
        <DevelopSlider
          label="Vibrance"
          value={activeRecipe.vibrance}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ vibrance: v })}
        />
        <DevelopSlider
          label="Saturation"
          value={activeRecipe.saturation}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ saturation: v })}
        />
      </AccordionSection>

      {/* Accordion 3: HSL Mixer */}
      <AccordionSection
        title="HSL Mixer"
        isOpen={openSections.hsl}
        onToggle={() => toggleSection("hsl")}
      >
        <div className="grid grid-cols-8 gap-1">
          {HSL_CHANNELS.map((ch) => {
            const band = activeRecipe.hsl[ch.key];
            const edited =
              Math.abs(band.hue) > 0.5 ||
              Math.abs(band.sat) > 0.5 ||
              Math.abs(band.lum) > 0.5;
            const active = selectedHsl === ch.key;

            return (
              <button
                key={ch.key}
                type="button"
                onClick={() => setSelectedHsl(ch.key)}
                title={ch.label}
                style={{
                  borderColor: active ? ch.swatch : "var(--border-color)",
                  backgroundColor: active ? `${ch.swatch}28` : "var(--bg-app)",
                }}
                className="relative py-1 rounded border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
              >
                <span
                  style={{ backgroundColor: ch.swatch }}
                  className="w-2.5 h-2.5 rounded-full"
                />
                <span className="text-[9.5px] font-mono font-semibold">
                  {ch.shortLabel}
                </span>
                {edited && (
                  <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] font-semibold flex items-center gap-1.5">
            <span
              style={{ backgroundColor: currentChannelMeta.swatch }}
              className="w-2 h-2 rounded-full"
            />
            <span>{currentChannelMeta.label}</span>
          </span>

          <button
            type="button"
            disabled={disabled}
            onClick={() => patch({ hsl: createDefaultHsl() })}
            style={{ color: "var(--text-muted)" }}
            className="text-[10px] hover:underline cursor-pointer"
          >
            Reset Semua HSL
          </button>
        </div>

        <DevelopSlider
          label="Hue"
          value={currentHslBand.hue}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => updateHslField("hue", v)}
        />
        <DevelopSlider
          label="Saturation"
          value={currentHslBand.sat}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => updateHslField("sat", v)}
        />
        <DevelopSlider
          label="Luminance"
          value={currentHslBand.lum}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => updateHslField("lum", v)}
        />
      </AccordionSection>

      {/* Accordion 4: Detail & Effects */}
      <AccordionSection
        title="Detail & Effects"
        isOpen={openSections.effects}
        onToggle={() => toggleSection("effects")}
      >
        <DevelopSlider
          label="Sharpen"
          value={activeRecipe.sharpen}
          min={0}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ sharpen: v })}
        />
        <DevelopSlider
          label="Vignette"
          value={activeRecipe.vignette}
          min={-100}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ vignette: v })}
        />
        <DevelopSlider
          label="Film Grain"
          value={activeRecipe.grain}
          min={0}
          max={100}
          disabled={disabled}
          onChange={(v) => patch({ grain: v })}
        />
      </AccordionSection>

      {/* Accordion 5: Crop & Geometry */}
      <AccordionSection
        title="Crop & Geometry"
        isOpen={openSections.geometry || cropMode}
        onToggle={() => toggleSection("geometry")}
        badge={
          isCropModified(activeRecipe.crop) ||
          Math.abs(activeRecipe.straighten) > 0.05 ? (
            <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 text-[9.5px] font-semibold">
              Aktif
            </span>
          ) : undefined
        }
      >
        <button
          type="button"
          disabled={disabled}
          onClick={toggleCropMode}
          className={`w-full py-1.5 px-3 rounded-md border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
            cropMode
              ? "bg-emerald-500 text-neutral-950 border-emerald-400"
              : "bg-emerald-500/15 text-emerald-400 border-emerald-500/35 hover:bg-emerald-500/25"
          }`}
        >
          <Crop className="w-3.5 h-3.5" />
          <span>{cropMode ? "Selesai Mode Crop (Enter)" : "Buka Mode Crop (C)"}</span>
        </button>

        <div className="space-y-1">
          <span
            style={{ color: "var(--text-muted)" }}
            className="text-[10.5px] block"
          >
            Aspect Ratio
          </span>
          <div className="grid grid-cols-3 gap-1">
            {ASPECT_OPTIONS.map((opt) => {
              const active = activeRecipe.crop.aspectRatio === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const nextCrop = fitCenteredCropForAspect(
                      opt.value,
                      imageAspectRatio,
                    );
                    patch({ crop: nextCrop });
                  }}
                  style={
                    active
                      ? undefined
                      : {
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-color)",
                          color: "var(--text-secondary)",
                        }
                  }
                  className={`py-1 rounded border text-[10.5px] font-mono transition-colors cursor-pointer disabled:opacity-40 ${
                    active
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-semibold"
                      : ""
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <DevelopSlider
          label="Straighten"
          value={activeRecipe.straighten}
          min={-45}
          max={45}
          step={0.1}
          decimals={1}
          suffix="°"
          disabled={disabled}
          onChange={(v) => patch({ straighten: v })}
        />

        <div className="grid grid-cols-4 gap-1.5 pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              patch({ rotate90: (activeRecipe.rotate90 + 270) % 360 })
            }
            title="Putar 90° Kiri"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="py-1.5 rounded border flex items-center justify-center hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              patch({ rotate90: (activeRecipe.rotate90 + 90) % 360 })
            }
            title="Putar 90° Kanan"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="py-1.5 rounded border flex items-center justify-center hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => patch({ flipH: !activeRecipe.flipH })}
            title="Flip Horizontal"
            style={
              activeRecipe.flipH
                ? undefined
                : {
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }
            }
            className={`py-1.5 rounded border flex items-center justify-center disabled:opacity-40 cursor-pointer ${
              activeRecipe.flipH
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400"
                : ""
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => patch({ flipV: !activeRecipe.flipV })}
            title="Flip Vertikal"
            style={
              activeRecipe.flipV
                ? undefined
                : {
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-color)",
                  }
            }
            className={`py-1.5 rounded border flex items-center justify-center disabled:opacity-40 cursor-pointer ${
              activeRecipe.flipV
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400"
                : ""
            }`}
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            patch({
              crop: createDefaultCrop(),
              straighten: 0,
              rotate90: 0,
              flipH: false,
              flipV: false,
            })
          }
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-color)",
            color: "var(--text-muted)",
          }}
          className="w-full py-1.5 rounded border text-[11px] hover:text-red-400 transition-colors cursor-pointer disabled:opacity-40"
        >
          Reset Crop &amp; Geometri
        </button>
      </AccordionSection>
    </aside>
  );
}
