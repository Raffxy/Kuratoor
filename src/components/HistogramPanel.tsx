import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { analyzePhoto, getCachedPhotoAnalysis } from "../lib/tauriApi";
import { useSettingsStore } from "../store/useSettingsStore";
import type { PhotoAnalysis } from "../types/photo";

type HistMode = "rgb" | "luma";

const SVG_W = 127;
const SVG_H = 88;

export interface SharpnessInfo {
  level: "sharp" | "medium" | "blur";
  label: string;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
}

export function classifySharpness(
  score: number,
  blurThreshold: number,
): SharpnessInfo {
  if (score >= blurThreshold * 1.4) {
    return {
      level: "sharp",
      label: "Tajam",
      shortLabel: "Tajam",
      dotClass: "bg-emerald-400",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/35",
    };
  }
  if (score >= blurThreshold * 0.75) {
    return {
      level: "medium",
      label: "Sedang",
      shortLabel: "Sedang",
      dotClass: "bg-amber-400",
      badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/35",
    };
  }
  return {
    level: "blur",
    label: "Terindikasi Blur",
    shortLabel: "Blur",
    dotClass: "bg-red-400",
    badgeClass: "bg-red-500/15 text-red-400 border-red-500/35",
  };
}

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

function buildHistogramPaths(
  rawBins: number[],
  peak: number,
): { area: string; line: string } {
  const bins = smoothBins(rawBins);
  if (bins.length === 0) return { area: "", line: "" };

  const stepX = SVG_W / Math.max(1, bins.length - 1);
  const points: string[] = [];

  for (let i = 0; i < bins.length; i++) {
    const x = (i * stepX).toFixed(2);
    const ratio = Math.min(1, (bins[i] ?? 0) / peak);
    const y = (SVG_H - ratio * (SVG_H - 4)).toFixed(2);
    points.push(`${x} ${y}`);
  }

  const line = `M ${points.join(" L ")}`;
  const area = `M 0 ${SVG_H} L ${points.join(" L ")} L ${SVG_W} ${SVG_H} Z`;
  return { area, line };
}

