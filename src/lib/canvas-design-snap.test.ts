import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode, type NodeData, type NodeIndex } from "./canvas-ydoc";
import {
  SNAP_SCREEN_PX,
  aabbFromRotated,
  applySnappedAabb,
  buildSnapIndex,
  formatGuideNumber,
  lowerBound,
  measureBetween,
  nearestWithin,
  snapMove,
  snapResize,
  unionBoxes,
  viewportWorld,
  isSnapDebugEnabled,
  type Box,
  type SnapIndex,
} from "./canvas-design-snap";
import { planDragMove } from "./canvas-design-reparent";

const VIEW = { x: 0, y: 0, w: 4000, h: 3000 };

function idx(nodes: Record<string, NodeData>): NodeIndex {
  return buildIndex(nodes);
}

function pageScene(extra: Record<string, NodeData> = {}) {
  const page = defaultNode("page", { id: "page", index: "a0", w: 4000, h: 3000 });
  const nodes = { page, ...extra };
  return { ix: idx(nodes), pageId: "page", nodes };
}

function rect(id: string, x: number, y: number, w: number, h: number, parentId = "page", more: Partial<NodeData> = {}): NodeData {
  return defaultNode("rect", { id, parentId, index: id, x, y, w, h, name: id, ...more });
}

function frame(id: string, x: number, y: number, w: number, h: number, parentId = "page", more: Partial<NodeData> = {}): NodeData {
  return defaultNode("frame", { id, parentId, index: id, x, y, w, h, name: id, ...more });
}

function indexFor(movingIds: string[], nodes: Record<string, NodeData>, zoom = 1, extraSnapLines?: { axis: "x" | "y"; value: number }[]): SnapIndex {
  return buildSnapIndex({
    ix: idx({ ...nodes }),
    movingIds,
    viewport: VIEW,
    zoom,
    extraSnapLines,
  });
}

test("lowerBound и nearestWithin: бинарный поиск в пределах порога", () => {
  const v = [0, 10, 20, 30, 40];
  assert.equal(lowerBound(v, 20), 2);
  assert.equal(lowerBound(v, 21), 3);
  assert.equal(nearestWithin(v, 22, 3), 20);
  assert.equal(nearestWithin(v, 22, 1), null);
  assert.equal(nearestWithin(v, 8, 2), 10);
});

test("viewportWorld переводит экран во мир", () => {
  const b = viewportWorld({ x: 100, y: 50, scale: 2 }, { w: 800, h: 600 });
  assert.equal(b.x, -50);
  assert.equal(b.y, -25);
  assert.equal(b.w, 400);
  assert.equal(b.h, 300);
});

test("прилипание к левому краю и центру соседа", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m = rect("m", 200, 10, 50, 60);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m });
  const start: Box = { x: 200, y: 10, w: 50, h: 60 };
  // левый край m (200+dx) → правый край a (100), dx = -100, но мы подходим с dx=-97 (3 px до края)
  const edge = snapMove({ index, startBox: start, dx: -97, dy: 0 });
  assert.equal(edge.dx, -100);
  assert.ok(edge.guides.some((g) => g.kind === "align" && g.axis === "x" && g.value === 100));
  // центр m к центру a: a.cx=50, m.cx=225+dx → dx=-175; подход -173
  const mid = snapMove({ index, startBox: start, dx: -173, dy: 0 });
  assert.equal(mid.dx, -175);
  assert.ok(mid.guides.some((g) => g.kind === "align" && g.axis === "x" && Math.abs(g.value - 50) < 1e-6));
});

test("прилипание к краям и центру родительского фрейма", () => {
  const f = frame("f", 0, 0, 400, 300);
  const m = rect("m", 40, 40, 80, 60, "f");
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), f, m });
  const start: Box = { x: 40, y: 40, w: 80, h: 60 };
  // правый край m (120) к правому краю фрейма (400): dx=280, подход 277
  const r = snapMove({ index, startBox: start, dx: 277, dy: 0 });
  assert.equal(r.dx, 280);
  assert.ok(r.guides.some((g) => g.kind === "align" && g.axis === "x" && g.value === 400));
  // центр по Y: f.cy=150, m.cy=70+dy → dy=80
  const c = snapMove({ index, startBox: start, dx: 0, dy: 78 });
  assert.equal(c.dy, 80);
  assert.ok(c.guides.some((g) => g.kind === "align" && g.axis === "y" && g.value === 150));
});

