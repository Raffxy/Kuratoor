import type { EditRecipe } from "./develop";

export interface PhotoItem {
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
  extension: string;
}

export type SortAction =
  | {
      type: "move";
      source: string;
      destDir: string;
    }
  | {
      type: "trash";
      source: string;
    };

export interface BatchResult {
  succeeded: number;
  failed: [string, string][];
}

export interface ProgressPayload {
  current: number;
  total: number;
  currentFile: string;
}

export interface SlotConfig {
  id: number;
  key: string;
  name: string;
  color: string;
  destDir: string;
}

export type StagedDecision =
  | {
      kind: "move";
      slotId: number;
      destDir: string;
    }
  | {
      kind: "trash";
    };

export interface PhotoExif {
  width: number | null;
  height: number | null;
  orientationLabel: string;
  camera: string | null;
  lens: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: string | null;
  dateTaken: string | null;
}

export type FilterMode = "all" | "pending" | "unsorted";

export type ViewMode = "single" | "grid";

export interface SavedSessionData {
  queue: Record<string, StagedDecision>;
  currentIndex: number;
  slots: SlotConfig[];
  recipes?: Record<string, EditRecipe>;
  savedAt: string;
}

export interface PhotoAnalysis {
  histR: number[];
  histG: number[];
  histB: number[];
  histLuma: number[];
  clippedHighlightsPct: number;
  clippedShadowsPct: number;
  sharpnessScore: number;
}

export interface AnalysisProgressPayload {
  current: number;
  total: number;
  currentFile: string;
}

export interface BurstGroup {
  groupId: number;
  paths: string[];
  bestShotPath: string | null;
  scores: Record<string, number>;
}

export interface BurstProgressPayload {
  current: number;
  total: number;
}

export interface BurstPhotoMeta {
  groupId: number;
  indexInGroup: number;
  totalInGroup: number;
  isBestShot: boolean;
}
