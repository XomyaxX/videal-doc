import assert from "node:assert/strict";
import { test } from "node:test";
import { historyCanRedo, historyCanUndo, historyFromOps, historyPush, historyRedo, historyStart, historyUndo } from "./history";
import type { ImageOp } from "./types";

const a: ImageOp = { kind: "flip", axis: "x" };
const b: ImageOp = { kind: "flip", axis: "y" };
const c: ImageOp = { kind: "rotate", degrees: 90 };

test("undo/redo внутри режима не зависит от снимка документа", () => {
  let h = historyStart<ImageOp[]>([]);
  h = historyPush(h, [a]);
  h = historyPush(h, [a, b]);
  assert.equal(historyCanUndo(h), true);
  assert.deepEqual(h.present, [a, b]);
  h = historyUndo(h);
  assert.deepEqual(h.present, [a]);
  h = historyUndo(h);
  assert.deepEqual(h.present, []);
  assert.equal(historyCanUndo(h), false);
  h = historyRedo(h);
  assert.deepEqual(h.present, [a]);
  h = historyPush(h, [c]);
  assert.equal(historyCanRedo(h), false);
  assert.deepEqual(h.present, [c]);
});

test("повторное открытие кладёт каждый шаг стека в историю", () => {
  const h = historyFromOps([a, b]);
  assert.deepEqual(h.present, [a, b]);
  assert.equal(h.past.length, 2);
  assert.deepEqual(historyUndo(h).present, [a]);
});