test("порог 4 экранных px: зависит от зума", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m = rect("m", 200, 0, 50, 50);
  const start: Box = { x: 200, y: 0, w: 50, h: 50 };
  // до правого края a нужно сместить на -100; остаток 5 мировых единиц
  const z1 = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m }, 1);
  const miss = snapMove({ index: z1, startBox: start, dx: -95, dy: 0, pixelGrid: false });
  assert.equal(miss.dx, -95); // 5 > 4
  const hit = snapMove({ index: z1, startBox: start, dx: -96.5, dy: 0, pixelGrid: false });
  assert.equal(hit.dx, -100); // 3.5 <= 4
  // zoom 2 → порог 2 мировых
  const z2 = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m }, 2);
  const miss2 = snapMove({ index: z2, startBox: start, dx: -97, dy: 0, pixelGrid: false });
  assert.equal(miss2.dx, -97); // 3 > 2
  const hit2 = snapMove({ index: z2, startBox: start, dx: -98.5, dy: 0, pixelGrid: false });
  assert.equal(hit2.dx, -100);
  // zoom 0.5 → порог 8 мировых
  const z05 = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m }, 0.5);
  const hit05 = snapMove({ index: z05, startBox: start, dx: -93, dy: 0, pixelGrid: false });
  assert.equal(hit05.dx, -100); // 7 <= 8
});

test("Ctrl отключает прилипание (и пиксельную сетку)", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m = rect("m", 200, 10.4, 50, 50);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m });
  const start: Box = { x: 200, y: 10.4, w: 50, h: 50 };
  const r = snapMove({ index, startBox: start, dx: -99, dy: 0.3, ctrlKey: true });
  assert.equal(r.dx, -99);
  assert.equal(r.dy, 0.3);
  assert.equal(r.guides.length, 0);
});

test("пиксельная сетка округляет координаты, если нет объектного snap", () => {
  const m = rect("m", 10.4, 20.6, 50, 40);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), m });
  const r = snapMove({ index, startBox: { x: 10.4, y: 20.6, w: 50, h: 40 }, dx: 5, dy: 5 });
  // 15.4 → 15, 25.6 → 26
  assert.ok(Math.abs(r.dx - 4.6) < 1e-9, `dx=${r.dx}`);
  assert.ok(Math.abs(r.dy - 5.4) < 1e-9, `dy=${r.dy}`);
});

test("пиксельная сетка не уводит с линии объекта", () => {
  const a = rect("a", 0.3, 0, 100, 80);
  const m = rect("m", 200, 0, 50, 50);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m });
  const r = snapMove({ index, startBox: { x: 200, y: 0, w: 50, h: 50 }, dx: -99, dy: 0 });
  // левый край m должен сесть на правый край a = 100.3
  assert.ok(Math.abs(200 + r.dx - 100.3) < 1e-6);
});

test("равные промежутки по горизонтали: третий объект встаёт с тем же зазором", () => {
  // A 0-100, B 150-250 (зазор 50). M шириной 40 справа от B: цель x=300
  const a = rect("a", 0, 0, 100, 40);
  const b = rect("b", 150, 0, 100, 40);
  const m = rect("m", 310, 0, 40, 40);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, b, m });
  const r = snapMove({ index, startBox: { x: 310, y: 0, w: 40, h: 40 }, dx: -12, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(r.dx - -10) < 1e-6, `dx=${r.dx}`);
  const gaps = r.guides.filter((g) => g.kind === "gap" && g.axis === "x");
  assert.ok(gaps.length >= 2, `ожидали маркеры равных промежутков, получили ${JSON.stringify(r.guides)}`);
  assert.ok(gaps.every((g) => g.kind === "gap" && g.label === "50"));
});

