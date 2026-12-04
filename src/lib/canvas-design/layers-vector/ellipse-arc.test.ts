import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode } from "@/lib/canvas-ydoc";
import { parsePath } from "./path";
import { ellipseCubicPath, nodeShapePath } from "./shapes";
import {
  arcAngleDeg,
  arcFromStartDrag,
  arcPoint,
  ellipseArcActive,
  ellipseArcPath,
  norm360,
  pickArcHandle,
  ratioAlongRay,
  readArc,
  sweepFromEnd,
} from "./ellipse-arc";

const close = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("дуга: по умолчанию целый эллипс, угол от верха по часовой", () => {
  assert.deepEqual(readArc({}), { start: 0, sweep: 360, ratio: 0 });
  assert.equal(ellipseArcActive({}), false);
  assert.equal(ellipseArcActive({ arcSweep: 180 }), true);
  assert.equal(ellipseArcActive({ arcRatio: 0.4 }), true);
  assert.equal(norm360(-90), 270);
  const top = arcPoint(100, 40, 0);
  const right = arcPoint(100, 40, 90);
  close(top.x, 50);
  close(top.y, 0);
  close(right.x, 100);
  close(right.y, 20);
  close(arcAngleDeg(top, 100, 40), 0);
  close(arcAngleDeg(right, 100, 40), 90);
});

test("ручка конца открывает щель у полного эллипса и не рвёт сектор", () => {
  close(sweepFromEnd(0, 10, 360), -350);
  close(sweepFromEnd(0, 0, 360), 360);
  close(sweepFromEnd(0, 100, 90), 100);
  close(sweepFromEnd(0, 20, -350), -340);
  const moved = arcFromStartDrag(0, 360, 10);
  close(moved.start, 10);
  close(moved.sweep, 350);
  const kept = arcFromStartDrag(0, 90, 350);
  close(kept.start, 350);
  close(kept.sweep, 100);
});

test("кольцо: доля луча и попадание в ближайшую ручку", () => {
  const center = { x: 50, y: 20 };
  const outer = arcPoint(100, 40, 0, 1);
  close(ratioAlongRay(center, center, outer), 0);
  close(ratioAlongRay(outer, center, outer), 1);
  const mid = { x: (center.x + outer.x) / 2, y: (center.y + outer.y) / 2 };
  close(ratioAlongRay(mid, center, outer), 0.5);
  const handles = [
    { kind: "start" as const, x: 0, y: 0 },
    { kind: "end" as const, x: 8, y: 0 },
    { kind: "ratio" as const, x: 0, y: 8 },
  ];
  assert.equal(pickArcHandle({ x: 1, y: 0 }, handles, 1), "start");
  assert.equal(pickArcHandle({ x: 7, y: 1 }, handles, 1), "end");
  assert.equal(pickArcHandle({ x: 40, y: 0 }, handles, 1), null);
});

test("контур: целый эллипс прежний, сектор и кольцо — кубики", () => {
  const plain = nodeShapePath(defaultNode("ellipse", { id: "e", w: 100, h: 100 }));
  assert.equal(plain, ellipseCubicPath(100, 100));
  assert.equal(ellipseArcPath(100, 100, 0, 360, 0), "");
  const sector = ellipseArcPath(100, 100, 0, 90, 0);
  assert.notEqual(sector, plain);
  const segs = parsePath(sector);
  assert.equal(segs[0].t, "M");
  assert.equal(segs[1].t, "L");
  assert.equal(segs.at(-1)?.t, "Z");
  assert.ok(segs.some((s) => s.t === "C"));
  if (segs[0].t === "M") {
    close(segs[0].x, 50);
    close(segs[0].y, 50);
  }
  const end = [...segs].reverse().find((s) => s.t === "C");
  assert.ok(end && end.t === "C");
  if (end && end.t === "C") {
    close(end.x, 100, 0.05);
    close(end.y, 50, 0.05);
  }
  const ring = ellipseArcPath(100, 100, 0, 360, 0.5);
  assert.equal(parsePath(ring).filter((s) => s.t === "M").length, 2);
  const drawn = nodeShapePath(defaultNode("ellipse", { id: "e2", w: 80, h: 40, arcSweep: 180 }));
  assert.notEqual(drawn, ellipseCubicPath(80, 40));
  assert.equal(drawn.includes("A"), false);
});
