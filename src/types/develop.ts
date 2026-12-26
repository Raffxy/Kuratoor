export type AppTab = "cull" | "develop";
export type DevelopFilter = "all" | "slot1" | "edited";

export type HslChannel =
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "aqua"
  | "blue"
  | "purple"
  | "magenta";

export const HSL_CHANNELS: {
  key: HslChannel;
  shortLabel: string;
  label: string;
  swatch: string;
}[] = [
  { key: "red", shortLabel: "R", label: "Red", swatch: "#ef4444" },
  { key: "orange", shortLabel: "O", label: "Orange", swatch: "#f97316" },
  { key: "yellow", shortLabel: "Y", label: "Yellow", swatch: "#eab308" },
  { key: "green", shortLabel: "G", label: "Green", swatch: "#22c55e" },
  { key: "aqua", shortLabel: "A", label: "Aqua", swatch: "#06b6d4" },
  { key: "blue", shortLabel: "B", label: "Blue", swatch: "#3b82f6" },
  { key: "purple", shortLabel: "P", label: "Purple", swatch: "#a855f7" },
  { key: "magenta", shortLabel: "M", label: "Magenta", swatch: "#ec4899" },
];

export interface HslAdjustment {
  hue: number;
  sat: number;
  lum: number;
}

export type HslMixer = Record<HslChannel, HslAdjustment>;

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatio: string | null;
}

export interface EditRecipe {
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  temperature: number;
  tint: number;
  vibrance: number;
  saturation: number;
  hsl: HslMixer;
  lutPath: string | null;
  lutIntensity: number;
  vignette: number;
  sharpen: number;
  grain: number;
  crop: CropRect;
  straighten: number;
  rotate90: number;
  flipH: boolean;
  flipV: boolean;
}

export type RecipeSection =
  | "light"
  | "color"
  | "hsl"
  | "lut"
  | "effects"
  | "geometry";

export function createDefaultHsl(): HslMixer {
  return {
    red: { hue: 0, sat: 0, lum: 0 },
    orange: { hue: 0, sat: 0, lum: 0 },
    yellow: { hue: 0, sat: 0, lum: 0 },
    green: { hue: 0, sat: 0, lum: 0 },
    aqua: { hue: 0, sat: 0, lum: 0 },
    blue: { hue: 0, sat: 0, lum: 0 },
    purple: { hue: 0, sat: 0, lum: 0 },
    magenta: { hue: 0, sat: 0, lum: 0 },
  };
}

export function createDefaultCrop(): CropRect {
  return {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    aspectRatio: null,
  };
}

export const DEFAULT_RECIPE: EditRecipe = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
  hsl: createDefaultHsl(),
  lutPath: null,
  lutIntensity: 1.0,
  vignette: 0,
  sharpen: 0,
  grain: 0,
  crop: createDefaultCrop(),
  straighten: 0,
  rotate90: 0,
  flipH: false,
  flipV: false,
};

export function cloneRecipe(recipe: EditRecipe = DEFAULT_RECIPE): EditRecipe {
  return {
    ...recipe,
    hsl: {
      red: { ...recipe.hsl.red },
      orange: { ...recipe.hsl.orange },
      yellow: { ...recipe.hsl.yellow },
      green: { ...recipe.hsl.green },
      aqua: { ...recipe.hsl.aqua },
      blue: { ...recipe.hsl.blue },
      purple: { ...recipe.hsl.purple },
      magenta: { ...recipe.hsl.magenta },
    },
    crop: { ...recipe.crop },
  };
}

export function mergeRecipePatch(
  base: EditRecipe,
  patch: Partial<EditRecipe>,
): EditRecipe {
  const next = cloneRecipe(base);

  if (patch.exposure !== undefined) next.exposure = patch.exposure;
  if (patch.contrast !== undefined) next.contrast = patch.contrast;
  if (patch.highlights !== undefined) next.highlights = patch.highlights;
  if (patch.shadows !== undefined) next.shadows = patch.shadows;
  if (patch.whites !== undefined) next.whites = patch.whites;
  if (patch.blacks !== undefined) next.blacks = patch.blacks;
  if (patch.temperature !== undefined) next.temperature = patch.temperature;
  if (patch.tint !== undefined) next.tint = patch.tint;
  if (patch.vibrance !== undefined) next.vibrance = patch.vibrance;
  if (patch.saturation !== undefined) next.saturation = patch.saturation;
  if (patch.lutPath !== undefined) next.lutPath = patch.lutPath;
  if (patch.lutIntensity !== undefined) next.lutIntensity = patch.lutIntensity;
  if (patch.vignette !== undefined) next.vignette = patch.vignette;
  if (patch.sharpen !== undefined) next.sharpen = patch.sharpen;
  if (patch.grain !== undefined) next.grain = patch.grain;
  if (patch.straighten !== undefined) next.straighten = patch.straighten;
  if (patch.rotate90 !== undefined) next.rotate90 = ((patch.rotate90 % 360) + 360) % 360;
  if (patch.flipH !== undefined) next.flipH = patch.flipH;
  if (patch.flipV !== undefined) next.flipV = patch.flipV;

  if (patch.hsl) {
    for (const ch of HSL_CHANNELS) {
      const incoming = patch.hsl[ch.key];
      if (incoming) {
        next.hsl[ch.key] = { ...incoming };
      }
    }
  }

  if (patch.crop) {
    next.crop = {
      ...next.crop,
      ...patch.crop,
    };
  }

  return next;
}

