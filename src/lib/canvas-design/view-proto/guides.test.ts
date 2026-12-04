import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  defaultNode,
  docToSnapshot,
  insertNodes,
  newUndoManager,
  updateNodes,
  type NodeData,
  type NodeIndex,
  type NodeType,
} from "@/lib/canvas-ydoc";
import {
  addGuide,
  adjustDrag,
  adjustDragToGuides,
  droppedOnRuler,
  guideScreen,
  hitGuide,
  moveGuide,
  readGuides,
  registerDragAdjust,
  removeGuide,
  roundGuide,
  snapBoundsToGuides,
  type PageGuide,
} from "./guides";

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

test("чтение направляющих отбрасывает мусор и повторы", () => {
  const raw = [
    { id: "a", axis: "x", pos: 10 },
    { id: "a", axis: "y", pos: 99 },
    { axis: "x", pos: 1 },
    { id: "b", axis: "z", pos: 2 },
    { id: "c", axis: "y", pos: Number.NaN },
    null,
    { id: "d", axis: "y", pos: -12.5 },
  ];
  assert.deepEqual(readGuides(raw), [
    { id: "a", axis: "x", pos: 10 },
    { id: "d", axis: "y", pos: -12.5 },
  ]);
  assert.deepEqual(readGuides(undefined), []);
  assert.deepEqual(readGuides({}), []);
});

test("добавление, сдвиг и удаление не портят остальные", () => {
  const base: PageGuide[] = [
    { id: "a", axis: "x", pos: 10 },
    { id: "b", axis: "y", pos: 20 },
  ];
  const added = addGuide(base, { id: "c", axis: "x", pos: 30 });
  assert.deepEqual(added.map((g) => g.id), ["a", "b", "c"]);
  assert.deepEqual(addGuide(added, { id: "a", axis: "y", pos: 5 }).find((g) => g.id === "a"), {
    id: "a",
    axis: "y",
    pos: 5,
  });
  assert.equal(moveGuide(base, "b", 48).find((g) => g.id === "b")?.pos, 48);
  assert.equal(moveGuide(base, "нет", 1).length, 2);
  assert.deepEqual(removeGuide(base, "a").map((g) => g.id), ["b"]);
  assert.equal(roundGuide(-0), 0);
  assert.equal(roundGuide(1.234), 1.23);
});

test("экран направляющей и попадание", () => {
  const guides: PageGuide[] = [
    { id: "v", axis: "x", pos: 100 },
    { id: "h", axis: "y", pos: 40 },
  ];
  const view = { x: 80, y: 10, scale: 2 };
  assert.equal(guideScreen(100, view.x, view.scale), 280);
  assert.equal(hitGuide(guides, view, { x: 278, y: 0 }, 5)?.id, "v");
  assert.equal(hitGuide(guides, view, { x: 0, y: 92 }, 5)?.id, "h");
  assert.equal(hitGuide(guides, view, { x: 0, y: 200 }, 5), null);
  assert.equal(hitGuide(guides, { x: 0, y: 0, scale: 0 }, { x: 0, y: 0 }), null);
});

test("отпускание на линейке удаляет только свою ось", () => {
  assert.equal(droppedOnRuler("x", 8, 100, true, 20), true);
  assert.equal(droppedOnRuler("x", -4, 100, true, 20), true);
  assert.equal(droppedOnRuler("x", 30, 5, true, 20), false);
  assert.equal(droppedOnRuler("y", 100, 19, true, 20), true);
  assert.equal(droppedOnRuler("y", 2, 40, true, 20), false);
  assert.equal(droppedOnRuler("x", 0, 0, false, 20), false);
});

test("прилипание прямоугольника к краю и к центру", () => {
  const bounds = { x: 10, y: 20, w: 100, h: 40 };
  assert.deepEqual(snapBoundsToGuides(bounds, [{ id: "v", axis: "x", pos: 12 }], 5), { dx: 2, dy: 0 });
  assert.deepEqual(snapBoundsToGuides(bounds, [{ id: "v", axis: "x", pos: 112 }], 5), { dx: 2, dy: 0 });
  assert.deepEqual(snapBoundsToGuides(bounds, [{ id: "v", axis: "x", pos: 62 }], 5), { dx: 2, dy: 0 });
  assert.deepEqual(snapBoundsToGuides(bounds, [{ id: "h", axis: "y", pos: 64 }], 5), { dx: 0, dy: 4 });
  assert.deepEqual(snapBoundsToGuides(bounds, [{ id: "v", axis: "x", pos: 100 }], 4), { dx: 0, dy: 0 });
});

test("прилипание перетаскивания: Alt и Shift", () => {
  const page = node({
    id: "p",
    type: "page",
    guides: [{ id: "v", axis: "x", pos: 112 }, { id: "h", axis: "y", pos: 18 }],
  });
  const rect = node({ id: "a", type: "rect", parentId: "p", x: 10, y: 20, w: 100, h: 40 });
  const ix: NodeIndex = { byId: { p: page, a: rect }, children: { p: [rect] }, pages: [page] };
  const base = { movingIds: ["a"], pageId: "p", ix, scale: 1, alt: false, shift: false, dx: 0, dy: 0 };
  assert.deepEqual(adjustDragToGuides(base), { dx: 2, dy: -2 });
  assert.deepEqual(adjustDragToGuides({ ...base, alt: true }), { dx: 0, dy: 0 });
  assert.deepEqual(adjustDragToGuides({ ...base, shift: true, dx: 8, dy: 0 }), { dx: 2, dy: 0 });
  assert.deepEqual(adjustDragToGuides({ ...base, movingIds: [] }), { dx: 0, dy: 0 });
});

test("adjustDrag без регистрации и с Alt не меняет сдвиг", () => {
  registerDragAdjust(null);
  const input = {
    dx: 3,
    dy: 4,
    alt: false,
    shift: false,
    movingIds: [],
    pageId: "p",
    ix: { byId: {}, children: {}, pages: [] },
    scale: 1,
  };
  assert.deepEqual(adjustDrag(input), { dx: 3, dy: 4 });
  registerDragAdjust(() => {
    throw new Error("не должны звать при Alt");
  });
  assert.deepEqual(adjustDrag({ ...input, alt: true }), { dx: 3, dy: 4 });
  registerDragAdjust((i) => ({ dx: i.dx + 1, dy: i.dy }));
  assert.deepEqual(adjustDrag(input), { dx: 4, dy: 4 });
  registerDragAdjust(null);
});

test("поле guides на странице пишется через updateNodes и отменяется", () => {
  const doc = new Y.Doc();
  const page = defaultNode("page", { name: "Страница" });
  insertNodes(doc, [page], LOCAL_ORIGIN);
  const um = newUndoManager(doc);
  updateNodes(doc, { [page.id]: { guides: [{ id: "g1", axis: "y", pos: 80 }] } }, LOCAL_ORIGIN);
  um.stopCapturing();
  assert.deepEqual(readGuides(docToSnapshot(doc).nodes[page.id].guides), [{ id: "g1", axis: "y", pos: 80 }]);
  um.undo();
  assert.deepEqual(readGuides(docToSnapshot(doc).nodes[page.id]?.guides), []);
});
