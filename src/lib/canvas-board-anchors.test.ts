import assert from "node:assert/strict";
import { test } from "node:test";
import { boardDescribe, boardHit, boardOffset, boardPinPoint, boardScrollFor, boardView, boardViewportCenter, type BoardEl } from "./canvas-board-anchors";

const els: BoardEl[] = [
  { id: "r1", type: "rectangle", x: 100, y: 100, width: 200, height: 100, boundElements: [{ id: "t1", type: "text" }] },
  { id: "t1", type: "text", x: 120, y: 130, width: 100, height: 20, containerId: "r1", text: "Идея  для\nсцены" },
  { id: "img", type: "image", x: 500, y: 0, width: 50, height: 50 },
  { id: "gone", type: "ellipse", x: 0, y: 0, width: 10, height: 10, isDeleted: true },
];

test("пин к объекту едет вместе с ним (anchor=node, dx/dy от угла)", () => {
  const c = { anchor: "node", nodeId: "r1", dx: 20, dy: 10, x: 120, y: 110 };
  assert.deepEqual(boardPinPoint(els, c), { x: 120, y: 110 });
  const moved = els.map((e) => (e.id === "r1" ? { ...e, x: 400, y: 300 } : e));
  assert.deepEqual(boardPinPoint(moved, c), { x: 420, y: 310 });
});

test("объект удалён → пин в последней абсолютной точке, подпись «объект удалён»", () => {
  const c = { anchor: "node", nodeId: "gone", dx: 1, dy: 1, x: 7, y: 8 };
  assert.deepEqual(boardPinPoint(els, c), { x: 7, y: 8 });
  assert.equal(boardDescribe(els, "gone"), "объект удалён");
});

test("комментарий фазы 1 (nodeId без anchor=node) — правый верхний угол объекта", () => {
  assert.deepEqual(boardPinPoint(els, { anchor: "point", nodeId: "img", dx: null, dy: null, x: 0, y: 0 }), { x: 550, y: 0 });
});

test("точка без объекта — как есть", () => {
  assert.deepEqual(boardPinPoint(els, { anchor: "point", nodeId: null, dx: null, dy: null, x: -5, y: 9 }), { x: -5, y: 9 });
});

test("hit: текст стикера → стикер; удалённые не ловятся; пусто → null", () => {
  assert.equal(boardHit(els, { x: 130, y: 135 }), "r1");
  assert.equal(boardHit(els, { x: 510, y: 10 }), "img");
  assert.equal(boardHit(els, { x: 5, y: 5 }), null);
  assert.deepEqual(boardOffset(els, "r1", { x: 150, y: 120 }), { dx: 50, dy: 20 });
});

test("подписи объектов", () => {
  assert.equal(boardDescribe(els, "r1"), "Стикер «Идея для сцены»");
  assert.equal(boardDescribe(els, "img"), "Фото");
  assert.equal(boardDescribe(els, null), "");
});

test("«следовать»: центр вьюпорта ↔ scroll с тем же зумом (туда и обратно)", () => {
  const app = { scrollX: -300, scrollY: 50, zoom: { value: 2 }, width: 1000, height: 600 };
  const vp = boardViewportCenter(app);
  assert.deepEqual(vp, { cx: 550, cy: 100, zoom: 2 });
  const back = boardScrollFor(vp, { width: 1000, height: 600 });
  assert.deepEqual(back, { scrollX: -300, scrollY: 50, zoom: 2 });
  // другое окно: центр тот же
  const other = boardScrollFor(vp, { width: 1400, height: 900 });
  assert.equal(1400 / 2 / 2 - other.scrollX, 550);
  assert.equal(boardScrollFor({ cx: 0, cy: 0, zoom: 99 }, { width: 10, height: 10 }).zoom, 30);
  assert.deepEqual(boardView(app), { x: -600, y: 100, scale: 2 });
});
