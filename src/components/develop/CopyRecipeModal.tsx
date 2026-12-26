import { Check, Copy, X } from "lucide-react";
import { useState } from "react";
import { useDevelopStore } from "../../store/useDevelopStore";
import {
  DEFAULT_RECIPE,
  extractRecipePatch,
  type RecipeSection,
} from "../../types/develop";

interface CopyRecipeModalProps {
  isOpen: boolean;
  activePhotoPath: string | undefined;
  onClose: () => void;
}

const SECTION_ITEMS: {
  id: RecipeSection;
  label: string;
  desc: string;
}[] = [
  {
    id: "light",
    label: "Light (Pencahayaan)",
    desc: "Exposure, Contrast, Highlights, Shadows, Whites, Blacks",
  },
  {
    id: "color",
    label: "Color & White Balance",
    desc: "Temperature, Tint, Vibrance, Saturation",
  },
  {
    id: "hsl",
    label: "HSL Color Mixer",
    desc: "Pengaturan Hue, Saturation, Luminance 8 pita warna",
  },
  {
    id: "lut",
    label: "3D LUT (.cube)",
    desc: "File LUT aktif beserta persentase intensitasnya",
  },
  {
    id: "effects",
    label: "Detail & Effects",
    desc: "Sharpen, Post-Crop Vignette, Film Grain",
  },
  {
    id: "geometry",
    label: "Crop & Geometry",
    desc: "Kotak Crop, Straighten, Putar 90°, Flip H/V",
  },
];

export function CopyRecipeModal({
  isOpen,
  activePhotoPath,
  onClose,
}: CopyRecipeModalProps) {
  const recipes = useDevelopStore((s) => s.recipes);
  const setClipboardRecipe = useDevelopStore((s) => s.setClipboardRecipe);

  const [selectedSections, setSelectedSections] = useState<RecipeSection[]>([
    "light",
    "color",
    "hsl",
    "lut",
    "effects",
  ]);

  if (!isOpen) return null;

  const toggleSection = (id: RecipeSection) => {
    setSelectedSections((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );
  };

  const handleCopy = () => {
    if (!activePhotoPath || selectedSections.length === 0) return;
    const sourceRecipe = recipes[activePhotoPath] ?? DEFAULT_RECIPE;
    const patch = extractRecipePatch(sourceRecipe, selectedSections);
    setClipboardRecipe({
      recipe: patch,
      sections: [...selectedSections],
    });
    onClose();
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
        className="w-full max-w-md rounded-xl border shadow-2xl overflow-hidden flex flex-col select-none"
      >
        <div
          style={{ borderColor: "var(--border-color)" }}
          className="px-5 py-3.5 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <Copy className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold">Salin Pengaturan Edit</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ color: "var(--text-muted)" }}
            className="p-1 rounded hover:bg-black/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px]">
            <span style={{ color: "var(--text-muted)" }}>
              Pilih kategori penyesuaian yang ingin disalin:
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedSections(SECTION_ITEMS.map((item) => item.id))
                }
                className="text-emerald-500 hover:underline cursor-pointer font-medium"
              >
                Semua
              </button>
              <span style={{ color: "var(--text-muted)" }}>•</span>
              <button
                type="button"
                onClick={() =>
                  setSelectedSections([
                    "light",
                    "color",
                    "hsl",
                    "lut",
                    "effects",
                  ])
                }
                className="text-sky-400 hover:underline cursor-pointer font-medium"
              >
                Tanpa Crop
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {SECTION_ITEMS.map((sec) => {
              const checked = selectedSections.includes(sec.id);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => toggleSection(sec.id)}
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: checked
                      ? "#10b981"
                      : "var(--border-color)",
                  }}
                  className="w-full rounded-lg border px-3 py-2 flex items-start gap-2.5 text-left transition-colors cursor-pointer"
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      checked
                        ? "bg-emerald-500 border-emerald-400 text-neutral-950"
                        : "border-neutral-500"
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium">{sec.label}</p>
                    <p
                      style={{ color: "var(--text-muted)" }}
                      className="text-[10.5px] truncate"
                    >
                      {sec.desc}
                    </p>
                  </div>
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
          className="px-5 py-3 border-t flex items-center justify-end gap-2"
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
            }}
            className="px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!activePhotoPath || selectedSections.length === 0}
            onClick={handleCopy}
            className="px-4 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-xs font-semibold cursor-pointer"
          >
            Salin Pengaturan
          </button>
        </div>
      </div>
    </div>
  );
}
