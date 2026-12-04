import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildIndex,
  defaultNode,
  type NodeData,
  type NodeIndex,
} from "./canvas-ydoc";
import {
  MARQUEE_DRAG_PX,
  marqueeHits,
  marqueeModeFor,
  pendingBecomesMarquee,
  pendingDragAction,
  rectContains,
  rectsIntersect,
  selectOnDown,
  selectableFor,
} from "../app/(office)/canvas/[id]/design/geom";

/** Страница 2000×2000, фрейм (0,0,800,600), внутри четыре картинки и один залоченный/скрытый. */
function scene(extra: Partial<Record<string, Partial<NodeData>>> = {}): NodeIndex {
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const frame = defaultNode("frame", { id: "frame", parentId: "page", index: "a0", x: 0, y: 0, w: 800, h: 600, name: "Фрейм 1", ...(extra.frame ?? {}) });
  const a = defaultNode("image", { id: "a", parentId: "frame", index: "a0", x: 40, y: 40, w: 120, h: 200, ...(extra.a ?? {}) });
  const b = defaultNode("image", { id: "b", parentId: "frame", index: "a1", x: 180, y: 40, w: 120, h: 200, ...(extra.b ?? {}) });
  const c = defaultNode("image", { id: "c", parentId: "frame", index: "a2", x: 320, y: 40, w: 120, h: 200, ...(extra.c ?? {}) });
  const d = defaultNode("image", { id: "d", parentId: "frame", index: "a3", x: 500, y: 300, w: 150, h: 150, ...(extra.d ?? {}) });
  const nodes: Record<string, NodeData> = { page, frame, a, b, c, d };
  return buildIndex(nodes);
}

test("rectContains: целиком внутри, на границе — да; чуть вылез — нет", () => {
  const box = { x: 0, y: 0, w: 100, h: 100 };
  assert.equal(rectContains(box, { x: 10, y: 10, w: 20, h: 20 }), true);
  assert.equal(rectContains(box, { x: 0, y: 0, w: 100, h: 100 }), true);
  assert.equal(rectContains(box, { x: 0, y: 0, w: 100, h: 101 }), false);
  assert.equal(rectContains(box, { x: -1, y: 0, w: 10, h: 10 }), false);
  assert.equal(rectsIntersect(box, { x: 90, y: 90, w: 20, h: 20 }), true);
  assert.equal(rectContains(box, { x: 90, y: 90, w: 20, h: 20 }), false);
});

test("рамка внутри фрейма: полностью покрытые картинки выделяются, фрейм сам — нет", () => {
  const ix = scene();
  // вокруг a и b, внутри фрейма
  const hits = marqueeHits(ix, "page", { x: 30, y: 30, w: 280, h: 220 });
  assert.deepEqual(hits.sort(), ["a", "b"]);
});

test("рамка снаружи, на странице, вокруг картинок во фрейме: проваливается в потомков, фрейм не выделяется", () => {
  const ix = scene();
  // рамка начинается левее/выше фрейма (страница) и покрывает a,b,c, но не весь фрейм и не d
  const hits = marqueeHits(ix, "page", { x: -20, y: -20, w: 480, h: 280 });
  assert.deepEqual(hits.sort(), ["a", "b", "c"]);
  assert.ok(!hits.includes("frame"));
  assert.ok(!hits.includes("d"));
});

test("рамка целиком вокруг фрейма выделяет фрейм, а не детей", () => {
  const ix = scene();
  const hits = marqueeHits(ix, "page", { x: -10, y: -10, w: 820, h: 620 });
  assert.deepEqual(hits, ["frame"]);
});

test("волна 1 п.1: по умолчанию рамка берёт задетые объекты (как в Figma); неполный фрейм сам не входит", () => {
  const ix = scene();
  // пересекает правый край b (x=180..300) и левый край c (x=320..440), ни одну не покрывает целиком
  const box = { x: 250, y: 20, w: 100, h: 80 };
  const hits = marqueeHits(ix, "page", box);
  assert.deepEqual(hits.sort(), ["b", "c"]);
  assert.ok(!hits.includes("frame"));
});

