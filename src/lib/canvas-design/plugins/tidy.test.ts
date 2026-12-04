import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { LOCAL_ORIGIN, buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager } from "../../canvas-ydoc";
import { commitLocal } from "./api";
import { applyTidy, planTidy, tidyBoxes, tidyColumns, type TidyBox } from "./tidy";

function box(id: string, x: number, y: number, w = 10, h = 10): TidyBox {
  return { id, x, y, w, h };
}

function at(places: { id: string; x: number; y: number }[], id: string) {
  const p = places.find((i) => i.id === id);
  assert.ok(p);
  return p;
}

test("мало объектов: ряд, если шире, колонка, если выше", () => {
  const row = tidyBoxes([box("a", 0, 4), box("b", 40, 0), box("c", 70, 2)], { gap: 8 });
  assert.equal(tidyColumns([box("a", 0, 4), box("b", 40, 0), box("c", 70, 2)]), 3);
  assert.deepEqual(at(row, "a"), { id: "a", x: 0, y: 0 });
  assert.deepEqual(at(row, "b"), { id: "b", x: 18, y: 0 });
  assert.deepEqual(at(row, "c"), { id: "c", x: 36, y: 0 });

  const colItems = [box("a", 0, 0), box("b", 2, 40), box("c", 1, 80)];
  assert.equal(tidyColumns(colItems), 1);
  const col = tidyBoxes(colItems, { gap: 10 });
  assert.deepEqual(at(col, "a"), { id: "a", x: 0, y: 0 });
  assert.deepEqual(at(col, "b"), { id: "b", x: 0, y: 20 });
  assert.deepEqual(at(col, "c"), { id: "c", x: 0, y: 40 });
});

test("четыре и больше: сетка, готовый ряд не ломается, куча становится квадратом", () => {
  const grid = tidyBoxes(
    [box("d", 50, 28), box("a", 0, 0), box("c", 5, 30), box("b", 40, 2)],
    { gap: 8 },
  );
  assert.equal(tidyColumns([box("d", 50, 28), box("a", 0, 0), box("c", 5, 30), box("b", 40, 2)]), 2);
  assert.deepEqual(at(grid, "a"), { id: "a", x: 0, y: 0 });
  assert.deepEqual(at(grid, "b"), { id: "b", x: 18, y: 0 });
  assert.deepEqual(at(grid, "c"), { id: "c", x: 0, y: 18 });
  assert.deepEqual(at(grid, "d"), { id: "d", x: 18, y: 18 });

  const line = [box("a", 0, 0, 10, 10), box("b", 30, 1, 10, 10), box("c", 80, 0, 10, 10), box("d", 100, 2, 10, 10)];
  assert.equal(tidyColumns(line), 4);
  const kept = tidyBoxes(line, { gap: 10 });
  assert.equal(at(kept, "d").y, 0);
  assert.equal(at(kept, "b").x, 20);

  const pile = [box("a", 0, 0), box("b", 1, 1), box("c", 2, 0), box("d", 0, 2)];
  assert.equal(tidyColumns(pile), 2);
  const squared = tidyBoxes(pile, { gap: 4 });
  assert.equal(at(squared, "a").x, 0);
  assert.equal(at(squared, "c").y, 14);

  const forced = tidyBoxes([box("a", 0, 0), box("b", 0, 30), box("c", 0, 60), box("d", 0, 90), box("e", 0, 120)], { columns: 2, gap: 0 });
  assert.equal(tidyColumns([box("a", 0, 0), box("b", 0, 30), box("c", 0, 60), box("d", 0, 90), box("e", 0, 120)], 2), 2);
  assert.deepEqual(at(forced, "e"), { id: "e", x: 0, y: 20 });
});

test("применение одним undo: ребёнок группы, замок и выделение", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const group = defaultNode("group", { id: "g", parentId: pageId, index: "a0", x: 10, y: 20, w: 80, h: 40 });
  const left = defaultNode("rect", { id: "left", parentId: "g", index: "a0", x: 0, y: 0, w: 10, h: 10, name: "Левый" });
  const right = defaultNode("rect", { id: "right", parentId: "g", index: "a1", x: 30, y: 4, w: 10, h: 10, name: "Правый" });
  const locked = defaultNode("rect", { id: "lock", parentId: pageId, index: "a1", x: 0, y: 0, w: 10, h: 10, locked: true });
  const turned = defaultNode("rect", { id: "turn", parentId: pageId, index: "a2", x: 0, y: 80, w: 10, h: 20, rotation: 15 });
  const mate = defaultNode("rect", { id: "mate", parentId: pageId, index: "a3", x: 40, y: 80, w: 10, h: 20, rotation: 15 });
  commitLocal(doc, () => insertNodes(doc, [group, left, right, locked, turned, mate], LOCAL_ORIGIN));
  um.stopCapturing();
  const before = um.undoStack.length;
  const selected = ["left", "right", "lock"];
  assert.equal(applyTidy(doc, ["left"], { gap: 8 }, () => um.stopCapturing()), false);
  assert.equal(applyTidy(doc, ["g", "left", "right"], { gap: 8 }, () => um.stopCapturing()), false);
  assert.equal(um.undoStack.length, before);

  assert.equal(applyTidy(doc, selected, { gap: 8 }, () => um.stopCapturing()), true);
  assert.equal(um.undoStack.length, before + 1);
  assert.deepEqual(selected, ["left", "right", "lock"]);
  const snap = () => docToSnapshot(doc).nodes;
  assert.equal(snap().g.x, 10);
  assert.equal(snap().left.x, 0);
  assert.equal(snap().left.y, 0);
  assert.equal(snap().right.x, 18);
  assert.equal(snap().right.y, 0);
  assert.equal(snap().lock.x, 0);

  assert.equal(applyTidy(doc, ["turn", "mate"], { gap: 8 }, () => um.stopCapturing()), true);
  assert.equal(snap().turn.rotation, 15);
  assert.equal(snap().turn.w, 10);
  assert.equal(snap().turn.h, 20);
  assert.equal(snap().mate.rotation, 15);
  um.undo();

  const again = planTidy(buildIndex(snap()), ["left", "right"], { gap: 8 });
  assert.deepEqual(again, {});
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.right.x, 30);
  assert.equal(docToSnapshot(doc).nodes.right.y, 4);
});
