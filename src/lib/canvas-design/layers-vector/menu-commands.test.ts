import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  buildIndex,
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  insertNodes,
  newUndoManager,
} from "@/lib/canvas-ydoc";
import { childOrder, frameSelection, runMenuCommand } from "./menu-commands";

function setup() {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const a = defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 0, y: 0, w: 20, h: 10, name: "A" });
  const b = defaultNode("rect", { id: "b", parentId: pageId, index: "a1", x: 30, y: 0, w: 20, h: 10, name: "B" });
  const c = defaultNode("rect", { id: "c", parentId: pageId, index: "a2", x: 0, y: 40, w: 10, h: 10, name: "C" });
  insertNodes(doc, [a, b, c]);
  um.stopCapturing();
  return { doc, pageId, um };
}

function node(doc: Y.Doc, id: string) {
  return buildIndex(docToSnapshot(doc).nodes).byId[id];
}

test("группа из двух соседей и один шаг отмены", () => {
  const { doc, pageId, um } = setup();
  const ids = runMenuCommand(doc, "group", ["a", "b"]);
  assert.ok(ids && ids.length === 1);
  const g = node(doc, ids![0]);
  assert.equal(g.type, "group");
  assert.equal(g.parentId, pageId);
  assert.equal(node(doc, "a").parentId, g.id);
  assert.equal(node(doc, "b").parentId, g.id);
  assert.equal(node(doc, "c").parentId, pageId);
  um.undo();
  assert.equal(node(doc, g.id), undefined);
  assert.equal(node(doc, "a").parentId, pageId);
  assert.equal(node(doc, "b").parentId, pageId);
});

test("разные родители и одиночный узел не группируются", () => {
  const { doc, pageId } = setup();
  const f = defaultNode("frame", { id: "f", parentId: pageId, index: "a3", x: 0, y: 80, w: 100, h: 80 });
  const d = defaultNode("rect", { id: "d", parentId: "f", index: "a0", x: 0, y: 0, w: 10, h: 10 });
  insertNodes(doc, [f, d]);
  assert.equal(runMenuCommand(doc, "group", ["a", "d"]), null);
  assert.equal(runMenuCommand(doc, "group", ["a"]), null);
  assert.equal(node(doc, "a").parentId, pageId);
  assert.equal(node(doc, "d").parentId, "f");
});

test("разгруппировка возвращает детей родителю", () => {
  const { doc, pageId } = setup();
  const ids = runMenuCommand(doc, "group", ["a", "c"]);
  const back = runMenuCommand(doc, "ungroup", ids!);
  assert.ok(back);
  assert.deepEqual([...back!].sort(), ["a", "c"]);
  assert.equal(node(doc, "a").parentId, pageId);
  assert.equal(node(doc, "c").parentId, pageId);
  assert.equal(node(doc, ids![0]), undefined);
});

test("передний и задний план меняют порядок детей", () => {
  const { doc, pageId } = setup();
  assert.deepEqual(childOrder(doc, pageId), ["a", "b", "c"]);
  runMenuCommand(doc, "front", ["a"]);
  assert.equal(childOrder(doc, pageId).at(-1), "a");
  runMenuCommand(doc, "back", ["a"]);
  assert.equal(childOrder(doc, pageId)[0], "a");
});

test("поток с родителем двигает только корень", () => {
  const { doc, pageId } = setup();
  const ids = runMenuCommand(doc, "group", ["a", "b"]);
  const g = ids![0];
  runMenuCommand(doc, "front", [g, "a"]);
  assert.equal(childOrder(doc, pageId).at(-1), g);
  assert.equal(node(doc, "a").parentId, g);
});

test("скрытие и показ, замок и снятие — с отменой скрытия", () => {
  const { doc, um } = setup();
  runMenuCommand(doc, "hide", ["a", "b"]);
  assert.equal(node(doc, "a").visible, false);
  assert.equal(node(doc, "b").visible, false);
  assert.equal(node(doc, "c").visible, true);
  um.undo();
  assert.equal(node(doc, "a").visible, true);
  runMenuCommand(doc, "hide", ["a"]);
  runMenuCommand(doc, "hide", ["a"]);
  assert.equal(node(doc, "a").visible, true);
  runMenuCommand(doc, "lock", ["c"]);
  assert.equal(node(doc, "c").locked, true);
  runMenuCommand(doc, "lock", ["c"]);
  assert.equal(node(doc, "c").locked, false);
});

test("страница не команда", () => {
  const { doc, pageId } = setup();
  assert.equal(runMenuCommand(doc, "hide", [pageId]), null);
  assert.equal(runMenuCommand(doc, "lock", []), null);
});

test("вперёд и назад двигают на один шаг", () => {
  const { doc, pageId } = setup();
  assert.deepEqual(childOrder(doc, pageId), ["a", "b", "c"]);
  runMenuCommand(doc, "forward", ["a"]);
  assert.deepEqual(childOrder(doc, pageId), ["b", "a", "c"]);
  runMenuCommand(doc, "backward", ["c"]);
  assert.deepEqual(childOrder(doc, pageId), ["b", "c", "a"]);
});

test("фрейм вокруг двух соседей — один шаг отмены", () => {
  const { doc, pageId, um } = setup();
  const id = frameSelection(doc, ["a", "b"]);
  assert.ok(id);
  const f = node(doc, id!);
  assert.equal(f.type, "frame");
  assert.equal(f.name, "Фрейм");
  assert.equal(f.parentId, pageId);
  assert.equal(f.clipContent, true);
  assert.equal(node(doc, "a").parentId, id);
  assert.equal(node(doc, "c").parentId, pageId);
  assert.equal(frameSelection(doc, ["a", "c"]), null);
  um.undo();
  assert.equal(node(doc, id!), undefined);
  assert.equal(node(doc, "a").parentId, pageId);
  assert.equal(node(doc, "b").parentId, pageId);
});