export function HistogramPanel({ filePath }: { filePath: string | undefined }) {
  const blurThreshold = useSettingsStore((s) => s.blurThreshold);

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mode, setMode] = useState<HistMode>("rgb");
  const [analysis, setAnalysis] = useState<PhotoAnalysis | null>(() =>
    filePath ? (getCachedPhotoAnalysis(filePath) ?? null) : null,
  );
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!filePath) {
      setAnalysis(null);
      setIsLoading(false);
      return;
    }

    const cached = getCachedPhotoAnalysis(filePath);
    if (cached) {
      setAnalysis(cached);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    let cancelled = false;
    void analyzePhoto(filePath)
      .then((res) => {
        if (!cancelled) {
          setAnalysis(res);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAnalysis(null);
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filePath]);

  const chartGeometry = useMemo(() => {
    if (!analysis) return null;
    if (mode === "luma") {
      const peak = computePeak([analysis.histLuma]);
      return {
        mode: "luma" as const,
        luma: buildHistogramPaths(analysis.histLuma, peak),
      };
    }

    const peak = computePeak([
      analysis.histR,
      analysis.histG,
      analysis.histB,
    ]);
    return {
      mode: "rgb" as const,
      r: buildHistogramPaths(analysis.histR, peak),
      g: buildHistogramPaths(analysis.histG, peak),
      b: buildHistogramPaths(analysis.histB, peak),
    };
  }, [analysis, mode]);

  const sharpness = analysis
    ? classifySharpness(analysis.sharpnessScore, blurThreshold)
    : null;

  const hasShadowClip = (analysis?.clippedShadowsPct ?? 0) > 2;
  const hasHighlightClip = (analysis?.clippedHighlightsPct ?? 0) > 2;

  return (
    <div
      style={{ borderColor: "var(--border-color)" }}
      className="p-3.5 border-b"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsCollapsed((v) => !v)}
          className="flex items-center gap-1.5 text-left cursor-pointer"
        >
          {isCollapsed ? (
            <ChevronRight
              style={{ color: "var(--text-muted)" }}
              className="w-3.5 h-3.5"
            />
          ) : (
            <ChevronDown
              style={{ color: "var(--text-muted)" }}
              className="w-3.5 h-3.5"
            />
          )}
          <Activity
            style={{ color: "var(--text-muted)" }}
            className="w-3.5 h-3.5"
          />
          <h2
            style={{ color: "var(--text-muted)" }}
            className="text-[11px] font-semibold uppercase tracking-wider"
          >
            Histogram &amp; Blur
          </h2>
        </button>

        {!isCollapsed && (
          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-color)",
            }}
            className="inline-flex items-center rounded border p-0.5 text-[10px] font-medium"
          >
            <button
              type="button"
              onClick={() => setMode("rgb")}
              style={
                mode === "rgb"
                  ? {
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--text-primary)",
                    }
                  : { color: "var(--text-muted)" }
              }
              className="px-1.5 py-0.5 rounded-xs transition-colors cursor-pointer"
            >
              RGB
            </button>
            <button
              type="button"
              onClick={() => setMode("luma")}
              style={
                mode === "luma"
                  ? {
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--text-primary)",
                    }
                  : { color: "var(--text-muted)" }
              }
              className="px-1.5 py-0.5 rounded-xs transition-colors cursor-pointer"
            >
              Luma
            </button>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <div className="mt-2.5 space-y-2.5">
          {!filePath ? (
            <p style={{ color: "var(--text-muted)" }} className="text-xs">
              Pilih foto untuk melihat histogram.
            </p>
          ) : (
            <>
              {/* SVG Histogram Well (always dark background so RGB screen-blending is accurate) */}
              <div className="relative h-[88px] w-full rounded-lg bg-[#0d0d0d] border border-[#2a2a2a] overflow-hidden">
                {/* Subtle quarter grid lines */}
                <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                  <div className="border-r border-white/[0.06]" />
                  <div className="border-r border-white/[0.06]" />
                  <div className="border-r border-white/[0.06]" />
                  <div />
                </div>

                {chartGeometry ? (
                  <svg
                    viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                    preserveAspectRatio="none"
                    className={`w-full h-full block transition-opacity ${
                      isLoading ? "opacity-50" : "opacity-100"
                    }`}
                  >
                    {chartGeometry.mode === "rgb" ? (
                      <>
                        <g style={{ mixBlendMode: "screen" }}>
                          <path
                            d={chartGeometry.r.area}
                            fill="rgba(239, 68, 68, 0.48)"
                          />
                          <path
                            d={chartGeometry.r.line}
                            fill="none"
                            stroke="rgba(248, 113, 113, 0.9)"
                            strokeWidth="1"
                          />
                        </g>
                        <g style={{ mixBlendMode: "screen" }}>
                          <path
                            d={chartGeometry.g.area}
                            fill="rgba(34, 197, 94, 0.48)"
                          />
                          <path
                            d={chartGeometry.g.line}
                            fill="none"
                            stroke="rgba(74, 222, 128, 0.9)"
                            strokeWidth="1"
                          />
                        </g>
                        <g style={{ mixBlendMode: "screen" }}>
                          <path
                            d={chartGeometry.b.area}
                            fill="rgba(59, 130, 246, 0.52)"
                          />
                          <path
                            d={chartGeometry.b.line}
                            fill="none"
                            stroke="rgba(96, 165, 250, 0.95)"
                            strokeWidth="1"
                          />
                        </g>
                      </>
                    ) : (
                      <>
                        <path
                          d={chartGeometry.luma.area}
                          fill="rgba(229, 231, 235, 0.45)"
                        />
                        <path
                          d={chartGeometry.luma.line}
                          fill="none"
                          stroke="rgba(245, 245, 245, 0.95)"
                          strokeWidth="1.1"
                        />
                      </>
                    )}
                  </svg>
                ) : (
                  <div className="w-full h-full animate-pulse bg-white/[0.04]" />
                )}
              </div>

              {/* Sharpness / Blur Badge + Score */}
              {analysis && sharpness ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold ${sharpness.badgeClass}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${sharpness.dotClass}`}
                      />
                      <span>{sharpness.label}</span>
                    </span>
                    <span
                      style={{ color: "var(--text-muted)" }}
                      className="text-[11px] font-mono"
                      title={`Batas sensitivitas blur saat ini: ${blurThreshold}`}
                    >
                      Skor: {Math.round(analysis.sharpnessScore)}
                    </span>
                  </div>

                  {/* Clipping Warnings */}
                  {hasShadowClip || hasHighlightClip ? (
                    <div className="flex flex-wrap gap-1.5">
                      {hasShadowClip && (
                        <span
                          title="Bagian gelap kehilangan detail (luminance <= 2)"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-medium text-sky-300"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>
                            Shadow Clip {analysis.clippedShadowsPct.toFixed(1)}%
                          </span>
                        </span>
                      )}
                      {hasHighlightClip && (
                        <span
                          title="Bagian terang overexposed (luminance >= 253)"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-medium text-amber-300"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>
                            Highlight Clip{" "}
                            {analysis.clippedHighlightsPct.toFixed(1)}%
                          </span>
                        </span>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{ color: "var(--text-muted)" }}
                      className="flex items-center justify-between text-[10px] font-mono"
                    >
                      <span>Shadow {analysis.clippedShadowsPct.toFixed(1)}%</span>
                      <span>
                        Highlight {analysis.clippedHighlightsPct.toFixed(1)}%
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                    className="h-4 w-24 rounded animate-pulse"
                  />
                  <div
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                    className="h-3.5 w-16 rounded animate-pulse"
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