test("равные промежутки: объект посередине между двумя", () => {
  const a = rect("a", 0, 0, 100, 40);
  const b = rect("b", 300, 0, 100, 40);
  const m = rect("m", 160, 0, 80, 40);
  // между A.r=100 и B.l=300 место 200, m.w=80 → x=160 ровно уже; подход с 163
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, b, m });
  const r = snapMove({ index, startBox: { x: 163, y: 0, w: 80, h: 40 }, dx: 0, dy: 0, pixelGrid: false });
  assert.ok(Math.abs(163 + r.dx - 160) < 1e-6, `x=${163 + r.dx}`);
});

test("равные промежутки по вертикали", () => {
  const a = rect("a", 0, 0, 40, 100);
  const b = rect("b", 0, 150, 40, 100);
  const m = rect("m", 0, 310, 40, 40);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, b, m });
  const r = snapMove({ index, startBox: { x: 0, y: 310, w: 40, h: 40 }, dx: 0, dy: -12, pixelGrid: false });
  assert.ok(Math.abs(r.dy - -10) < 1e-6, `dy=${r.dy}`);
  assert.ok(r.guides.some((g) => g.kind === "gap" && g.axis === "y" && g.label === "50"));
});

test("extraSnapLines участвуют в прилипании", () => {
  const m = rect("m", 50, 10, 40, 40);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), m }, 1, [{ axis: "x", value: 200 }]);
  const r = snapMove({ index, startBox: { x: 50, y: 10, w: 40, h: 40 }, dx: 148, dy: 0, pixelGrid: false });
  // левый край 50+148=198 → 200
  assert.equal(r.dx, 150);
  assert.ok(r.guides.some((g) => g.kind === "align" && g.axis === "x" && g.value === 200));
});

test("мультивыделение прилипает общим bbox", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m1 = rect("m1", 200, 0, 40, 40);
  const m2 = rect("m2", 260, 20, 40, 40);
  // общий bbox 200,0,100×60; правый край 300 → к 100? лучше левый 200 к 100
  const index = indexFor(["m1", "m2"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m1, m2 });
  const start = unionBoxes([
    { x: 200, y: 0, w: 40, h: 40 },
    { x: 260, y: 20, w: 40, h: 40 },
  ])!;
  assert.deepEqual(start, { x: 200, y: 0, w: 100, h: 60 });
  const r = snapMove({ index, startBox: start, dx: -98, dy: 0, pixelGrid: false });
  assert.equal(r.dx, -100);
});

test("поворот: snap идёт по AABB, не по локальным рёбрам", () => {
  // квадрат 100×100 с центром в (0,0) повёрнут на 45°: AABB сторона 100√2, центр 0
  const box = aabbFromRotated({ x: -50, y: -50, width: 100, height: 100, rotation: 45 });
  assert.ok(Math.abs(box.w - 100 * Math.SQRT2) < 0.01);
  assert.ok(Math.abs(box.h - 100 * Math.SQRT2) < 0.01);
  assert.ok(Math.abs(box.x + box.w / 2) < 0.01);
  const snapped = applySnappedAabb({ x: -50, y: -50, width: 100, height: 100, rotation: 45 }, { x: box.x, y: box.y - 10, w: box.w, h: box.h });
  assert.ok(Math.abs(snapped.y - -60) < 0.01);
  assert.equal(snapped.rotation, 45);
});

test("скрытые и чужой родитель и объекты вне вьюпорта не попадают в индекс", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const f = frame("f", 0, 0, 400, 300);
  const m = rect("m", 40, 40, 40, 40, "f");
  const hidden = rect("h", 200, 40, 40, 40, "f", { visible: false });
  const otherParent = frame("g", 500, 0, 200, 200);
  const stranger = rect("s", 520, 20, 40, 40, "g");
  const far = rect("far", 8000, 40, 40, 40, "f");
  const index = indexFor(["m"], { page, f, m, hidden, otherParent, stranger, far }, 1);
  const ids = index.targets.map((t) => t.id).sort();
  assert.ok(ids.includes("f"));
  assert.ok(!ids.includes("h"));
  assert.ok(!ids.includes("s"));
  assert.ok(!ids.includes("far"));
  assert.ok(!ids.includes("m"));
});

