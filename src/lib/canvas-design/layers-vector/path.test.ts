import { test } from "node:test";
import assert from "node:assert/strict";
import { flattenPath, parsePath, pathBounds, serializePath, transformPath } from "./path";

const close = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("parse/serialize: M L Z и повтор чисел", () => {
  const segs = parsePath("M0 0 L10 0 L10 10 Z");
  assert.equal(segs.length, 4);
  assert.equal(segs[0].t, "M");
  assert.equal(segs[3].t, "Z");
  const again = parsePath(serializePath(segs));
  assert.equal(serializePath(again), serializePath(segs));
  const rep = parsePath("M0,0 10,0 10,10Z");
  assert.equal(rep.filter((s) => s.t === "L").length, 2);
});

test("parse: относительные команды и H/V", () => {
  const segs = parsePath("m10 10 h10 v10 h-10 z");
  assert.deepEqual(
    segs.map((s) => (s.t === "Z" ? "Z" : `${s.t}${s.x},${s.y}`)),
    ["M10,10", "L20,10", "L20,20", "L10,20", "Z"],
  );
});

test("parse: кубическая C и гладкая S", () => {
  const segs = parsePath("M0 0 C10 0 10 10 0 10 S-10 20 0 20");
  assert.equal(segs[1].t, "C");
  const s = segs[2];
  assert.equal(s.t, "C");
  if (s.t === "C") {
    // отражение второй ручки (10,10) относительно текущей (0,10) → (-10,10)
    close(s.x1, -10);
    close(s.y1, 10);
    close(s.x, 0);
    close(s.y, 20);
  }
});

test("parse: квадратичная Q и относительная c", () => {
  const q = parsePath("M0 0 Q10 20 20 0");
  assert.equal(q[1].t, "Q");
  const c = parsePath("M0 0 c10 0 10 10 0 10");
  const s = c[1];
  assert.equal(s.t, "C");
  if (s.t === "C") {
    close(s.x1, 10);
    close(s.y2, 10);
    close(s.x, 0);
    close(s.y, 10);
  }
});

test("рамка кубической Безье лежит внутри оболочки и ловит экстремум", () => {
  // горб выше контрольных концов: M0 0 C0 10 10 10 10 0 — максимум y около 7.5
  const b = pathBounds(parsePath("M0 0 C0 10 10 10 10 0"));
  assert.ok(b);
  close(b.x, 0);
  close(b.w, 10);
  assert.ok(b.y >= -0.01 && b.y <= 0.01);
  assert.ok(b.h > 7 && b.h < 8, `h=${b.h}`);
});

test("transformPath: сдвиг и масштаб", () => {
  const d = transformPath("M0 0 L10 0 L10 10 Z", [2, 0, 0, 2, 5, 7]);
  const b = pathBounds(parsePath(d));
  assert.ok(b);
  close(b.x, 5);
  close(b.y, 7);
  close(b.w, 20);
  close(b.h, 20);
});

test("flatten: прямая почти не дробится, дуга Безье даёт несколько точек", () => {
  const line = flattenPath(parsePath("M0 0 L10 0 L10 10 Z"), 0.5);
  assert.equal(line.length, 1);
  assert.equal(line[0].closed, true);
  assert.equal(line[0].points.length, 4);
  const curve = flattenPath(parsePath("M0 0 C0 40 40 40 40 0"), 0.5);
  assert.ok(curve[0].points.length > 4);
});

test("битый хвост не бросает исключение", () => {
  assert.doesNotThrow(() => parsePath("M0 0 L10"));
  assert.equal(parsePath("").length, 0);
});
