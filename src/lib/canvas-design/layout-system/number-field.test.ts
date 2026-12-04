import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager, updateNodes } from "../../canvas-ydoc";
import { arrowStep, clampNum, evalExpr, openScrub, scrubDelta, scrubValues } from "./number-field";

test("шаг scrub: 1 за пиксель, Shift 10, Alt 0,1", () => {
  assert.equal(scrubDelta(4, false, false), 4);
  assert.equal(scrubDelta(-2, false, false), -2);
  assert.equal(scrubDelta(3, true, false), 30);
  assert.equal(scrubDelta(4, false, true), 0.4);
  assert.equal(scrubDelta(2, true, true), 20);
  assert.equal(arrowStep(false, false), 1);
  assert.equal(arrowStep(true, false), -1);
  assert.equal(arrowStep(false, true), 10);
  assert.equal(arrowStep(true, true), -10);
});

test("выражения: сумма, умножение, процент от текущего, запятая", () => {
  assert.equal(evalExpr("100+20", 0), 120);
  assert.equal(evalExpr("50*2", 0), 100);
  assert.equal(evalExpr("10%", 80), 8);
  assert.equal(evalExpr("8/2", 0), 4);
  assert.equal(evalExpr("5-1", 0), 4);
  assert.equal(evalExpr("1,5+1", 0), 2.5);
  assert.equal(evalExpr(" 100 + 20 ", 0), 120);
  assert.equal(evalExpr("-4", 10), -4);
  assert.equal(evalExpr("", 3), null);
  assert.equal(evalExpr("abc", 3), null);
  assert.equal(evalExpr("10/0", 3), null);
});

test("min и max: ширина не ниже 1, прозрачность 0–100, смешанные базы едут относительно", () => {
  assert.equal(clampNum(0, 1, undefined), 1);
  assert.equal(clampNum(150, 0, 100), 100);
  assert.equal(clampNum(-5, 0, 100), 0);
  assert.deepEqual(scrubValues([10, 30], 5, false, false), [15, 35]);
  assert.deepEqual(scrubValues([10, 4], -20, false, false, 1), [1, 1]);
  assert.deepEqual(scrubValues([40, 80], 1, true, false, 0, 100), [50, 90]);
});

function docWithX(x: number) {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("rect", { id: "a", parentId: pageId, x, y: 0, w: 20, h: 10 })]);
  const um = newUndoManager(doc);
  um.stopCapturing();
  return { doc, um };
}

test("без жеста большой разрыв времени даёт две записи", () => {
  const { doc, um } = docWithX(0);
  updateNodes(doc, { a: { x: 10 } });
  um.lastChange = 1;
  updateNodes(doc, { a: { x: 20 } });
  assert.equal(um.undoStack.length, 2);
});

test("жест scrub — одна запись undo на все шаги, следующий жест отдельно", () => {
  const { doc, um } = docWithX(0);
  const end = openScrub(um);
  updateNodes(doc, { a: { x: 10 } });
  um.lastChange = 1;
  updateNodes(doc, { a: { x: 25 } });
  end();
  assert.equal(um.captureTimeout, 400);
  assert.equal(um.undoStack.length, 1);
  assert.equal(docToSnapshot(doc).nodes.a.x, 25);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.a.x, 0);
  updateNodes(doc, { a: { x: 4 } });
  assert.equal(um.undoStack.length, 1);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.a.x, 0);
  assert.equal(typeof openScrub(null), "function");
});