test("потомки перетаскиваемого не являются целями", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const f = frame("f", 0, 0, 400, 300);
  const kid = rect("kid", 20, 20, 40, 40, "f");
  const index = indexFor(["f"], { page, f, kid });
  assert.ok(!index.targets.some((t) => t.id === "kid" || t.id === "f"));
});

test("snapResize: тянем правый край к соседу", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m = rect("m", 200, 0, 50, 80);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m });
  const r = snapResize({
    index,
    startBox: { x: 200, y: 0, w: 50, h: 80 },
    nextBox: { x: 200, y: 0, w: 99, h: 80 }, // правый край 299, целимся в ? нет соседа справа
    pixelGrid: false,
  });
  // левый край соседа a не справа. Подтянем правый край m к левому? a.l=0, не близко.
  // Сцена: ресайз влево не. Новый кейс: правый край к 300 extra? 
  // Сосед справа:
  const b = rect("b", 400, 0, 50, 80);
  const index2 = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m, b });
  const r2 = snapResize({
    index: index2,
    startBox: { x: 200, y: 0, w: 50, h: 80 },
    nextBox: { x: 200, y: 0, w: 197, h: 80 }, // правый край 397 → 400
    pixelGrid: false,
  });
  assert.ok(Math.abs(r2.box.w - 200) < 1e-6, `w=${r2.box.w}`);
  assert.equal(r2.box.x, 200);
  assert.ok(r2.guides.some((g) => g.kind === "align" && g.axis === "x" && g.value === 400));
  void r;
});

test("snapResize + Ctrl не меняет коробку", () => {
  const a = rect("a", 400, 0, 50, 80);
  const m = rect("m", 200, 0, 50, 80);
  const index = indexFor(["m"], { page: defaultNode("page", { id: "page", index: "a0" }), a, m });
  const next: Box = { x: 200, y: 0, w: 197, h: 80 };
  const r = snapResize({ index, startBox: { x: 200, y: 0, w: 50, h: 80 }, nextBox: next, ctrlKey: true });
  assert.deepEqual(r.box, next);
  assert.equal(r.guides.length, 0);
});

test("measureBetween: внутри фрейма — четыре отступа; рядом — зазор", () => {
  const inner: Box = { x: 20, y: 30, w: 40, h: 50 };
  const fr: Box = { x: 0, y: 0, w: 200, h: 150 };
  const inside = measureBetween(inner, fr);
  const xs = inside.filter((g) => g.axis === "x").map((g) => ("label" in g ? g.label : ""));
  const ys = inside.filter((g) => g.axis === "y").map((g) => ("label" in g ? g.label : ""));
  assert.deepEqual(xs.sort(), ["140", "20"]);
  assert.deepEqual(ys.sort(), ["30", "70"]);
  const a: Box = { x: 0, y: 0, w: 100, h: 40 };
  const b: Box = { x: 150, y: 0, w: 50, h: 40 };
  const gap = measureBetween(a, b);
  assert.ok(gap.some((g) => g.kind === "distance" && g.axis === "x" && g.label === "50"));
});

