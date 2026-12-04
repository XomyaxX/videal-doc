import assert from "node:assert/strict";
import { test } from "node:test";
import { canOpenImageEdit, commitEdit, displayAssetId, editSourceStoredId, frameAfterEdit, parseEdit, replaceKeepingFrame, resetPatch } from "./edit-doc";
import type { ImageOp } from "./types";

const crop: ImageOp = { kind: "crop", x: 0, y: 0, w: 0.5, h: 1, rotation: 0, aspect: "free" };

test("показ результата, сброс и кто может открыть редактор", () => {
  assert.equal(displayAssetId({ assetId: "a", edit: { baseAssetId: "a", ops: [], resultAssetId: "b" } }), "b");
  assert.equal(displayAssetId({ assetId: "a" }), "a");
  assert.equal(displayAssetId({ assetId: "a", edit: { nope: true } }), "a");
  const reset = resetPatch({ assetId: "b", edit: { baseAssetId: "a", ops: [crop], resultAssetId: "b" } });
  assert.equal(reset.assetId, "a");
  assert.equal(reset.edit, undefined);
  assert.equal(canOpenImageEdit({ type: "image", assetId: "a" }, true), true);
  assert.equal(canOpenImageEdit({ type: "image", assetId: "a" }, false), false);
  assert.equal(canOpenImageEdit({ type: "image", assetId: "a", locked: true }, true), false);
  assert.equal(canOpenImageEdit({ type: "text", assetId: "a" }, true), false);
  assert.equal(editSourceStoredId({ storedFileId: "full", previewStoredFileId: "prev", originalFileId: "heic" }), "full");
});

test("исходный ассет не меняется ни при сохранении, ни при замене файла", () => {
  const base = new Uint8Array([1, 2, 3, 4]);
  const assets = { a: base };
  const result = new Uint8Array([9, 9, 9]);
  const saved = commitEdit({ assets, baseAssetId: "a", resultAssetId: "b", resultBytes: result, ops: [crop] });
  assert.equal(saved.assets.a, base);
  assert.deepEqual([...saved.assets.a], [1, 2, 3, 4]);
  result[0] = 0;
  assert.equal(saved.assets.b[0], 9);
  assert.equal(saved.edit.baseAssetId, "a");
  assert.equal(saved.edit.resultAssetId, "b");
  assert.equal(saved.edit.ops.length, 1);
  assert.throws(() => commitEdit({ assets, baseAssetId: "a", resultAssetId: "a", resultBytes: result, ops: [] }));
  const node = { x: 10, y: 20, w: 300, h: 150, edit: { baseAssetId: "a", ops: [crop], resultAssetId: "old" } };
  const replaced = replaceKeepingFrame(node, "new");
  assert.equal(replaced.assetId, "new");
  assert.equal(replaced.x, 10);
  assert.equal(replaced.y, 20);
  assert.equal(replaced.w, 300);
  assert.equal(replaced.h, 150);
  assert.equal(replaced.edit?.baseAssetId, "new");
  assert.equal(replaced.edit?.ops[0].kind, "crop");
  assert.equal(replaced.edit?.resultAssetId, undefined);
  assert.deepEqual([...base], [1, 2, 3, 4]);
  assert.equal(parseEdit(saved.edit)?.baseAssetId, "a");
});

test("рамка узла подгоняется только когда пропорции результата другие", () => {
  const node = { x: 5, y: 6, w: 200, h: 100 };
  assert.deepEqual(frameAfterEdit(node, 400, 200, 400, 200), node);
  assert.deepEqual(frameAfterEdit(node, 200, 200, 400, 200), { x: 5, y: 6, w: 200, h: 200 });
});

test("QA P2-17: «Сбросить правки» возвращает пропорции исходника (600×400, а не 600×600)", () => {
  const node = { assetId: "b", x: 10, y: 20, w: 600, h: 600, edit: { baseAssetId: "a", ops: [crop], resultAssetId: "b" } };
  const p = resetPatch(node, { width: 1200, height: 800 });
  assert.equal(p.assetId, "a");
  assert.equal(p.h, 400);
  assert.equal(resetPatch(node).h, undefined);
  assert.equal(resetPatch({ ...node, h: 400 }, { width: 600, height: 400 }).h, undefined);
});