test("волна 1 п.1 / волна 2 п.2: режим contain — только целиком попавшие", () => {
  const ix = scene();
  assert.deepEqual(marqueeHits(ix, "page", { x: 250, y: 20, w: 100, h: 80 }, { mode: "contain" }), []);
  assert.deepEqual(marqueeHits(ix, "page", { x: 30, y: 30, w: 280, h: 220 }, { mode: "contain" }).sort(), ["a", "b"]);
});

test("волна 1 п.1: задетая группа выделяется целиком, а не её дети", () => {
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const g = defaultNode("group", { id: "g", parentId: "page", index: "a0", x: 0, y: 0, w: 300, h: 100 });
  const r1 = defaultNode("rect", { id: "r1", parentId: "g", index: "a0", x: 0, y: 0, w: 100, h: 100 });
  const r2 = defaultNode("rect", { id: "r2", parentId: "g", index: "a1", x: 200, y: 0, w: 100, h: 100 });
  const solo = defaultNode("rect", { id: "s", parentId: "page", index: "a1", x: 500, y: 0, w: 100, h: 100 });
  const ix = buildIndex({ page, g, r1, r2, s: solo });
  assert.deepEqual(marqueeHits(ix, "page", { x: 250, y: 50, w: 300, h: 10 }).sort(), ["g", "s"]);
});

test("волна 1 п.1: рамка лишь касается фрейма снаружи, детей не задевает — пусто", () => {
  const ix = scene();
  assert.deepEqual(marqueeHits(ix, "page", { x: 700, y: 500, w: 200, h: 200 }), []);
});

test("волна 1 п.2: нажать на невыделенный объект и тянуть — перемещение, не рамка", () => {
  const ix = scene();
  assert.equal(pendingDragAction({ ix, hitId: "a", viaLabel: false }), "move");
  // вложенный фрейм — обычный объект
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const top = defaultNode("frame", { id: "top", parentId: "page", index: "a0", x: 0, y: 0, w: 800, h: 600 });
  const inner = defaultNode("frame", { id: "inner", parentId: "top", index: "a0", x: 10, y: 10, w: 100, h: 100 });
  const kid = defaultNode("rect", { id: "k", parentId: "inner", index: "a0", x: 0, y: 0, w: 10, h: 10 });
  const ix2 = buildIndex({ page, top, inner, k: kid });
  assert.equal(pendingDragAction({ ix: ix2, hitId: "inner", viaLabel: false }), "move");
});

test("волна 1 п.2: фон верхнего фрейма с содержимым — рамка; за название фрейма — перемещение; пустой фрейм — перемещение", () => {
  const ix = scene();
  assert.equal(pendingDragAction({ ix, hitId: "frame", viaLabel: false }), "marquee");
  assert.equal(pendingDragAction({ ix, hitId: "frame", viaLabel: true }), "move");
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const empty = defaultNode("frame", { id: "e", parentId: "page", index: "a0", x: 0, y: 0, w: 100, h: 100 });
  assert.equal(pendingDragAction({ ix: buildIndex({ page, e: empty }), hitId: "e", viaLabel: false }), "move");
});

test("залоченные и скрытые рамкой не выделяются, в их детей не заходим", () => {
  const ix = scene({ b: { locked: true }, c: { visible: false } });
  const hits = marqueeHits(ix, "page", { x: 30, y: 30, w: 420, h: 220 });
  assert.deepEqual(hits, ["a"]);
  const ixLockedFrame = scene({ frame: { locked: true } });
  assert.deepEqual(marqueeHits(ixLockedFrame, "page", { x: 30, y: 30, w: 420, h: 220 }), []);
});

