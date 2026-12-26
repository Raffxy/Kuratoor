import { useMemo, useState } from "react";
import { useDevelopStore } from "../../store/useDevelopStore";
import { useSortStore } from "../../store/useSortStore";
import {
  DEFAULT_RECIPE,
  isRecipeModified,
  type LiveHistogramData,
} from "../../types/develop";
import { Filmstrip } from "../Filmstrip";
import { DevelopCanvas } from "./DevelopCanvas";
import { DevelopLeftPanel } from "./DevelopLeftPanel";
import { DevelopRightPanel } from "./DevelopRightPanel";

interface DevelopWorkspaceProps {
  onOpenFolder: () => void;
  isScanning: boolean;
  onOpenCopyModal: () => void;
  onPasteRecipe: () => void;
}

export function DevelopWorkspace({
  onOpenFolder,
  isScanning,
  onOpenCopyModal,
  onPasteRecipe,
}: DevelopWorkspaceProps) {
  const photos = useSortStore((s) => s.photos);
  const currentIndex = useSortStore((s) => s.currentIndex);
  const queue = useSortStore((s) => s.queue);
  const recipes = useDevelopStore((s) => s.recipes);
  const developFilter = useDevelopStore((s) => s.developFilter);

  const [liveHistogram, setLiveHistogram] = useState<LiveHistogramData | null>(
    null,
  );
  const [imageAspectRatio, setImageAspectRatio] = useState(1.5);

  const candidateActive = photos[currentIndex];

  const activePhoto = useMemo(() => {
    if (!candidateActive) return undefined;
    if (developFilter === "all") return candidateActive;
    if (developFilter === "slot1") {
      const dec = queue[candidateActive.path];
      return dec?.kind === "move" && dec.slotId === 1
        ? candidateActive
        : photos.find((p) => {
            const d = queue[p.path];
            return d?.kind === "move" && d.slotId === 1;
          });
    }
    return isRecipeModified(recipes[candidateActive.path])
      ? candidateActive
      : photos.find((p) => isRecipeModified(recipes[p.path]));
  }, [candidateActive, developFilter, queue, recipes, photos]);

  const activeRecipe = activePhoto
    ? (recipes[activePhoto.path] ?? DEFAULT_RECIPE)
    : DEFAULT_RECIPE;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <DevelopLeftPanel
          activePhotoPath={activePhoto?.path}
          activeRecipe={activeRecipe}
        />

        <DevelopCanvas
          activePhotoPath={activePhoto?.path}
          activePhotoName={activePhoto?.name}
          activeRecipe={activeRecipe}
          onLiveHistogram={setLiveHistogram}
          onImageAspectChange={setImageAspectRatio}
          onOpenFolder={onOpenFolder}
          isScanning={isScanning}
        />

        <DevelopRightPanel
          activePhotoPath={activePhoto?.path}
          activeRecipe={activeRecipe}
          liveHistogram={liveHistogram}
          imageAspectRatio={imageAspectRatio}
          onOpenCopyModal={onOpenCopyModal}
          onPasteRecipe={onPasteRecipe}
        />
      </div>

      <Filmstrip />
    </div>
  );
}
