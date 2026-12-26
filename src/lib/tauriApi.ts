import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  ExportItem,
  ExportOptions,
  LutData,
  LutInfo,
} from "../types/develop";
import type {
  AnalysisProgressPayload,
  BatchResult,
  BurstGroup,
  BurstProgressPayload,
  PhotoAnalysis,
  PhotoExif,
  PhotoItem,
  ProgressPayload,
  SortAction,
} from "../types/photo";

export type PreviewMode = "thumb" | "preview";

const previewUrlCache = new Map<string, string>();
const inflightPreviewRequests = new Map<string, Promise<string>>();
const exifCache = new Map<string, PhotoExif>();
const inflightExifRequests = new Map<string, Promise<PhotoExif>>();
const analysisCache = new Map<string, PhotoAnalysis>();
const inflightAnalysisRequests = new Map<string, Promise<PhotoAnalysis>>();
const lutDataCache = new Map<string, LutData>();
const inflightLutRequests = new Map<string, Promise<LutData>>();

function cacheKey(filePath: string, mode: PreviewMode): string {
  return `${mode}:${filePath}`;
}

export async function pickFolder(): Promise<string | null> {
  const result = await open({
    directory: true,
    multiple: false,
  });
  return result;
}

export async function scanPhotos(
  folderPath: string,
  recursive = false,
): Promise<PhotoItem[]> {
  return invoke<PhotoItem[]>("scan_photos", {
    folderPath,
    recursive,
  });
}

export async function checkSameDrive(
  sourceDir: string,
  destDir: string,
): Promise<boolean> {
  return invoke<boolean>("check_same_drive", {
    sourceDir,
    destDir,
  });
}

export async function executeBatch(actions: SortAction[]): Promise<BatchResult> {
  return invoke<BatchResult>("execute_batch", {
    actions,
  });
}

export async function listenBatchProgress(
  callback: (payload: ProgressPayload) => void,
): Promise<UnlistenFn> {
  return listen<ProgressPayload>("batch-progress", (event) => {
    callback(event.payload);
  });
}

export function getPhotoSrc(filePath: string): string {
  return convertFileSrc(filePath);
}

export function getCachedPreviewSrc(
  filePath: string,
  mode: PreviewMode,
): string | undefined {
  return previewUrlCache.get(cacheKey(filePath, mode));
}

export async function getPreview(
  filePath: string,
  mode: PreviewMode,
): Promise<string> {
  const key = cacheKey(filePath, mode);
  const cached = previewUrlCache.get(key);
  if (cached) {
    return cached;
  }

  const existingRequest = inflightPreviewRequests.get(key);
  if (existingRequest) {
    return existingRequest;
  }

  const request = invoke<string>("get_preview", {
    path: filePath,
    mode,
  })
    .then((resolvedPath) => {
      const assetUrl = convertFileSrc(resolvedPath);
      previewUrlCache.set(key, assetUrl);
      return assetUrl;
    })
    .finally(() => {
      inflightPreviewRequests.delete(key);
    });

  inflightPreviewRequests.set(key, request);
  return request;
}

export async function prefetchPreviews(paths: string[]): Promise<void> {
  const pending = paths.filter(
    (p, idx) =>
      paths.indexOf(p) === idx && !previewUrlCache.has(cacheKey(p, "preview")),
  );
  if (pending.length === 0) return;

  await invoke("prefetch_previews", {
    paths: pending,
  });
}

export async function clearCache(): Promise<void> {
  await invoke("clear_cache");
  previewUrlCache.clear();
  inflightPreviewRequests.clear();
}

export function getCachedPhotoExif(filePath: string): PhotoExif | undefined {
  return exifCache.get(filePath);
}

export async function getPhotoExif(filePath: string): Promise<PhotoExif> {
  const cached = exifCache.get(filePath);
  if (cached) {
    return cached;
  }

  const existing = inflightExifRequests.get(filePath);
  if (existing) {
    return existing;
  }

  const request = invoke<PhotoExif>("get_photo_exif", {
    path: filePath,
  })
    .then((data) => {
      exifCache.set(filePath, data);
      return data;
    })
    .finally(() => {
      inflightExifRequests.delete(filePath);
    });

  inflightExifRequests.set(filePath, request);
  return request;
}

