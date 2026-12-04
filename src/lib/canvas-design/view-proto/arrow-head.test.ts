import assert from "node:assert/strict";
import { test } from "node:test";
import { arrowStroke, readHead } from "./arrow-head";

const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];

test("неизвестное значение наконечника — none", () => {
  assert.equal(readHead("triangle"), "triangle");
  assert.equal(readHead("arrow"), "arrow");
  assert.equal(readHead("dot"), "dot");
  assert.equal(readHead("none"), "none");
  assert.equal(readHead("blob"), "none");
  assert.equal(readHead(undefined), "none");
});

test("у стрелки без поля на конце треугольник, древко короче острия", () => {
  const drawn = arrowStroke(line, undefined, undefined, 2);
  assert.equal(drawn.heads.length, 1);
  assert.equal(drawn.heads[0].kind, "triangle");
  assert.ok(drawn.shaft[1].x < 100);
  assert.equal(drawn.shaft[0].x, 0);
  assert.equal(drawn.shaft[1].y, 0);
  if (drawn.heads[0].kind === "triangle") {
    assert.equal(drawn.heads[0].points[0], 100);
    assert.equal(drawn.heads[0].points[1], 0);
    assert.ok(Math.abs(drawn.heads[0].points[3]) > 0);
    assert.ok(Math.abs(drawn.heads[0].points[3] + drawn.heads[0].points[5]) < 1e-6);
  }
});

test("none не режет линию, открытый наконечник и точка считают свои формы", () => {
  const plain = arrowStroke(line, "none", "none", 2);
  assert.deepEqual(plain.shaft, line);
  assert.equal(plain.heads.length, 0);

  const open = arrowStroke(line, undefined, "arrow", 2);
  assert.equal(open.shaft[1].x, 100);
  assert.equal(open.heads[0].kind, "chevron");

  const both = arrowStroke(line, "dot", "triangle", 4);
  assert.equal(both.heads.length, 2);
  assert.equal(both.heads[0].kind, "dot");
  assert.equal(both.heads[1].kind, "triangle");
  assert.ok(both.shaft[0].x > 0);
  assert.ok(both.shaft[1].x < 100);
  if (both.heads[0].kind === "dot") assert.ok(both.heads[0].r >= 3);
});

test("нулевая длина и одна точка не падают", () => {
  const zero = arrowStroke([{ x: 5, y: 5 }, { x: 5, y: 5 }], "triangle", "triangle", 2);
  assert.equal(zero.heads.length, 0);
  const one = arrowStroke([{ x: 1, y: 2 }], undefined, undefined, 2);
  assert.equal(one.heads.length, 0);
  assert.equal(one.shaft.length, 1);
});
