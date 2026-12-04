import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  absMatrix,
  apply,
  buildIndex,
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  insertNodes,
  newUndoManager,
  type NodeData,
  type NodeIndex,
} from "./canvas-ydoc";
import {
  applyMoveAndReparent,
  dropParentAt,
  liftIdsFromDrags,
  planDragEnd,
  planDragMove,
  reparentExclude,
  shouldReparent,
} from "./canvas-design-reparent";

function scene(): { ix: NodeIndex; pageId: string; nodes: Record<string, NodeData> } {
  const page = defaultNode("page", { id: "page", index: "a0", w: 4000, h: 3000 });
  const a = defaultNode("frame", { id: "fa", parentId: "page", index: "a0", x: 0, y: 0, w: 400, h: 300, name: "A" });
  const inner = defaultNode("frame", { id: "fin", parentId: "fa", index: "a0", x: 20, y: 20, w: 160, h: 120, name: "Inner" });
  const b = defaultNode("frame", { id: "fb", parentId: "page", index: "a1", x: 500, y: 0, w: 300, h: 250, name: "B" });
  const hidden = defaultNode("frame", { id: "fh", parentId: "page", index: "a2", x: 900, y: 0, w: 200, h: 200, visible: false });
  const locked = defaultNode("frame", { id: "fl", parentId: "page", index: "a3", x: 1200, y: 0, w: 200, h: 200, locked: true });
  const img = defaultNode("image", { id: "img", parentId: "fa", index: "a1", x: 40, y: 40, w: 120, h: 80 });
  const img2 = defaultNode("image", { id: "img2", parentId: "fa", index: "a2", x: 200, y: 40, w: 80, h: 80 });
  const nodes = { page, fa: a, fin: inner, fb: b, fh: hidden, fl: locked, img, img2 };
  return { ix: buildIndex(nodes), pageId: "page", nodes };
}

test("shouldReparent: пробел отключает смену родителя", () => {
  assert.equal(shouldReparent(false), true);
  assert.equal(shouldReparent(true), false);
});

test("dropParentAt: курсор на полотне — страница; в фрейме — этот фрейм; во вложенном — внутренний", () => {
  const { ix, pageId } = scene();
  const empty = new Set<string>();
  assert.equal(dropParentAt(ix, pageId, { x: -50, y: 10 }, empty), "page");
  assert.equal(dropParentAt(ix, pageId, { x: 300, y: 200 }, empty), "fa");
  assert.equal(dropParentAt(ix, pageId, { x: 50, y: 50 }, empty), "fin");
  assert.equal(dropParentAt(ix, pageId, { x: 600, y: 80 }, empty), "fb");
});

test("dropParentAt: скрытый и залоченный фреймы не принимают объект; сверху по z побеждает", () => {
  const { ix, pageId } = scene();
  const empty = new Set<string>();
  assert.equal(dropParentAt(ix, pageId, { x: 950, y: 50 }, empty), "page");
  assert.equal(dropParentAt(ix, pageId, { x: 1250, y: 50 }, empty), "page");
});

test("dropParentAt: исключает себя и потомков (фрейм не кладётся сам в себя)", () => {
  const { ix, pageId } = scene();
  const ex = reparentExclude(ix, ["fa"]);
  assert.ok(ex.has("fa") && ex.has("fin") && ex.has("img") && ex.has("img2"));
  assert.equal(dropParentAt(ix, pageId, { x: 50, y: 50 }, ex), "page");
  assert.equal(dropParentAt(ix, pageId, { x: 600, y: 80 }, ex), "fb");
});

test("частичный выход: родителя определяет точка под курсором, а не центр объекта", () => {
  const { ix, pageId } = scene();
  // объект частично вышел влево, курсор ещё над fa (не над inner)
  assert.equal(dropParentAt(ix, pageId, { x: 250, y: 200 }, new Set(["img"])), "fa");
  // курсор уже на полотне
  assert.equal(dropParentAt(ix, pageId, { x: -10, y: 80 }, new Set(["img"])), "page");
  // курсор над другим фреймом
  assert.equal(dropParentAt(ix, pageId, { x: 550, y: 40 }, new Set(["img"])), "fb");
});

