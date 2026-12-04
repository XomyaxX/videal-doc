import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { docToSnapshot, initDesignDoc, newUndoManager } from "../../canvas-ydoc";
import { blobNode, blobPath, blobUnit, insertBlob, updateBlob } from "./blob";

function nums(d: string): number[] {
  return (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

test("зерно: тот же контур, другое зерно — другой, контраст 0 зерно не меняет", () => {
  const a = blobPath({ seed: 3, complexity: 7, contrast: 0.6, size: 200 });
  assert.equal(blobPath({ seed: 3, complexity: 7, contrast: 0.6, size: 200 }), a);
  assert.notEqual(blobPath({ seed: 4, complexity: 7, contrast: 0.6, size: 200 }), a);
  assert.notEqual(blobPath({ seed: 3, complexity: 8, contrast: 0.6, size: 200 }), a);
  assert.notEqual(blobPath({ seed: 3, complexity: 7, contrast: 0.2, size: 200 }), a);
  const calm = blobPath({ seed: 1, complexity: 5, contrast: 0, size: 120 });
  assert.equal(blobPath({ seed: 900, complexity: 5, contrast: 0, size: 120 }), calm);
  assert.equal(a.split("C").length - 1, 7);
  assert.ok(a.startsWith("M") && a.endsWith("Z"));
  for (const n of nums(a)) assert.ok(n >= 0 && n <= 200, String(n));
  for (const n of nums(calm)) assert.ok(n >= 0 && n <= 120);
  assert.notEqual(blobUnit(1, 0), blobUnit(2, 0));
  assert.equal(blobUnit(5, 3), blobUnit(5, 3));
});

test("узел vector с заливкой и полями зерна", () => {
  const node = blobNode(
    { seed: 8, complexity: 4, contrast: 0.3, size: 80, color: "#abc" },
    { id: "b", parentId: "page", index: "a0", origin: { x: 12, y: 18 } },
  );
  assert.equal(node.type, "vector");
  assert.equal(node.pluginKind, "blob");
  assert.equal(node.blobSeed, 8);
  assert.equal(node.w, 80);
  assert.equal(node.h, 80);
  assert.equal(node.path, blobPath({ seed: 8, complexity: 4, contrast: 0.3, size: 80, color: "#AABBCC" }));
  assert.deepEqual(node.fills, [{ type: "solid", color: "#AABBCC" }]);
  assert.equal(node.x, 12);
});

test("вставка и смена зерна — по одному шагу undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  um.stopCapturing();
  const before = um.undoStack.length;
  const id = insertBlob(doc, pageId, { x: 30, y: 40 }, { seed: 2, complexity: 5, contrast: 0.4, size: 100 }, () => um.stopCapturing());
  assert.equal(um.undoStack.length, before + 1);
  const snap = () => docToSnapshot(doc).nodes;
  const first = snap()[id].path;
  assert.equal(snap()[id].type, "vector");
  assert.equal(snap()[id].x, 30);
  assert.equal(first, blobPath({ seed: 2, complexity: 5, contrast: 0.4, size: 100 }));

  assert.equal(updateBlob(doc, id, { seed: 9, complexity: 5, contrast: 0.4, size: 100 }, () => um.stopCapturing()), true);
  assert.equal(um.undoStack.length, before + 2);
  assert.notEqual(snap()[id].path, first);
  assert.equal(snap()[id].blobSeed, 9);
  assert.equal(snap()[id].x, 30);

  um.undo();
  assert.equal(snap()[id].path, first);
  assert.equal(snap()[id].blobSeed, 2);
  um.undo();
  assert.equal(snap()[id], undefined);
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[id].blobSeed, 2);
});
