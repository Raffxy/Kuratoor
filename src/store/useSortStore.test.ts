import { beforeEach, describe, expect, it } from "vitest";
import { useSortStore } from "./useSortStore";
import type { PhotoItem } from "../types/photo";

function makePhotos(count: number): PhotoItem[] {
  return Array.from({ length: count }, (_, i) => ({
    path: `C:\\Photos\\IMG_${i + 1}.jpg`,
    name: `IMG_${i + 1}.jpg`,
    size: 1024 * (i + 1),
    modifiedAt: 1700000000000 + i * 1000,
    extension: "jpg",
  }));
}

describe("useSortStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useSortStore.getState().loadFolder("C:\\Photos", makePhotos(3));
    useSortStore.temporal.getState().clear();
  });

  it("stageCurrent adds decision to queue and auto-advances currentIndex", () => {
    const store = useSortStore.getState();
    expect(store.currentIndex).toBe(0);

    store.stageCurrent({
      kind: "move",
      slotId: 1,
      destDir: "C:\\Photos\\01_Terpilih",
    });

    const afterFirst = useSortStore.getState();
    expect(afterFirst.queue["C:\\Photos\\IMG_1.jpg"]).toEqual({
      kind: "move",
      slotId: 1,
      destDir: "C:\\Photos\\01_Terpilih",
    });
    expect(afterFirst.currentIndex).toBe(1);

    afterFirst.stageCurrent({ kind: "trash" });
    const afterSecond = useSortStore.getState();
    expect(afterSecond.queue["C:\\Photos\\IMG_2.jpg"]).toEqual({
      kind: "trash",
    });
    expect(afterSecond.currentIndex).toBe(2);

    // Clamps at last index when staging the final photo
    afterSecond.stageCurrent({
      kind: "move",
      slotId: 2,
      destDir: "C:\\Photos\\02_Edit",
    });
    const afterThird = useSortStore.getState();
    expect(afterThird.queue["C:\\Photos\\IMG_3.jpg"]).toEqual({
      kind: "move",
      slotId: 2,
      destDir: "C:\\Photos\\02_Edit",
    });
    expect(afterThird.currentIndex).toBe(2);
  });

  it("Undo and Redo via zundo accurately restore queue and currentIndex", () => {
    useSortStore.getState().stageCurrent({
      kind: "move",
      slotId: 1,
      destDir: "C:\\Photos\\01_Terpilih",
    });
    useSortStore.getState().stageCurrent({ kind: "trash" });

    expect(useSortStore.getState().currentIndex).toBe(2);
    expect(Object.keys(useSortStore.getState().queue)).toHaveLength(2);

    // Undo second decision
    useSortStore.temporal.getState().undo();
    expect(useSortStore.getState().currentIndex).toBe(1);
    expect(useSortStore.getState().queue).toEqual({
      "C:\\Photos\\IMG_1.jpg": {
        kind: "move",
        slotId: 1,
        destDir: "C:\\Photos\\01_Terpilih",
      },
    });

    // Undo first decision
    useSortStore.temporal.getState().undo();
    expect(useSortStore.getState().currentIndex).toBe(0);
    expect(useSortStore.getState().queue).toEqual({});

    // Redo first decision
    useSortStore.temporal.getState().redo();
    expect(useSortStore.getState().currentIndex).toBe(1);
    expect(useSortStore.getState().queue).toEqual({
      "C:\\Photos\\IMG_1.jpg": {
        kind: "move",
        slotId: 1,
        destDir: "C:\\Photos\\01_Terpilih",
      },
    });
  });

  it("clearProcessed removes only succeeded photos and keeps failed ones", () => {
    useSortStore.getState().stageCurrent({
      kind: "move",
      slotId: 1,
      destDir: "C:\\Photos\\01_Terpilih",
    });
    useSortStore.getState().stageCurrent({ kind: "trash" });
    useSortStore.getState().stageCurrent({
      kind: "move",
      slotId: 2,
      destDir: "C:\\Photos\\02_Edit",
    });

    // Simulate IMG_1 and IMG_3 succeeded, while IMG_2 failed
    useSortStore
      .getState()
      .clearProcessed([
        "C:\\Photos\\IMG_1.jpg",
        "C:\\Photos\\IMG_3.jpg",
      ]);

    const state = useSortStore.getState();
    expect(state.photos.map((p) => p.name)).toEqual(["IMG_2.jpg"]);
    expect(state.queue).toEqual({
      "C:\\Photos\\IMG_2.jpg": { kind: "trash" },
    });
    expect(state.currentIndex).toBe(0);
  });
});