test("liftIdsFromDrags собирает id из своего и чужого жеста", () => {
  const s = liftIdsFromDrags([{ nodeIds: ["a", "b"] }, { nodeIds: ["c"] }]);
  assert.deepEqual([...s].sort(), ["a", "b", "c"]);
});

function absClose(a: number[], b: number[], eps = 1e-4) {
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(a[i] - b[i]) < eps, `m[${i}] ${a[i]} vs ${b[i]}`);
}

test("applyMoveAndReparent: после сдвига и смены родителя абсолютные координаты те же (вложенный поворот и масштаб рамки)", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const fa = defaultNode("frame", { id: "fa", parentId: pageId, index: "a0", x: 80, y: 40, w: 400, h: 300, rotation: 25 });
  const fb = defaultNode("frame", { id: "fb", parentId: pageId, index: "a1", x: 700, y: 200, w: 240, h: 200, rotation: -40 });
  const img = defaultNode("image", { id: "img", parentId: "fa", index: "a0", x: 30, y: 20, w: 100, h: 60, rotation: 15 });
  insertNodes(doc, [fa, fb, img]);
  const before = buildIndex(docToSnapshot(doc).nodes);
  const patch = { x: 30 - 80, y: 20 + 10 };
  const expectedIx = buildIndex({ ...before.byId, img: { ...before.byId.img, ...patch } });
  const absExpected = absMatrix(expectedIx, "img");
  // сдвиг в координатах родителя fa, затем перенос в fb — на экране остаётся позиция после сдвига
  applyMoveAndReparent(doc, { img: patch }, ["img"], "fb");
  const after = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(after.byId.img.parentId, "fb");
  assert.notEqual(after.byId.img.x, patch.x); // локальные координаты в fb другие
  absClose(absMatrix(after, "img") as unknown as number[], absExpected as unknown as number[]);
  const c0 = apply(absExpected, { x: 50, y: 30 });
  const c1 = apply(absMatrix(after, "img"), { x: 50, y: 30 });
  assert.ok(Math.hypot(c1.x - c0.x, c1.y - c0.y) < 1e-3);
});

test("applyMoveAndReparent: выход на полотно и мультивыделение целиком; пробел — родитель тот же", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const fa = defaultNode("frame", { id: "fa", parentId: pageId, index: "a0", x: 0, y: 0, w: 400, h: 300 });
  const fb = defaultNode("frame", { id: "fb", parentId: pageId, index: "a1", x: 500, y: 0, w: 300, h: 200 });
  const img = defaultNode("image", { id: "img", parentId: "fa", index: "a0", x: 10, y: 10, w: 80, h: 50 });
  const img2 = defaultNode("image", { id: "img2", parentId: "fa", index: "a1", x: 100, y: 10, w: 80, h: 50 });
  insertNodes(doc, [fa, fb, img, img2]);
  const before = buildIndex(docToSnapshot(doc).nodes);
  const patches = { img: { x: -90, y: 10 }, img2: { x: 0, y: 10 } };
  const expectedIx = buildIndex({
    ...before.byId,
    img: { ...before.byId.img, ...patches.img },
    img2: { ...before.byId.img2, ...patches.img2 },
  });
  applyMoveAndReparent(doc, patches, ["img", "img2"], pageId);
  const ix = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(ix.byId.img.parentId, pageId);
  assert.equal(ix.byId.img2.parentId, pageId);
  absClose(absMatrix(ix, "img") as unknown as number[], absMatrix(expectedIx, "img") as unknown as number[]);
  absClose(absMatrix(ix, "img2") as unknown as number[], absMatrix(expectedIx, "img2") as unknown as number[]);

  applyMoveAndReparent(doc, { img: { x: ix.byId.img.x + 5, y: ix.byId.img.y } }, ["img"], null);
  const ix2 = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(ix2.byId.img.parentId, pageId);
  assert.equal(ix2.byId.img.x, ix.byId.img.x + 5);
});

test("applyMoveAndReparent: один шаг undo откатывает и сдвиг, и смену родителя", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const fa = defaultNode("frame", { id: "fa", parentId: pageId, index: "a0", x: 0, y: 0, w: 400, h: 300 });
  const img = defaultNode("image", { id: "img", parentId: "fa", index: "a0", x: 20, y: 20, w: 80, h: 50 });
  insertNodes(doc, [fa, img]);
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyMoveAndReparent(doc, { img: { x: -40, y: 20 } }, ["img"], pageId, LOCAL_ORIGIN);
  um.stopCapturing();
  const mid = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(mid.byId.img.parentId, pageId);
  um.undo();
  const back = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(back.byId.img.parentId, "fa");
  assert.equal(back.byId.img.x, 20);
  assert.equal(back.byId.img.y, 20);
});