export function extractRecipePatch(
  recipe: EditRecipe,
  sections: RecipeSection[],
): Partial<EditRecipe> {
  const patch: Partial<EditRecipe> = {};
  const set = new Set(sections);

  if (set.has("light")) {
    patch.exposure = recipe.exposure;
    patch.contrast = recipe.contrast;
    patch.highlights = recipe.highlights;
    patch.shadows = recipe.shadows;
    patch.whites = recipe.whites;
    patch.blacks = recipe.blacks;
  }
  if (set.has("color")) {
    patch.temperature = recipe.temperature;
    patch.tint = recipe.tint;
    patch.vibrance = recipe.vibrance;
    patch.saturation = recipe.saturation;
  }
  if (set.has("hsl")) {
    patch.hsl = cloneRecipe(recipe).hsl;
  }
  if (set.has("lut")) {
    patch.lutPath = recipe.lutPath;
    patch.lutIntensity = recipe.lutIntensity;
  }
  if (set.has("effects")) {
    patch.sharpen = recipe.sharpen;
    patch.vignette = recipe.vignette;
    patch.grain = recipe.grain;
  }
  if (set.has("geometry")) {
    patch.crop = { ...recipe.crop };
    patch.straighten = recipe.straighten;
    patch.rotate90 = recipe.rotate90;
    patch.flipH = recipe.flipH;
    patch.flipV = recipe.flipV;
  }

  return patch;
}

export function isCropModified(crop: CropRect): boolean {
  return (
    Math.abs(crop.x) > 0.0005 ||
    Math.abs(crop.y) > 0.0005 ||
    Math.abs(crop.width - 1) > 0.0005 ||
    Math.abs(crop.height - 1) > 0.0005
  );
}

export function isRecipeModified(recipe: EditRecipe | undefined): boolean {
  if (!recipe) return false;
  const eps = 0.005;
  if (
    Math.abs(recipe.exposure) > eps ||
    Math.abs(recipe.contrast) > eps ||
    Math.abs(recipe.highlights) > eps ||
    Math.abs(recipe.shadows) > eps ||
    Math.abs(recipe.whites) > eps ||
    Math.abs(recipe.blacks) > eps ||
    Math.abs(recipe.temperature) > eps ||
    Math.abs(recipe.tint) > eps ||
    Math.abs(recipe.vibrance) > eps ||
    Math.abs(recipe.saturation) > eps ||
    Math.abs(recipe.vignette) > eps ||
    Math.abs(recipe.sharpen) > eps ||
    Math.abs(recipe.grain) > eps ||
    Math.abs(recipe.straighten) > eps
  ) {
    return true;
  }

  if (recipe.lutPath && recipe.lutIntensity > 0.001) return true;
  if (recipe.rotate90 % 360 !== 0 || recipe.flipH || recipe.flipV) return true;
  if (isCropModified(recipe.crop)) return true;

  for (const ch of HSL_CHANNELS) {
    const b = recipe.hsl[ch.key];
    if (
      Math.abs(b.hue) > eps ||
      Math.abs(b.sat) > eps ||
      Math.abs(b.lum) > eps
    ) {
      return true;
    }
  }

  return false;
}

export interface DevelopPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  recipe: Partial<EditRecipe>;
}

export interface LutInfo {
  name: string;
  path: string;
  size: number;
}

export interface LutData {
  size: number;
  values: number[];
}

export type ExportFormat = "jpeg" | "png" | "webp";

export type WatermarkPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "center";

export interface ExportOptions {
  destDir: string;
  format: ExportFormat;
  quality: number;
  maxLongEdge: number | null;
  namingPattern: string;
  watermarkText: string | null;
  watermarkOpacity: number;
  watermarkPosition: WatermarkPosition;
}

export interface ExportItem {
  sourcePath: string;
  recipe: EditRecipe;
}

export interface LiveHistogramData {
  histR: number[];
  histG: number[];
  histB: number[];
  histLuma: number[];
  clippedHighlightsPct: number;
  clippedShadowsPct: number;
}
