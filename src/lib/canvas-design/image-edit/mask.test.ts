import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps, replay } from "./apply";
import { bufferFromPixels } from "./buffer";
import { decodeMaskRle, encodeMaskRle } from "./mask";
import type { BrushOp } from "./types";

const dot = (mode: BrushOp["mode"], color?: BrushOp["color"]): BrushOp => ({
  kind: "brush",
  mode,
  size: 1,
  hardness: 1,
  opacity: 1,
  points: [{ x: 0.5, y: 0.5 }],
  color,
});

test("ластик уводит в прозрачность, восстановление возвращает исходник", () => {
  const src = bufferFromPixels(1, 1, [10, 20, 30, 255]);
  const snap = [...src.data];
  const erased = replay(src, [dot("erase")]);
  assert.deepEqual([...erased.image.data], [10, 20, 30, 255]);
  assert.ok(erased.mask[0] > 0.99);
  const flat = applyOps(src, [dot("erase")]);
  assert.equal(flat.data[0], 10);
  assert.equal(flat.data[3], 0);
  const back = applyOps(src, [dot("erase"), dot("restore")]);
  assert.deepEqual([...back.data], [10, 20, 30, 255]);
  const painted = applyOps(src, [dot("paint", { r: 255, g: 0, b: 0, a: 1 }), dot("restore")]);
  assert.deepEqual([...painted.data], [10, 20, 30, 255]);
  assert.deepEqual([...src.data], snap);
});

test("RLE маски читается обратно", () => {
  const mask = new Float32Array([0, 1, 1, 0.5]);
  const runs = encodeMaskRle(mask);
  const back = decodeMaskRle(runs, mask.length);
  assert.deepEqual([...back], [0, 255, 255, 128]);
});