test("старт на картинке внутри фрейма: pending; порог движения MARQUEE_DRAG_PX", () => {
  const down = selectOnDown({ hitId: "a", selected: [], shift: false });
  assert.equal(down.action, "pending");
  if (down.action === "pending") {
    assert.equal(down.hitId, "a");
    assert.deepEqual(down.base, []);
    assert.deepEqual(down.next, ["a"]);
  }
  assert.equal(pendingBecomesMarquee(MARQUEE_DRAG_PX - 0.5), false);
  assert.equal(pendingBecomesMarquee(MARQUEE_DRAG_PX), true);
  assert.equal(pendingBecomesMarquee(10), true);
});

test("старт в пустом месте фрейма (хит — сам фрейм, не выделен): pending, drag станет рамкой и возьмёт детей", () => {
  const down = selectOnDown({ hitId: "frame", selected: [], shift: false });
  assert.equal(down.action, "pending");
  if (down.action === "pending") {
    assert.deepEqual(down.base, []);
    assert.deepEqual(down.next, ["frame"]);
  }
  const ix = scene();
  const hits = marqueeHits(ix, "page", { x: 30, y: 30, w: 280, h: 220 });
  assert.deepEqual(hits.sort(), ["a", "b"]);
});

test("старт снаружи на пустой странице: сразу рамка; покрывает картинки внутри фрейма", () => {
  const down = selectOnDown({ hitId: null, selected: [], shift: false });
  assert.equal(down.action, "marquee");
  if (down.action === "marquee") assert.deepEqual(down.base, []);
  const ix = scene();
  assert.deepEqual(marqueeHits(ix, "page", { x: -20, y: -20, w: 480, h: 280 }).sort(), ["a", "b", "c"]);
});

test("уже выделенный объект: move, а не рамка", () => {
  const down = selectOnDown({ hitId: "a", selected: ["a", "b"], shift: false });
  assert.equal(down.action, "move");
  if (down.action === "move") assert.deepEqual(down.next, ["a", "b"]);
});

test("Shift: клик по невыделенному — pending с базой текущего выделения; по выделенному — снять", () => {
  const add = selectOnDown({ hitId: "c", selected: ["a"], shift: true });
  assert.equal(add.action, "pending");
  if (add.action === "pending") {
    assert.deepEqual(add.base, ["a"]);
    assert.deepEqual(add.next, ["a", "c"]);
  }
  const off = selectOnDown({ hitId: "a", selected: ["a", "b"], shift: true });
  assert.equal(off.action, "toggle-off");
  if (off.action === "toggle-off") assert.deepEqual(off.next, ["b"]);
  const emptyShift = selectOnDown({ hitId: null, selected: ["a"], shift: true });
  assert.equal(emptyShift.action, "marquee");
  if (emptyShift.action === "marquee") assert.deepEqual(emptyShift.base, ["a"]);
});

test("QA P2-8: клик/ПКМ по содержимому маски выделяет маску (как группу), Ctrl — глубоко", () => {
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const mask = defaultNode("mask" as NodeData["type"], { id: "m", parentId: "page", index: "a0", x: 0, y: 0, w: 200, h: 200 });
  const shape = defaultNode("ellipse", { id: "e", parentId: "m", index: "a0", x: 0, y: 0, w: 200, h: 200 });
  const rect = defaultNode("rect", { id: "r", parentId: "m", index: "a1", x: 20, y: 20, w: 200, h: 200 });
  const ix = buildIndex({ page, m: mask, e: shape, r: rect });
  assert.equal(selectableFor(ix, "r", false), "m");
  assert.equal(selectableFor(ix, "e", false), "m");
  assert.equal(selectableFor(ix, "r", true), "r");
});

test("волна 2 п.2: «только целиком» — на Ctrl и ⌘; Alt на рамку не влияет", () => {
  assert.equal(marqueeModeFor({ ctrlKey: true, metaKey: false, altKey: false }), "contain");
  assert.equal(marqueeModeFor({ ctrlKey: false, metaKey: true, altKey: false }), "contain");
  assert.equal(marqueeModeFor({ ctrlKey: false, metaKey: false, altKey: true }), "touch");
  assert.equal(marqueeModeFor({ ctrlKey: false, metaKey: false, altKey: false }), "touch");
});