test("planDragMove передаёт snap и Ctrl: без Ctrl прилипает, с Ctrl — нет", () => {
  const a = rect("a", 0, 0, 100, 80);
  const m = rect("m", 200, 0, 50, 50);
  const nodes = { page: defaultNode("page", { id: "page", index: "a0" }), a, m };
  const ix = idx(nodes);
  const index = indexFor(["m"], nodes);
  const start = { x: 200, y: 0 };
  const snap = (input: { dx: number; dy: number; ctrlKey: boolean; nodeIds: string[] }) => {
    const r = snapMove({ index, startBox: { x: 200, y: 0, w: 50, h: 50 }, dx: input.dx, dy: input.dy, ctrlKey: input.ctrlKey, pixelGrid: false });
    return { dx: r.dx, dy: r.dy };
  };
  const moved = planDragMove({
    start,
    world: { x: 200 - 99, y: 0 },
    scale: 1,
    alreadyMoved: true,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    spaceHeld: false,
    ix,
    pageId: "page",
    nodeIds: ["m"],
    snap,
  });
  assert.equal(moved.ignore, false);
  if (!moved.ignore) assert.equal(moved.dx, -100);
  const nosnap = planDragMove({
    start,
    world: { x: 200 - 99, y: 0 },
    scale: 1,
    alreadyMoved: true,
    shiftKey: false,
    altKey: false,
    ctrlKey: true,
    spaceHeld: false,
    ix,
    pageId: "page",
    nodeIds: ["m"],
    snap,
  });
  assert.equal(nosnap.ignore, false);
  if (!nosnap.ignore) assert.equal(nosnap.dx, -99);
});

test("перф: 500 соседей, индекс один раз, snapMove без заметной задержки", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const nodes: Record<string, NodeData> = { page };
  // сетка 25×20 = 500, шаг 80, вьюпорт большой
  for (let i = 0; i < 500; i++) {
    const col = i % 25;
    const row = Math.floor(i / 25);
    const id = `n${i}`;
    nodes[id] = rect(id, col * 80, row * 80, 40, 40);
  }
  const moving = "n0";
  const tBuild0 = performance.now();
  const index = indexFor([moving], nodes, 1);
  const buildMs = performance.now() - tBuild0;
  assert.ok(index.targets.length >= 400, `targets=${index.targets.length}`);
  const start: Box = { x: 0, y: 0, w: 40, h: 40 };
  for (let k = 0; k < 30; k++) snapMove({ index, startBox: start, dx: 3, dy: 2, pixelGrid: false });
  const times: number[] = [];
  for (let k = 0; k < 100; k++) {
    const r = snapMove({ index, startBox: start, dx: 3 + (k % 7) * 0.3, dy: 2, pixelGrid: false });
    times.push(r.ms);
    assert.ok(Number.isFinite(r.dx));
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const p95 = times[Math.floor(times.length * 0.95)];
  const avg = times.reduce((s, v) => s + v, 0) / times.length;
  console.log(`snap perf: build=${buildMs.toFixed(2)}ms avg=${avg.toFixed(3)}ms median=${median.toFixed(3)}ms p95=${p95.toFixed(3)}ms targets=${index.targets.length}`);
  assert.ok(buildMs < 80, `построение индекса слишком медленное: ${buildMs}ms`);
  assert.ok(median < 8, `медиана кадра ${median}ms слишком велика`);
});

test("formatGuideNumber: целые без точки", () => {
  assert.equal(formatGuideNumber(50), "50");
  assert.equal(formatGuideNumber(12.25), "12.3");
  assert.equal(SNAP_SCREEN_PX, 4);
});

test("isSnapDebugEnabled: по умолчанию выключен; ?debug=snap или localStorage.vdDebugSnap=1 включают", () => {
  assert.equal(isSnapDebugEnabled(), false);
  assert.equal(isSnapDebugEnabled(""), false);
  assert.equal(isSnapDebugEnabled("?foo=1"), false);
  assert.equal(isSnapDebugEnabled("?debug=other"), false);
  assert.equal(isSnapDebugEnabled("?debug=snap"), true);
  assert.equal(isSnapDebugEnabled("debug=snap"), true);
  assert.equal(isSnapDebugEnabled("?x=1&debug=snap&y=2"), true);
  const off = { getItem: (k: string) => (k === "vdDebugSnap" ? "0" : null) };
  const on = { getItem: (k: string) => (k === "vdDebugSnap" ? "1" : null) };
  assert.equal(isSnapDebugEnabled("", off), false);
  assert.equal(isSnapDebugEnabled("", on), true);
  assert.equal(isSnapDebugEnabled("?debug=other", on), true);
  const boom = { getItem: () => { throw new Error("blocked"); } };
  assert.equal(isSnapDebugEnabled("", boom), false);
  assert.equal(isSnapDebugEnabled("?debug=snap", boom), true);
});
