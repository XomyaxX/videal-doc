import { test } from "node:test";
import assert from "node:assert/strict";
import type { StrokePaint } from "@/lib/canvas-ydoc";
import { applyCap, applyDash, applyJoin, formatDash, parseDash, readCap, readJoin, strokeAt } from "./stroke-style";

const stroke: StrokePaint = { color: "#111111", width: 2, align: "center", dash: [4, 2], cap: "round", join: "bevel" };

test("штрих: разбор, потолок и пустая строка снимает dash", () => {
  assert.deepEqual(parseDash("4 2"), [4, 2]);
  assert.deepEqual(parseDash("4, 2; 1"), [4, 2, 1]);
  assert.deepEqual(parseDash(""), []);
  assert.deepEqual(parseDash("a 3"), [3]);
  assert.deepEqual(parseDash("-2 5.256"), [0, 5.26]);
  assert.deepEqual(parseDash("1 2 3 4 5 6 7 8 9"), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(formatDash([4, 2]), "4 2");
  assert.equal(formatDash(undefined), "");
  const cleared = applyDash(stroke, "");
  assert.equal("dash" in cleared, false);
  assert.equal(cleared.cap, "round");
  assert.deepEqual(applyDash(stroke, "8 4").dash, [8, 4]);
});

test("конец и стык: умолчания и правка одной обводки", () => {
  assert.equal(readCap(undefined), "butt");
  assert.equal(readCap("square"), "square");
  assert.equal(readCap("nope"), "butt");
  assert.equal(readJoin(undefined), "miter");
  assert.equal(readJoin("bevel"), "bevel");
  const other: StrokePaint = { color: "#ff0000", width: 1, align: "inside" };
  const patched = strokeAt([stroke, other], 1, applyJoin(applyCap(other, "round"), "round"));
  assert.equal(patched.strokes[0].cap, "round");
  assert.equal(patched.strokes[1].cap, "round");
  assert.equal(patched.strokes[1].join, "round");
  assert.deepEqual(patched.strokes[0].dash, [4, 2]);
});
