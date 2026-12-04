import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  defaultNode,
  docToSnapshot,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  lastChildIndex,
  newUndoManager,
  updateNodes,
} from "../../canvas-ydoc";
import { commitLocal, freshIndex, insertAnchor } from "./api";

test("commitLocal: вставка и правка имени — один шаг undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const n = defaultNode("rect", { parentId: pageId, name: "Было" });
  commitLocal(doc, () => {
    n.index = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 1)[0];
    insertNodes(doc, [n], LOCAL_ORIGIN);
    updateNodes(doc, { [n.id]: { name: "Стало" } }, LOCAL_ORIGIN);
  });
  assert.equal(um.undoStack.length, 1);
  assert.equal(docToSnapshot(doc).nodes[n.id].name, "Стало");
  um.undo();
  assert.equal(docToSnapshot(doc).nodes[n.id], undefined);
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[n.id].name, "Стало");
});

test("insertAnchor: без выделения — 120,120; с фигурой — справа от неё", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const ix0 = freshIndex(doc);
  assert.deepEqual(insertAnchor(ix0, [], pageId), { x: 120, y: 120 });
  const rect = defaultNode("rect", { id: "r", parentId: pageId, index: "a0", x: 10, y: 30, w: 40, h: 20 });
  const ix = buildIndex({ ...ix0.byId, r: rect });
  assert.deepEqual(insertAnchor(ix, ["r"], pageId), { x: 74, y: 30 });
  assert.deepEqual(insertAnchor(ix, ["нет"], pageId), { x: 120, y: 120 });
});
