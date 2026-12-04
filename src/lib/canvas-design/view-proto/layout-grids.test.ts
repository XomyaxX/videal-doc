import { test } from "node:test";
import assert from "node:assert/strict";
import type { NodeData, NodeIndex, NodeType } from "@/lib/canvas-ydoc";
import {
  GRID_LINE_CAP,
  adjustDragScene,
  columnBands,
  defaultLayoutGrid,
  framesWithLayoutGrids,
  gridLinePositions,
  gridShapes,
  layoutSnapAxes,
  readLayoutGrids,
  rowBands,
  setLayoutGridsSnap,
} from "./layout-grids";

function node(partial: Partial<NodeData> & { id: string; type: NodeType }): NodeData {
  return {
    parentId: null,
    index: "a0",
    name: partial.id,
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    rotation: 0,
    opacity: 1,
    blendMode: "normal",
    fills: [],
    strokes: [],
    effects: [],
    cornerRadius: [0, 0, 0, 0],
    constraints: { h: "min", v: "min" },
    ...partial,
  };
}

test("чтение сеток отбрасывает мусор и ограничивает числа", () => {
  const raw = [
    { id: "a", kind: "columns", count: 2.4, gutter: -5, margin: 8, color: "#aabbcc" },
    { id: "a", kind: "rows", count: 3, gutter: 0, margin: 0, color: "#000000" },
    { id: "b", kind: "grid", count: 0, gutter: 0, margin: 0, color: "red" },
    { id: "c", kind: "nope", count: 2, gutter: 0, margin: 0 },
    null,
  ];
  assert.deepEqual(readLayoutGrids(raw), [
    { id: "a", kind: "columns", count: 2, gutter: 0, margin: 8, color: "#AABBCC" },
    { id: "b", kind: "grid", count: 1, gutter: 0, margin: 0, color: "#F24822" },
  ]);
  assert.deepEqual(readLayoutGrids(undefined), []);
  assert.equal(defaultLayoutGrid("columns", "n").count, 5);
});

test("колонки и строки делят фрейм с полем и интервалом", () => {
  assert.deepEqual(columnBands(100, 40, 2, 20, 10), [
    { x: 10, y: 0, w: 30, h: 40 },
    { x: 60, y: 0, w: 30, h: 40 },
  ]);
  assert.deepEqual(rowBands(100, 40, 2, 8, 4), [
    { x: 0, y: 4, w: 100, h: 12 },
    { x: 0, y: 24, w: 100, h: 12 },
  ]);
  assert.deepEqual(columnBands(30, 10, 4, 20, 10), []);
  const lines = gridLinePositions(25, 10, 0);
  assert.deepEqual(lines, [0, 10, 20]);
  assert.equal(gridLinePositions(1000, 1, 0).length, GRID_LINE_CAP);
  const shapes = gridShapes({ id: "g", kind: "grid", count: 10, gutter: 0, margin: 0, color: "#F24822" }, 20, 10);
  assert.equal(shapes.filter((s) => s.kind === "line").length, 5);
});

test("оси прилипания в мире и пусто на повёрнутом фрейме", () => {
  const page = node({ id: "p", type: "page" });
  const frame = node({
    id: "f",
    type: "frame",
    parentId: "p",
    x: 100,
    y: 0,
    w: 100,
    h: 40,
    layoutGrids: [{ id: "c", kind: "columns", count: 2, gutter: 0, margin: 0, color: "#F24822" }],
  });
  const ix: NodeIndex = { byId: { p: page, f: frame }, children: { p: [frame] }, pages: [page] };
  const axes = layoutSnapAxes(ix, "p");
  assert.deepEqual(axes.ys, []);
  assert.deepEqual(axes.xs.map((n) => Math.round(n)), [100, 150, 150, 200]);
  const turned = node({ ...frame, rotation: 45 });
  const ix2: NodeIndex = { byId: { p: page, f: turned }, children: { p: [turned] }, pages: [page] };
  assert.deepEqual(layoutSnapAxes(ix2, "p"), { xs: [], ys: [] });
  const hidden = node({ ...frame, visible: false });
  const ix3: NodeIndex = { byId: { p: page, f: hidden }, children: { p: [hidden] }, pages: [page] };
  assert.deepEqual(framesWithLayoutGrids(ix3, "p"), []);
});

test("прилипание к сетке: ближняя ось, Alt, Shift и выключенный показ", () => {
  const page = node({ id: "p", type: "page", guides: [{ id: "v", axis: "x", pos: 6 }] });
  const frame = node({
    id: "f",
    type: "frame",
    parentId: "p",
    x: 0,
    y: 0,
    w: 100,
    h: 40,
    layoutGrids: [{ id: "c", kind: "columns", count: 2, gutter: 0, margin: 0, color: "#F24822" }],
  });
  const rect = node({ id: "a", type: "rect", parentId: "p", x: 4, y: 0, w: 20, h: 10 });
  const ix: NodeIndex = {
    byId: { p: page, f: frame, a: rect },
    children: { p: [frame, rect] },
    pages: [page],
  };
  const base = { movingIds: ["a"], pageId: "p", ix, scale: 1, alt: false, shift: false, dx: 0, dy: 0 };
  setLayoutGridsSnap(true);
  assert.deepEqual(adjustDragScene(base), { dx: 2, dy: 0 });
  assert.deepEqual(adjustDragScene({ ...base, alt: true }), { dx: 0, dy: 0 });
  assert.deepEqual(adjustDragScene({ ...base, shift: true, dx: 0, dy: 3 }), { dx: 0, dy: 3 });
  setLayoutGridsSnap(false);
  assert.deepEqual(adjustDragScene(base), { dx: 2, dy: 0 });
  const noGuide = node({ id: "p", type: "page" });
  const ixOff: NodeIndex = { ...ix, byId: { ...ix.byId, p: noGuide } };
  assert.deepEqual(adjustDragScene({ ...base, ix: ixOff }), { dx: 0, dy: 0 });
  setLayoutGridsSnap(true);
  assert.deepEqual(adjustDragScene({ ...base, ix: ixOff }), { dx: -4, dy: 0 });
});