export async function saveSession(
  sourceDir: string,
  sessionJson: string,
): Promise<void> {
  await invoke("save_session", {
    sourceDir,
    sessionJson,
  });
}

export async function loadSession(sourceDir: string): Promise<string | null> {
  return invoke<string | null>("load_session", {
    sourceDir,
  });
}

export async function deleteSession(sourceDir: string): Promise<void> {
  await invoke("delete_session", {
    sourceDir,
  });
}

export async function getCacheSize(): Promise<number> {
  return invoke<number>("get_cache_size");
}

export function getCachedPhotoAnalysis(
  filePath: string,
): PhotoAnalysis | undefined {
  return analysisCache.get(filePath);
}

export async function analyzePhoto(filePath: string): Promise<PhotoAnalysis> {
  const cached = analysisCache.get(filePath);
  if (cached) {
    return cached;
  }

  const existing = inflightAnalysisRequests.get(filePath);
  if (existing) {
    return existing;
  }

  const request = invoke<PhotoAnalysis>("analyze_photo", {
    path: filePath,
  })
    .then((data) => {
      analysisCache.set(filePath, data);
      return data;
    })
    .finally(() => {
      inflightAnalysisRequests.delete(filePath);
    });

  inflightAnalysisRequests.set(filePath, request);
  return request;
}

export async function batchAnalyzeBlur(
  paths: string[],
): Promise<[string, number][]> {
  return invoke<[string, number][]>("batch_analyze_blur", {
    paths,
  });
}

export async function listenAnalysisProgress(
  callback: (payload: AnalysisProgressPayload) => void,
): Promise<UnlistenFn> {
  return listen<AnalysisProgressPayload>("analysis-progress", (event) => {
    callback(event.payload);
  });
}

export async function detectBursts(
  paths: string[],
  maxGapSeconds: number,
  similarityThreshold: number,
): Promise<BurstGroup[]> {
  return invoke<BurstGroup[]>("detect_bursts", {
    paths,
    maxGapSeconds,
    similarityThreshold,
  });
}

export async function listenBurstProgress(
  callback: (payload: BurstProgressPayload) => void,
): Promise<UnlistenFn> {
  return listen<BurstProgressPayload>("burst-progress", (event) => {
    callback(event.payload);
  });
}

export async function pickCubeFile(): Promise<string | null> {
  return open({
    directory: false,
    multiple: false,
    filters: [
      {
        name: "3D LUT (.cube)",
        extensions: ["cube"],
      },
    ],
  });
}

export async function importLut(sourcePath: string): Promise<LutInfo> {
  return invoke<LutInfo>("import_lut", {
    sourcePath,
  });
}

export async function listLuts(): Promise<LutInfo[]> {
  return invoke<LutInfo[]>("list_luts");
}

export async function deleteLut(lutPath: string): Promise<void> {
  await invoke("delete_lut", {
    lutPath,
  });
  lutDataCache.delete(lutPath);
  inflightLutRequests.delete(lutPath);
}

export async function loadLutData(lutPath: string): Promise<LutData> {
  const cached = lutDataCache.get(lutPath);
  if (cached) {
    return cached;
  }

  const existing = inflightLutRequests.get(lutPath);
  if (existing) {
    return existing;
  }

  const request = invoke<LutData>("load_lut_data", {
    lutPath,
  })
    .then((data) => {
      lutDataCache.set(lutPath, data);
      return data;
    })
    .finally(() => {
      inflightLutRequests.delete(lutPath);
    });

  inflightLutRequests.set(lutPath, request);
  return request;
}

export async function exportPhotos(
  items: ExportItem[],
  options: ExportOptions,
): Promise<BatchResult> {
  return invoke<BatchResult>("export_photos", {
    items,
    options,
  });
}

export async function listenExportProgress(
  callback: (payload: ProgressPayload) => void,
): Promise<UnlistenFn> {
  return listen<ProgressPayload>("export-progress", (event) => {
    callback(event.payload);
  });
}
