import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MINIMAP_H,
  MINIMAP_W,
  cameraRect,
  layoutMinimap,
  panViewByMap,
  pickMinimapItems,
  viewCenteredOn,
  worldFromMap,
} from "./minimap";

test("камера — видимый прямоугольник мира", () => {
  assert.deepEqual(cameraRect({ x: 80, y: 40, scale: 2 }, { w: 400, h: 300 }), { x: -40, y: -20, w: 200, h: 150 });
  assert.equal(cameraRect({ x: 0, y: 0, scale: 0 }, { w: 100, h: 100 }), null);
  assert.equal(cameraRect({ x: 0, y: 0, scale: 1 }, { w: 0, h: 10 }), null);
});

test("на карту попадают фреймы страницы, скрытые и чужая страница — нет", () => {
  const nodes = [
    { id: "p", type: "page", parentId: null },
    { id: "f1", type: "frame", parentId: "p" },
    { id: "hide", type: "frame", parentId: "p", visible: false },
    { id: "rect", type: "rect", parentId: "p" },
    { id: "inner", type: "frame", parentId: "f1" },
    { id: "p2", type: "page", parentId: null },
    { id: "ff", type: "frame", parentId: "p2" },
  ];
  assert.deepEqual(pickMinimapItems(nodes, "p").map((n) => n.id), ["f1"]);
  assert.deepEqual(pickMinimapItems(nodes.filter((n) => n.id !== "f1" && n.id !== "hide"), "p").map((n) => n.id), ["rect"]);
  assert.deepEqual(pickMinimapItems(nodes, "p2").map((n) => n.id), ["ff"]);
});

test("центр камеры на карте возвращает тот же вид", () => {
  const view = { x: 80, y: 40, scale: 2 };
  const viewport = { w: 400, h: 300 };
  const camera = cameraRect(view, viewport);
  assert.ok(camera);
  const layout = layoutMinimap([{ id: "f", x: 0, y: 0, w: 200, h: 100 }], camera, { w: MINIMAP_W, h: MINIMAP_H });
  assert.ok(layout?.camera);
  const center = worldFromMap(layout, layout.camera.x + layout.camera.w / 2, layout.camera.y + layout.camera.h / 2);
  const back = viewCenteredOn(center, view.scale, viewport);
  assert.ok(Math.abs(back.x - view.x) < 1e-6);
  assert.ok(Math.abs(back.y - view.y) < 1e-6);
  assert.equal(back.scale, 2);
  assert.ok(layout.frames[0].w >= 1 && layout.frames[0].h >= 1);
});

test("сдвиг по карте двигает вид и не меняет масштаб", () => {
  const view = { x: 100, y: 20, scale: 2 };
  const next = panViewByMap(view, 0.5, 10, -4);
  assert.deepEqual(next, { x: 60, y: 36, scale: 2 });
  assert.equal(panViewByMap(view, 0, 10, 0), view);
});

test("точка мира встаёт в центр окна", () => {
  assert.deepEqual(viewCenteredOn({ x: 10, y: 5 }, 2, { w: 200, h: 100 }), { scale: 2, x: 80, y: 40 });
});
