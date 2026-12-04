import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultHeadSize,
  headGeom,
  headKindPatch,
  headSizePatch,
  headStroke,
  readHead,
  readHeads,
  readHeadSize,
} from "./arrow-heads";

const close = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("наконечник: у линии пусто, у стрелки конец, dot — это круг", () => {
  assert.deepEqual(readHeads({ type: "line" }), { start: "none", end: "none" });
  assert.deepEqual(readHeads({ type: "arrow" }), { start: "none", end: "arrow" });
  assert.equal(readHead("dot", "none"), "circle");
  assert.equal(readHead("diamond", "none"), "diamond");
  assert.equal(readHead("nope", "arrow"), "arrow");
  assert.deepEqual(readHeads({ type: "line", startHead: "triangle", endHead: "circle" }), { start: "triangle", end: "circle" });
  assert.deepEqual(headKindPatch("start", "diamond"), { startHead: "diamond" });
  assert.deepEqual(headKindPatch("end", "none"), { endHead: "none" });
});

test("размер: вендорный запасной и свой headSize", () => {
  assert.equal(defaultHeadSize(2), 6);
  assert.equal(defaultHeadSize(4), 12);
  assert.equal(readHeadSize({}, 4), 12);
  assert.equal(readHeadSize({ headSize: 0 }, 4), 12);
  assert.equal(readHeadSize({ headSize: 18 }, 4), 18);
  assert.equal(readHeadSize({ headSize: 900 }, 4), 200);
  assert.deepEqual(headSizePatch(10.126), { headSize: 10.13 });
  assert.deepEqual(headSizePatch(0), { headSize: 1 });
});

test("штрих: первый видимый, пустой список — запасной", () => {
  assert.deepEqual(headStroke(undefined), { color: "#111111", width: 1, opacity: 1 });
  assert.equal(headStroke([{ color: "#ff0000", width: 2, visible: false }]), null);
  assert.deepEqual(headStroke([{ width: 0, color: "#ff0000" }, { color: "#00ff00", width: 3, opacity: 0.5 }]), {
    color: "#00ff00",
    width: 3,
    opacity: 0.5,
  });
});

test("геометрия: открытая стрелка, круг и ромб на горизонтали", () => {
  const tip = { x: 100, y: 0 };
  const from = { x: 0, y: 0 };
  assert.equal(headGeom("none", tip, from, 12), null);
  assert.equal(headGeom("arrow", tip, tip, 12), null);
  const open = headGeom("arrow", tip, from, 12);
  const tri = headGeom("triangle", tip, from, 12);
  assert.ok(open && open.kind === "arrow");
  assert.ok(tri && tri.kind === "triangle");
  if (open && open.kind === "arrow" && tri && tri.kind === "triangle") {
    close(open.a.x, 100 - 12 * Math.cos(Math.PI / 6));
    close(open.a.y, -6);
    close(open.b.y, 6);
    close(open.b.x, open.a.x);
    assert.deepEqual(tri.a, open.a);
    assert.deepEqual(tri.tip, tip);
  }
  const circle = headGeom("circle", tip, from, 12);
  assert.ok(circle && circle.kind === "circle");
  if (circle && circle.kind === "circle") {
    close(circle.cx, 100);
    close(circle.r, 6);
  }
  const diamond = headGeom("diamond", tip, from, 12);
  assert.ok(diamond && diamond.kind === "diamond");
  if (diamond && diamond.kind === "diamond") {
    close(diamond.pts[0].x, 100);
    close(diamond.pts[1].x, 94);
    close(diamond.pts[1].y, 6);
    close(diamond.pts[2].x, 88);
    close(diamond.pts[2].y, 0);
    close(diamond.pts[3].y, -6);
  }
});
