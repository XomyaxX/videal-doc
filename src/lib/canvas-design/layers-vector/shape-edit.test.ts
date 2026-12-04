import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode } from "@/lib/canvas-ydoc";
import { polygonVertices, nodeShapePath } from "./shapes";
import {
  clampShapeCount,
  countAfterDrag,
  countAxis,
  countHandlePoint,
  flipLocal,
  percentToRatio,
  pickShapeHandle,
  polygonRatioAt,
  polygonRatioHandle,
  ratioToPercent,
  readShapeCount,
  roundedPolygonPath,
  shapeCountPatch,
  shapeRatio,
  shapeRatioPatch,
  starInnerRay,
  starRatioAlong,
} from "./shape-edit";

const close = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("счётчик: 3..60, чтение без потолка", () => {
  assert.equal(clampShapeCount(2), 3);
  assert.equal(clampShapeCount(3.4), 3);
  assert.equal(clampShapeCount(3.6), 4);
  assert.equal(clampShapeCount(80), 60);
  assert.equal(clampShapeCount(Number.NaN), 3);
  assert.equal(readShapeCount({ type: "polygon" }), 3);
  assert.equal(readShapeCount({ type: "star" }), 5);
  assert.equal(readShapeCount({ type: "polygon", sides: 80 }), 80);
  assert.equal(readShapeCount({ type: "star", starPoints: 7.2 }), 7);
});

test("ratio: процент и поля документа", () => {
  assert.equal(shapeRatio({ type: "star" }), 0.382);
  assert.equal(shapeRatio({ type: "polygon" }), 0);
  assert.equal(shapeRatio({ type: "star", innerRadius: 1.4 }), 1);
  assert.equal(ratioToPercent(0.382), 38.2);
  assert.equal(percentToRatio(38.2), 0.382);
  assert.equal(percentToRatio(140), 1);
  assert.deepEqual(shapeCountPatch("polygon", 6), { sides: 6, points: undefined });
  assert.deepEqual(shapeCountPatch("star", 100), { starPoints: 60 });
  assert.deepEqual(shapeRatioPatch("star", 0.5), { innerRadius: 0.5 });
  assert.deepEqual(shapeRatioPatch("polygon", 0.25), { cornerRatio: 0.25 });
});

test("ручка счёта: шаг 16 px и касательная вправо у верхней вершины", () => {
  assert.equal(countAfterDrag(5, 15), 5);
  assert.equal(countAfterDrag(5, 16), 6);
  assert.equal(countAfterDrag(5, -16), 4);
  assert.equal(countAfterDrag(3, -40), 3);
  assert.equal(countAfterDrag(60, 32), 60);
  assert.equal(countAfterDrag(80, 0), 80);
  assert.equal(countAfterDrag(80, 16), 60);
  const axis = countAxis({ x: 0, y: -10 }, { x: 0, y: 0 });
  close(axis.x, 1);
  close(axis.y, 0);
  const handle = countHandlePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 4);
  close(handle.x, 14);
  close(handle.y, 0);
});

test("скругление многоугольника: ручка и обратное чтение совпадают", () => {
  const vertex = { x: 50, y: 0 };
  const center = { x: 50, y: 50 };
  const at0 = polygonRatioHandle(vertex, center, 0);
  const at1 = polygonRatioHandle(vertex, center, 1);
  close(polygonRatioAt(at0, vertex, center), 0);
  close(polygonRatioAt(at1, vertex, center), 1);
  close(polygonRatioAt(vertex, vertex, center), 0);
  assert.ok(at0.y > vertex.y);
  assert.ok(at1.y > at0.y);
});

test("звезда: внутренний луч совпадает с вершиной, проекция даёт ratio", () => {
  const w = 100;
  const h = 40;
  const ratio = 0.5;
  const pts = polygonVertices({ type: "star", w, h, starPoints: 5, innerRadius: ratio });
  const ray = starInnerRay(w, h, 5);
  const inner = pts[1];
  close(inner.x, ray.center.x + (ray.outer.x - ray.center.x) * ratio);
  close(inner.y, ray.center.y + (ray.outer.y - ray.center.y) * ratio);
  close(starRatioAlong(inner, ray.center, ray.outer), ratio);
  close(starRatioAlong(ray.center, ray.center, ray.outer), 0);
  close(starRatioAlong(ray.outer, ray.center, ray.outer), 1);
});

test("попадание в ручку — ближайшая в радиусе", () => {
  const handles = [
    { kind: "count" as const, x: 0, y: 0 },
    { kind: "ratio" as const, x: 10, y: 0 },
  ];
  assert.equal(pickShapeHandle({ x: 0.4, y: 0 }, handles, 1), "count");
  assert.equal(pickShapeHandle({ x: 8, y: 0 }, handles, 1), "ratio");
  assert.equal(pickShapeHandle({ x: 30, y: 0 }, handles, 1), null);
  assert.equal(pickShapeHandle({ x: 12, y: 0 }, handles, 2, 10), "ratio");
});

test("отражение локальной точки вокруг центра", () => {
  assert.deepEqual(flipLocal({ x: 10, y: 4 }, 30, 20, true, false), { x: 20, y: 4 });
  assert.deepEqual(flipLocal({ x: 10, y: 4 }, 30, 20, false, true), { x: 10, y: 16 });
});

test("контур: острый многоугольник без Q, скругление пишет Q, звезда зависит от innerRadius", () => {
  const sharp = nodeShapePath(defaultNode("polygon", { id: "p", w: 40, h: 40, sides: 4 }));
  assert.equal(sharp.includes("Q"), false);
  assert.equal(roundedPolygonPath([{ x: 0, y: 0 }, { x: 10, y: 0 }], 1), "");
  const round = nodeShapePath(defaultNode("polygon", { id: "p2", w: 40, h: 40, sides: 4, cornerRatio: 1 }));
  assert.equal(round.includes("Q"), true);
  assert.equal(round.endsWith("Z"), true);
  const a = nodeShapePath(defaultNode("star", { id: "s1", w: 40, h: 40, starPoints: 5, innerRadius: 0.2 }));
  const b = nodeShapePath(defaultNode("star", { id: "s2", w: 40, h: 40, starPoints: 5, innerRadius: 0.8 }));
  assert.notEqual(a, b);
  const tri = nodeShapePath(defaultNode("polygon", { id: "p3", w: 30, h: 30, sides: 3 }));
  const hex = nodeShapePath(defaultNode("polygon", { id: "p4", w: 30, h: 30, sides: 6 }));
  assert.notEqual(tri, hex);
});
