import { test } from "node:test";
import assert from "node:assert/strict";
import { pencilToPath, simplifyPath } from "./simplify";

test("прямая из многих точек схлопывается в два конца", () => {
  const pts = Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 0.01 }));
  const s = simplifyPath(pts, 0.5);
  assert.equal(s.length, 2);
  assert.equal(s[0].x, 0);
  assert.equal(s[1].x, 19);
});

test("углы квадрата сохраняются", () => {
  const pts = [
    { x: 0, y: 0 }, { x: 5, y: 0.1 }, { x: 10, y: 0 },
    { x: 10, y: 5 }, { x: 10, y: 10 },
    { x: 5, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 },
  ];
  const s = simplifyPath(pts, 0.5, true);
  assert.ok(s.length >= 4 && s.length <= 6, `len=${s.length}`);
  assert.ok(s.some((p) => p.x === 10 && p.y === 0) || s.some((p) => Math.hypot(p.x - 10, p.y) < 0.2));
  assert.equal(s[0].x, s[s.length - 1].x);
  assert.equal(s[0].y, s[s.length - 1].y);
});

test("epsilon 0 не выкидывает точки", () => {
  const pts = [{ x: 0, y: 0 }, { x: 1, y: 0.2 }, { x: 2, y: 0 }];
  assert.equal(simplifyPath(pts, 0).length, 3);
});

test("карандаш: почти прямая даёт короткий path и рамку", () => {
  const raw = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i, y: 5 + (i % 3) * 0.05 }));
  const p = pencilToPath(raw, 0.4);
  assert.ok(p);
  assert.match(p.d, /^M0 /);
  assert.equal(p.x, 10);
  assert.ok(p.y >= 5 && p.y <= 5.1);
  assert.ok(p.w >= 29);
  assert.ok((p.d.match(/L/g) || []).length <= 4);
});
