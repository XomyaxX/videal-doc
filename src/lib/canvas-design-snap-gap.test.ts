// Холст, дизайн, волна 6, п.35: равные промежутки — розовые отметки и привязка к равному шагу (как в Figma).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode, type NodeData } from "./canvas-ydoc";
import {
  GAP_GUIDE_COLOR,
  GUIDE_COLOR,
  buildSnapIndex,
  dropShadowedDistances,
  guidePrimitives,
  rowSpans,
  snapMove,
  type Guide,
} from "./canvas-design-snap";

const VIEW = { x: 0, y: 0, w: 4000, h: 3000 };
const page = () => defaultNode("page", { id: "page", index: "a0", w: 4000, h: 3000 });
const rect = (id: string, x: number, y: number, w: number, h: number): NodeData =>
  defaultNode("rect", { id, parentId: "page", index: id, x, y, w, h, name: id });

function scene(moving: string[], list: NodeData[]) {
  const nodes: Record<string, NodeData> = { page: page() };
  for (const n of list) nodes[n.id] = n;
  return buildSnapIndex({ ix: buildIndex(nodes), movingIds: moving, viewport: VIEW, zoom: 1 });
}

test("цвета: розовый отличается от красного направляющих", () => {
  assert.notEqual(GAP_GUIDE_COLOR.toLowerCase(), GUIDE_COLOR.toLowerCase());
  assert.match(GAP_GUIDE_COLOR, /^#[0-9a-f]{6}$/i);
});

test("п.35: равный шаг по X — привязка, оба промежутка розовые с подписью 50", () => {
  const index = scene(["m"], [rect("a", 0, 0, 100, 40), rect("b", 150, 0, 100, 40), rect("m", 330, 0, 40, 40)]);
  // m.x=330 → хотим 300 (зазор 50 после b); тянем к 303
  const r = snapMove({ index, startBox: { x: 330, y: 0, w: 40, h: 40 }, dx: -27, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(330 + r.dx - 300) < 1e-6, `x=${330 + r.dx}`);
  const gaps = r.guides.filter((g) => g.kind === "gap");
  assert.equal(gaps.length, 2);
  assert.ok(gaps.every((g) => g.kind === "gap" && g.label === "50" && g.axis === "x"));
  const spans = gaps.map((g) => (g.kind === "gap" ? [g.from, g.to] : []));
  assert.deepEqual(spans.sort((p, q) => p[0] - q[0]), [[100, 150], [250, 300]]);
});

test("п.35: красная подпись расстояния не дублирует розовую отметку", () => {
  const index = scene(["m"], [rect("a", 0, 0, 100, 40), rect("b", 150, 0, 100, 40), rect("m", 330, 0, 40, 40)]);
  const r = snapMove({ index, startBox: { x: 330, y: 0, w: 40, h: 40 }, dx: -27, dy: 0, pixelGrid: false });
  const dist = r.guides.filter((g) => g.kind === "distance" && g.axis === "x");
  assert.equal(dist.length, 0, JSON.stringify(dist));
});

test("п.35: вертикальный равный шаг, подпись 30", () => {
  const index = scene(["m"], [rect("a", 0, 0, 40, 60), rect("b", 0, 90, 40, 60), rect("m", 0, 230, 40, 40)]);
  const r = snapMove({ index, startBox: { x: 0, y: 230, w: 40, h: 40 }, dx: 0, dy: -52, pixelGrid: false });
  assert.ok(Math.abs(230 + r.dy - 180) < 1e-6, `y=${230 + r.dy}`);
  assert.ok(r.guides.filter((g) => g.kind === "gap" && g.axis === "y" && g.label === "30").length >= 2);
});

test("п.35: другой зазор — равных отметок нет", () => {
  const index = scene(["m"], [rect("a", 0, 0, 100, 40), rect("b", 150, 0, 100, 40), rect("m", 360, 0, 40, 40)]);
  const r = snapMove({ index, startBox: { x: 360, y: 0, w: 40, h: 40 }, dx: 0, dy: 0, pixelGrid: false });
  assert.equal(r.guides.filter((g) => g.kind === "gap").length, 0);
});

test("п.35: дальше порога (4 px) привязки нет", () => {
  const index = scene(["m"], [rect("a", 0, 0, 100, 40), rect("b", 150, 0, 100, 40), rect("m", 330, 0, 40, 40)]);
  const r = snapMove({ index, startBox: { x: 330, y: 0, w: 40, h: 40 }, dx: -22, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(r.dx - -22) < 1e-6, `dx=${r.dx}`);
  assert.equal(r.guides.filter((g) => g.kind === "gap").length, 0);
});

test("п.35: Ctrl отключает привязку к равному шагу", () => {
  const index = scene(["m"], [rect("a", 0, 0, 100, 40), rect("b", 150, 0, 100, 40), rect("m", 330, 0, 40, 40)]);
  const r = snapMove({ index, startBox: { x: 330, y: 0, w: 40, h: 40 }, dx: -27, dy: 0, ctrlKey: true });
  assert.equal(r.dx, -27);
  assert.equal(r.guides.length, 0);
});

test("п.35: зазор из другого ряда не даёт привязку (только объекты в одном ряду)", () => {
  // в нижнем ряду c–d зазор 70, но m в верхнем ряду и с ними не пересекается по Y
  const list = [rect("a", 0, 0, 100, 40), rect("c", 0, 500, 100, 40), rect("d", 170, 500, 100, 40), rect("m", 400, 0, 40, 40)];
  const index = scene(["m"], list);
  // правый край d = 270, +70 = 340: m.x=343 раньше липла бы, теперь нет
  const r = snapMove({ index, startBox: { x: 400, y: 0, w: 40, h: 40 }, dx: -57, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(r.dx - -57) < 1e-6, `dx=${r.dx}`);
  assert.equal(r.guides.filter((g) => g.kind === "gap").length, 0);
});

test("п.35: зазор из того же ряда по-прежнему работает рядом с чужим рядом", () => {
  const list = [
    rect("a", 0, 0, 100, 40),
    rect("b", 150, 0, 100, 40),
    rect("c", 0, 500, 100, 40),
    rect("d", 170, 500, 100, 40),
    rect("m", 330, 0, 40, 40),
  ];
  const index = scene(["m"], list);
  const r = snapMove({ index, startBox: { x: 330, y: 0, w: 40, h: 40 }, dx: -27, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(330 + r.dx - 300) < 1e-6);
  assert.ok(r.guides.some((g) => g.kind === "gap" && g.label === "50"));
});

test("rowSpans: без лишних возвращает тот же массив (кэш пар годен)", () => {
  const s = [{ id: "a", a: 0, b: 10, c0: 0, c1: 10 }];
  assert.equal(rowSpans(s, 0, 5), s);
  const two = [...s, { id: "z", a: 20, b: 30, c0: 100, c1: 110 }];
  assert.deepEqual(rowSpans(two, 0, 5).map((x) => x.id), ["a"]);
});

test("guidePrimitives: gap → tone gap у линий, засечек и подписи; остальные без tone", () => {
  const gap: Guide = { kind: "gap", axis: "x", from: 100, to: 150, at: 20, label: "50" };
  const dist: Guide = { kind: "distance", axis: "x", from: 100, to: 150, at: 20, label: "50" };
  const align: Guide = { kind: "align", axis: "x", value: 5, start: 0, end: 10 };
  const g = guidePrimitives([gap], 1);
  assert.equal(g.length, 4);
  assert.ok(g.every((p) => p.tone === "gap"));
  assert.ok(guidePrimitives([dist, align], 1).every((p) => p.tone === undefined));
});

test("dropShadowedDistances: убирает только совпавшие с gap по оси и отрезку", () => {
  const gap: Guide = { kind: "gap", axis: "x", from: 100, to: 150, at: 20, label: "50" };
  const same: Guide = { kind: "distance", axis: "x", from: 100, to: 150, at: 22, label: "50" };
  const other: Guide = { kind: "distance", axis: "x", from: 0, to: 30, at: 22, label: "30" };
  const otherAxis: Guide = { kind: "distance", axis: "y", from: 100, to: 150, at: 22, label: "50" };
  assert.deepEqual(dropShadowedDistances([gap, same, other, otherAxis]), [gap, other, otherAxis]);
  const only = [same, other];
  assert.equal(dropShadowedDistances(only), only);
});
