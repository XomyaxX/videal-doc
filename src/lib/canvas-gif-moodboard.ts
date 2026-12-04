import type { MoodboardVideoBox } from "./canvas-moodboard-video-box";
import { moodboardVideoOverlayBox } from "./canvas-moodboard-video-box";
import type { CanvasAssetMeta } from "./canvas-video-assets";
import { isGifAssetMeta } from "./canvas-video-assets";

export type MoodboardGifEl = {
  id: string;
  type: string;
  fileId?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  customData?: { gifAnimate?: boolean } | null;
};

export type MoodboardGifItem = {
  elementId: string;
  assetKey: string;
  box: MoodboardVideoBox;
  animate: boolean;
};

export function listMoodboardGifs(
  elements: readonly MoodboardGifEl[],
  getMeta: (key: string) => CanvasAssetMeta | undefined,
  view: { scrollX: number; scrollY: number; zoom: number },
  container: { left: number; top: number },
  offsetParent: { left: number; top: number },
): MoodboardGifItem[] {
  const out: MoodboardGifItem[] = [];
  for (const el of elements) {
    if (el.type !== "image" || !el.fileId) continue;
    if (!isGifAssetMeta(getMeta(el.fileId))) continue;
    out.push({
      elementId: el.id,
      assetKey: el.fileId,
      box: moodboardVideoOverlayBox(
        { x: el.x, y: el.y, width: el.width, height: el.height, angle: el.angle },
        view,
        container,
        offsetParent,
      ),
      animate: el.customData?.gifAnimate !== false,
    });
  }
  return out;
}
