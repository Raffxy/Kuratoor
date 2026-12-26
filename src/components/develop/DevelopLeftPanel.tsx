import {
  Check,
  FilePlus2,
  Film,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  deleteLut,
  importLut,
  listLuts,
  pickCubeFile,
} from "../../lib/tauriApi";
import { useDevelopStore } from "../../store/useDevelopStore";
import { DEFAULT_RECIPE, type EditRecipe } from "../../types/develop";
import { DevelopSlider } from "./DevelopSlider";

interface DevelopLeftPanelProps {
  activePhotoPath: string | undefined;
  activeRecipe: EditRecipe;
}

export function DevelopLeftPanel({
  activePhotoPath,
  activeRecipe,
}: DevelopLeftPanelProps) {
  const presets = useDevelopStore((s) => s.presets);
  const luts = useDevelopStore((s) => s.luts);
  const setLuts = useDevelopStore((s) => s.setLuts);
  const updateRecipe = useDevelopStore((s) => s.updateRecipe);
  const savePreset = useDevelopStore((s) => s.savePreset);
  const deletePreset = useDevelopStore((s) => s.deletePreset);

  const [isCreatingPreset, setIsCreatingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState("");
  const [isImportingLut, setIsImportingLut] = useState(false);
  const [lutError, setLutError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listLuts()
      .then((items) => {
        if (!cancelled) setLuts(items);
      })
      .catch(() => {
        // Keep empty list if directory hasn't been created yet
      });
    return () => {
      cancelled = true;
    };
  }, [setLuts]);

  const handleSavePreset = () => {
    const trimmed = presetNameDraft.trim();
    if (!trimmed) return;
    savePreset(trimmed, activeRecipe);
    setPresetNameDraft("");
    setIsCreatingPreset(false);
  };

  const handleApplyPreset = (recipePatch: Partial<EditRecipe>) => {
    if (!activePhotoPath) return;
    // Reset tone/color/effects back to neutral baseline before applying the preset look
    updateRecipe(activePhotoPath, {
      ...DEFAULT_RECIPE,
      crop: activeRecipe.crop,
      straighten: activeRecipe.straighten,
      rotate90: activeRecipe.rotate90,
      flipH: activeRecipe.flipH,
      flipV: activeRecipe.flipV,
      ...recipePatch,
    });
  };

  const handleImportCube = async () => {
    setLutError(null);
    const chosen = await pickCubeFile();
    if (!chosen) return;

    setIsImportingLut(true);
    try {
      const info = await importLut(chosen);
      const updated = await listLuts();
      setLuts(updated);
      if (activePhotoPath) {
        updateRecipe(activePhotoPath, {
          lutPath: info.path,
          lutIntensity: activeRecipe.lutIntensity || 1.0,
        });
      }
    } catch (err) {
      setLutError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsImportingLut(false);
    }
  };

  const handleDeleteLut = async (lutPath: string) => {
    try {
      await deleteLut(lutPath);
      const updated = await listLuts();
      setLuts(updated);
      if (activePhotoPath && activeRecipe.lutPath === lutPath) {
        updateRecipe(activePhotoPath, { lutPath: null });
      }
    } catch (err) {
      setLutError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <aside
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
        color: "var(--text-primary)",
      }}
      className="w-64 shrink-0 h-full border-r flex flex-col overflow-y-auto select-none"
    >
      {/* Section 1: Presets */}
      <div
        style={{ borderColor: "var(--border-color)" }}
        className="p-3.5 border-b space-y-2.5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <h2
              style={{ color: "var(--text-muted)" }}
              className="text-[11px] font-semibold uppercase tracking-wider"
            >
              Presets
            </h2>
          </div>

          <button
            type="button"
            disabled={!activePhotoPath}
            onClick={() => setIsCreatingPreset((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/35 text-[10.5px] font-medium text-purple-300 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Simpan Preset</span>
          </button>
        </div>

        {isCreatingPreset && (
          <div
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-strong)",
            }}
            className="rounded-lg border p-2 space-y-2"
          >
            <input
              type="text"
              autoFocus
              placeholder="Nama preset baru..."
              value={presetNameDraft}
              onChange={(e) => setPresetNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSavePreset();
                if (e.key === "Escape") setIsCreatingPreset(false);
              }}
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-color)",
                color: "var(--text-primary)",
              }}
              className="w-full px-2 py-1 rounded border text-xs outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setIsCreatingPreset(false)}
                style={{ color: "var(--text-muted)" }}
                className="px-2 py-0.5 rounded text-[11px] hover:bg-black/15 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!presetNameDraft.trim()}
                onClick={handleSavePreset}
                className="px-2.5 py-0.5 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-[11px] font-semibold cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1">
          {presets.map((preset) => (
            <div
              key={preset.id}
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-color)",
              }}
              className="group rounded-md border px-2.5 py-1.5 flex items-center justify-between gap-2 hover:border-purple-500/40 transition-colors"
            >
              <button
                type="button"
                disabled={!activePhotoPath}
                onClick={() => handleApplyPreset(preset.recipe)}
                className="flex-1 text-left text-xs font-medium truncate disabled:opacity-50 cursor-pointer"
              >
                {preset.name}
              </button>

              {preset.builtIn ? (
                <span
                  style={{ color: "var(--text-muted)" }}
                  className="text-[9.5px] font-mono uppercase"
                >
                  Built-in
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => deletePreset(preset.id)}
                  title="Hapus preset kustom"
                  className="p-0.5 rounded text-neutral-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Section 2: 3D LUT (.cube) */}
      <div className="p-3.5 space-y-3 flex-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-amber-400" />
            <h2
              style={{ color: "var(--text-muted)" }}
              className="text-[11px] font-semibold uppercase tracking-wider"
            >
              3D LUT (.cube)
            </h2>
          </div>

          <button
            type="button"
            disabled={isImportingLut}
            onClick={() => void handleImportCube()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[10.5px] font-medium text-amber-300 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {isImportingLut ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <FilePlus2 className="w-3 h-3" />
            )}
            <span>Import .cube</span>
          </button>
        </div>

        {lutError && (
          <p className="text-[11px] text-red-400 bg-red-950/30 border border-red-500/30 rounded p-2 leading-snug">
            {lutError}
          </p>
        )}

        <DevelopSlider
          label="Intensity"
          value={Math.round(activeRecipe.lutIntensity * 100)}
          min={0}
          max={100}
          step={1}
          defaultValue={100}
          suffix="%"
          disabled={!activePhotoPath || !activeRecipe.lutPath}
          onChange={(pct) => {
            if (!activePhotoPath) return;
            updateRecipe(activePhotoPath, { lutIntensity: pct / 100 });
          }}
        />

        <div className="space-y-1 pt-1">
          {luts.length === 0 ? (
            <div
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-color)",
                color: "var(--text-muted)",
              }}
              className="rounded-lg border p-3 text-[11px] text-center leading-relaxed"
            >
              Belum ada LUT `.cube`. Klik{" "}
              <span className="font-semibold text-amber-300">Import .cube</span>{" "}
              untuk memuat color grading 3D LUT (17/33/65).
            </div>
          ) : (
            luts.map((lut) => {
              const isActive = activeRecipe.lutPath === lut.path;
              return (
                <div
                  key={lut.path}
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: isActive ? "#f59e0b" : "var(--border-color)",
                  }}
                  className="group rounded-md border px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors"
                >
                  <button
                    type="button"
                    disabled={!activePhotoPath}
                    onClick={() => {
                      if (!activePhotoPath) return;
                      updateRecipe(activePhotoPath, {
                        lutPath: isActive ? null : lut.path,
                      });
                    }}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left disabled:opacity-50 cursor-pointer"
                  >
                    {isActive && (
                      <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span
                      className={`text-xs truncate ${
                        isActive ? "font-semibold text-amber-300" : ""
                      }`}
                    >
                      {lut.name}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      style={{ color: "var(--text-muted)" }}
                      className="text-[9.5px] font-mono"
                    >
                      {lut.size}³
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLut(lut.path)}
                      title="Hapus file LUT"
                      className="p-0.5 rounded text-neutral-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
