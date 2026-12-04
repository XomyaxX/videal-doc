/**
 * Мини-карта: прямоугольники фреймов и прямоугольник камеры в пикселях виджета.
 * Вид холста: экран = мир * scale + сдвиг. Документ карта не меняет.
 */

export const MINIMAP_W = 196;
export const MINIMAP_H = 120;

export type MiniRect = { x: number; y: number; w: number; h: number };
export type MiniItem = MiniRect & { id: string; selected?: boolean };

export type MiniNode = {
  id: string;
  type: string;
  parentId: string | null;
  visible?: boolean;
};

export type MiniLayout = {
  world: MiniRect;
  /** Пикселей карты на одну мировую единицу. */
  scale: number;
  ox: number;
  oy: number;
  frames: MiniItem[];
  camera: MiniRect | null;
};

const PAD = 8;

export function cameraRect(view: { x: number; y: number; scale: number }, viewport: { w: number; h: number }): MiniRect | null {
  if (!(view.scale > 0) || !(viewport.w > 0) || !(viewport.h > 0)) return null;
  return { x: -view.x / view.scale, y: -view.y / view.scale, w: viewport.w / view.scale, h: viewport.h / view.scale };
}

/** Фреймы страницы. Если фреймов нет — остальные узлы верхнего уровня, чтобы карта не была пустой. */
export function pickMinimapItems(nodes: readonly MiniNode[], pageId: string): MiniNode[] {
  const top = nodes.filter((n) => n.parentId === pageId && n.type !== "page" && n.visible !== false);
  const frames = top.filter((n) => n.type === "frame");
  return frames.length ? frames : top;
}

function unionOf(list: MiniRect[]): MiniRect | null {
  if (!list.length) return null;
  const x = Math.min(...list.map((b) => b.x));
  const y = Math.min(...list.map((b) => b.y));
  const r = Math.max(...list.map((b) => b.x + Math.max(0, b.w)));
  const btm = Math.max(...list.map((b) => b.y + Math.max(0, b.h)));
  return { x, y, w: Math.max(1, r - x), h: Math.max(1, btm - y) };
}

export function layoutMinimap(frames: readonly MiniItem[], camera: MiniRect | null, map: { w: number; h: number }): MiniLayout | null {
  const frameBoxes: MiniRect[] = frames.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h }));
  const raw = unionOf(frameBoxes.length ? frameBoxes : camera ? [camera] : []);
  if (!raw || !(map.w > PAD * 2) || !(map.h > PAD * 2)) return null;
  const mx = raw.w * 0.08;
  const my = raw.h * 0.08;
  const world = { x: raw.x - mx, y: raw.y - my, w: raw.w + mx * 2, h: raw.h + my * 2 };
  const scale = Math.min((map.w - PAD * 2) / world.w, (map.h - PAD * 2) / world.h);
  if (!(scale > 0)) return null;
  const ox = (map.w - world.w * scale) / 2;
  const oy = (map.h - world.h * scale) / 2;
  const toMap = (box: MiniRect): MiniRect => ({
    x: ox + (box.x - world.x) * scale,
    y: oy + (box.y - world.y) * scale,
    w: Math.max(1, box.w * scale),
    h: Math.max(1, box.h * scale),
  });
  return {
    world,
    scale,
    ox,
    oy,
    frames: frames.map((f) => ({ ...toMap(f), id: f.id, selected: f.selected })),
    camera: camera ? toMap(camera) : null,
  };
}

export function worldFromMap(layout: Pick<MiniLayout, "world" | "scale" | "ox" | "oy">, mapX: number, mapY: number) {
  return {
    x: layout.world.x + (mapX - layout.ox) / layout.scale,
    y: layout.world.y + (mapY - layout.oy) / layout.scale,
  };
}

/** Камера смотрит так, чтобы мировая точка оказалась в центре окна. Масштаб тот же. */
export function viewCenteredOn(world: { x: number; y: number }, viewScale: number, viewport: { w: number; h: number }) {
  const scale = viewScale > 0 ? viewScale : 1;
  return { scale, x: viewport.w / 2 - world.x * scale, y: viewport.h / 2 - world.y * scale };
}

/** Сдвиг пальца по карте двигает вид: вправо по карте — камера вправо, холст уезжает влево. */
export function panViewByMap(
  view: { x: number; y: number; scale: number },
  layoutScale: number,
  dMapX: number,
  dMapY: number,
) {
  if (!(layoutScale > 0) || !(view.scale > 0)) return view;
  const dwx = dMapX / layoutScale;
  const dwy = dMapY / layoutScale;
  return { scale: view.scale, x: view.x - dwx * view.scale, y: view.y - dwy * view.scale };
}