test("clipContent по умолчанию считается включённым (старые холсты не меняются)", () => {
  const f = defaultNode("frame", { id: "f", parentId: "page" });
  assert.equal(f.clipContent, undefined);
  assert.equal(f.clipContent !== false, true);
  f.clipContent = false;
  assert.equal(f.clipContent !== false, false);
});

test("planDragMove: до порога жест игнорируется; Shift фиксирует ось; Ctrl и Alt сдвиг не меняют", () => {
  const { ix, pageId } = scene();
  const start = { x: 80, y: 80 };
  const none = planDragMove({
    start, world: { x: 80.5, y: 80 }, scale: 1, alreadyMoved: false,
    shiftKey: false, altKey: false, ctrlKey: false, spaceHeld: false,
    ix, pageId, nodeIds: ["img"],
  });
  assert.equal(none.ignore, true);

  const axis = planDragMove({
    start, world: { x: 180, y: 100 }, scale: 1, alreadyMoved: false,
    shiftKey: true, altKey: false, ctrlKey: false, spaceHeld: false,
    ix, pageId, nodeIds: ["img"],
  });
  assert.equal(axis.ignore, false);
  if (!axis.ignore) {
    assert.equal(axis.dx, 100);
    assert.equal(axis.dy, 0);
  }

  const mods = planDragMove({
    start, world: { x: 300, y: 200 }, scale: 1, alreadyMoved: false,
    shiftKey: false, altKey: true, ctrlKey: true, spaceHeld: false,
    ix, pageId, nodeIds: ["img"],
  });
  assert.equal(mods.ignore, false);
  if (!mods.ignore) {
    assert.equal(mods.dx, 220);
    assert.equal(mods.dy, 120);
    assert.equal(mods.dropParentId, "fa");
  }
});

test("planDragMove: snap получает Ctrl/Alt и может поправить дельту; пробел не подсвечивает фрейм", () => {
  const { ix, pageId } = scene();
  const seen: { altKey?: boolean; ctrlKey?: boolean } = {};
  const moved = planDragMove({
    start: { x: 0, y: 0 }, world: { x: 40, y: 10 }, scale: 1, alreadyMoved: true,
    shiftKey: false, altKey: true, ctrlKey: true, spaceHeld: false,
    ix, pageId, nodeIds: ["img"],
    snap: (input) => {
      seen.altKey = input.altKey;
      seen.ctrlKey = input.ctrlKey;
      return { dx: input.dx + 5, dy: 0 };
    },
  });
  assert.equal(seen.altKey, true);
  assert.equal(seen.ctrlKey, true);
  assert.equal(moved.ignore, false);
  if (!moved.ignore) {
    assert.equal(moved.dx, 45);
    assert.equal(moved.dy, 0);
  }

  const space = planDragMove({
    start: { x: 0, y: 0 }, world: { x: 40, y: 10 }, scale: 1, alreadyMoved: true,
    shiftKey: false, altKey: false, ctrlKey: false, spaceHeld: true,
    ix, pageId, nodeIds: ["img"],
  });
  assert.equal(space.ignore, false);
  if (!space.ignore) assert.equal(space.dropParentId, null);
});

test("planDragEnd: курсор над другим фреймом — новый родитель; пробел — newParent null", () => {
  const { ix, pageId } = scene();
  const starts = { img: { x: 40, y: 40, parentId: "fa" as string | null } };
  const out = planDragEnd({
    starts, dx: 520, dy: 0, ix, pageId, cursor: { x: 600, y: 80 }, spaceHeld: false,
  });
  assert.equal(out.newParent, "fb");
  assert.deepEqual(out.roots, ["img"]);
  assert.ok(Math.abs((out.patches.img.x ?? 0) - (40 + 520)) < 0.2);

  const held = planDragEnd({
    starts, dx: 520, dy: 0, ix, pageId, cursor: { x: 600, y: 80 }, spaceHeld: true,
  });
  assert.equal(held.newParent, null);
});
