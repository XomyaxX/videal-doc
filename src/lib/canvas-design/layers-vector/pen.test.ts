import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POLYGON_SIDES,
  STAR_INNER,
  STAR_POINTS,
  addAnchor,
  closeDraft,
  draftToPath,
  emptyDraft,
  insertEdge,
  moveAnchor,
  moveHandle,
  nearFirst,
  pathToDraft,
  penBounds,
  pickPen,
  removeAnchor,
  scaleDraft,
  setLastOut,
  shapeBox,
  type PenDraft,
} from "./pen";

const close = (a: number, b: number, e = 0.02) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("перо: два клика — ломаная без замыкания", () => {
  let d = addAnchor(emptyDraft(), { x: 0, y: 0 });
  d = addAnchor(d, { x: 30, y: 10 });
  const path = draftToPath(d);
  assert.match(path, /^M0 0L30 10$/);
  assert.equal(path.includes("Z"), false);
  assert.equal(path.includes("C"), false);
  assert.equal(nearFirst(d, { x: 0, y: 0 }, 4), false);
});

test("перо: протягивание ставит симметричные ручки и кубик", () => {
  let d = addAnchor(emptyDraft(), { x: 0, y: 0 });
  d = addAnchor(d, { x: 30, y: 0 });
  d = setLastOut(d, { x: 40, y: 10 }, true);
  const last = d.anchors[1];
  assert.deepEqual(last.out, { x: 10, y: 10 });
  assert.deepEqual(last.in, { x: -10, y: -10 });
  assert.match(draftToPath(d), /C/);
  const broken = setLastOut(d, { x: 50, y: 0 }, false);
  assert.deepEqual(broken.anchors[1].out, { x: 20, y: 0 });
  assert.deepEqual(broken.anchors[1].in, { x: -10, y: -10 });
});

test("перо: замыкание с третьей точки и пустой путь из одной", () => {
  let d = addAnchor(emptyDraft(), { x: 0, y: 0 });
  d = addAnchor(d, { x: 10, y: 0 });
  d = addAnchor(d, { x: 10, y: 10 });
  assert.equal(nearFirst(d, { x: 1, y: 0 }, 2), true);
  assert.equal(nearFirst(d, { x: 9, y: 9 }, 2), false);
  assert.equal(draftToPath(addAnchor(emptyDraft(), { x: 1, y: 1 })), "");
  const closed = closeDraft(d);
  assert.equal(closed.closed, true);
  assert.match(draftToPath(closed), /Z$/);
  assert.equal(addAnchor(closed, { x: 0, y: 5 }), closed);
});

test("перо: путь туда и обратно", () => {
  const src: PenDraft = {
    closed: true,
    anchors: [
      { x: 0, y: 0, in: null, out: { x: 8, y: 0 } },
      { x: 20, y: 10, in: { x: -6, y: 4 }, out: null },
      { x: 0, y: 20, in: null, out: null },
    ],
  };
  const back = pathToDraft(draftToPath(src));
  assert.ok(back);
  assert.equal(back!.closed, true);
  assert.equal(back!.anchors.length, 3);
  for (let i = 0; i < 3; i++) {
    close(back!.anchors[i].x, src.anchors[i].x);
    close(back!.anchors[i].y, src.anchors[i].y);
    close(back!.anchors[i].in?.x ?? 0, src.anchors[i].in?.x ?? 0);
    close(back!.anchors[i].out?.x ?? 0, src.anchors[i].out?.x ?? 0);
  }
});

test("перо: квадратичная Q становится кубиком", () => {
  const back = pathToDraft("M0 0 Q30 30 60 0");
  assert.ok(back);
  assert.equal(back!.anchors.length, 2);
  close(back!.anchors[0].out?.x ?? 0, 20);
  close(back!.anchors[0].out?.y ?? 0, 20);
  close(back!.anchors[1].x, 60);
  close(back!.anchors[1].in?.y ?? 0, 20);
});

test("перо: сдвиг точки и ручки", () => {
  const d: PenDraft = {
    closed: false,
    anchors: [
      { x: 0, y: 0, in: null, out: { x: 4, y: 0 } },
      { x: 10, y: 0, in: { x: -4, y: 0 }, out: null },
    ],
  };
  const moved = moveAnchor(d, 0, { x: 2, y: 3 });
  assert.equal(moved.anchors[0].x, 2);
  assert.equal(moved.anchors[0].y, 3);
  assert.deepEqual(moved.anchors[0].out, { x: 4, y: 0 });
  const mirror = moveHandle(d, 0, "out", { x: 6, y: 2 }, true);
  assert.deepEqual(mirror.anchors[0].out, { x: 6, y: 2 });
  assert.deepEqual(mirror.anchors[0].in, { x: -6, y: -2 });
  const broken = moveHandle(mirror, 0, "out", { x: 9, y: 0 }, false);
  assert.deepEqual(broken.anchors[0].out, { x: 9, y: 0 });
  assert.deepEqual(broken.anchors[0].in, { x: -6, y: -2 });
});

test("перо: точка на середине отрезка и на кубике", () => {
  const line: PenDraft = {
    closed: false,
    anchors: [
      { x: 0, y: 0, in: null, out: null },
      { x: 10, y: 0, in: null, out: null },
    ],
  };
  const mid = insertEdge(line, 0, 0.5);
  assert.equal(mid.anchors.length, 3);
  close(mid.anchors[1].x, 5);
  close(mid.anchors[1].y, 0);
  const cubic: PenDraft = {
    closed: false,
    anchors: [
      { x: 0, y: 0, in: null, out: { x: 0, y: 10 } },
      { x: 10, y: 0, in: { x: 0, y: 10 }, out: null },
    ],
  };
  const split = insertEdge(cubic, 0, 0.5);
  assert.equal(split.anchors.length, 3);
  close(split.anchors[1].x, 5);
  close(split.anchors[1].y, 7.5);
});

test("перо: удаление точки размыкает, рамка включает ручки", () => {
  let d = closeDraft(
    addAnchor(addAnchor(addAnchor(emptyDraft(), { x: 0, y: 0 }), { x: 10, y: 0 }), { x: 10, y: 10 }),
  );
  d = removeAnchor(d, 2);
  assert.equal(d.closed, false);
  assert.equal(d.anchors.length, 2);
  const box = penBounds({
    closed: false,
    anchors: [{ x: 0, y: 0, in: null, out: { x: 12, y: -4 } }],
  });
  assert.ok(box);
  assert.equal(box!.w, 12);
  assert.equal(box!.h, 4);
  const picked = pickPen(d, { x: 5, y: 0.2 }, 1);
  assert.equal(picked?.kind, "edge");
});

test("перо: масштаб черновика и квадрат протягивания", () => {
  const d = scaleDraft(
    { closed: false, anchors: [{ x: 2, y: 4, in: { x: 1, y: 0 }, out: null }] },
    3,
    0.5,
  );
  assert.equal(d.anchors[0].x, 6);
  assert.equal(d.anchors[0].y, 2);
  assert.equal(d.anchors[0].in?.x, 3);
  const sq = shapeBox({ x: 10, y: 10 }, { x: 13, y: 20 }, true);
  assert.deepEqual(sq, { x: 10, y: 10, w: 10, h: 10 });
  const dot = shapeBox({ x: 1, y: 1 }, { x: 1, y: 1 }, false);
  assert.equal(dot.w, 1);
  assert.equal(dot.h, 1);
});

test("многоугольник и звезда: значения по умолчанию", () => {
  assert.equal(POLYGON_SIDES, 3);
  assert.equal(STAR_POINTS, 5);
  assert.equal(STAR_INNER, 0.382);
});
