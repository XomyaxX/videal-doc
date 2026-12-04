import { test } from "node:test";
import assert from "node:assert/strict";
import { clickSelectFallback, isPlainClick, isTransparentBg, pointInside, type ClickElement } from "./canvas-moodboard-click";

const el = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Partial<ClickElement> = {}): ClickElement => ({
  id, type, x, y, width: w, height: h, angle: 0, backgroundColor: "transparent", isDeleted: false, locked: false, groupIds: [], frameId: null, ...extra,
});
const sel = (r: ReturnType<typeof clickSelectFallback>) => (r ? Object.keys(r.selectedElementIds).sort() : null);

test("п.5: клик внутри прозрачного прямоугольника выделяет его", () => {
  assert.deepEqual(sel(clickSelectFallback([el("r", "rectangle", 0, 0, 100, 100)], { x: 50, y: 50 })), ["r"]);
  assert.equal(clickSelectFallback([el("r", "rectangle", 0, 0, 100, 100)], { x: 150, y: 50 }), null);
});

test("п.5: эллипс и ромб — по своей форме, а не по рамке", () => {
  assert.deepEqual(sel(clickSelectFallback([el("e", "ellipse", 0, 0, 100, 100)], { x: 50, y: 50 })), ["e"]);
  assert.equal(clickSelectFallback([el("e", "ellipse", 0, 0, 100, 100)], { x: 3, y: 3 }), null);
  assert.equal(clickSelectFallback([el("d", "diamond", 0, 0, 100, 100)], { x: 10, y: 10 }), null);
  assert.deepEqual(sel(clickSelectFallback([el("d", "diamond", 0, 0, 100, 100)], { x: 50, y: 40 })), ["d"]);
});

test("п.5: клик по пустому месту секции выделяет секцию", () => {
  const frame = el("f", "frame", 0, 0, 500, 400);
  const inside = el("s", "rectangle", 300, 300, 50, 50, { backgroundColor: "#ffd43b", frameId: "f" });
  assert.deepEqual(sel(clickSelectFallback([frame, inside], { x: 100, y: 100 })), ["f"]);
});

test("п.5: залитая фигура, фото или заблокированное сверху — не выбираем поверх Excalidraw", () => {
  const frame = el("f", "frame", 0, 0, 500, 400);
  assert.equal(clickSelectFallback([frame, el("img", "image", 50, 50, 100, 100)], { x: 60, y: 60 }), null);
  assert.equal(clickSelectFallback([el("t", "rectangle", 0, 0, 100, 100), el("solid", "rectangle", 20, 20, 50, 50, { backgroundColor: "#fff" })], { x: 30, y: 30 }), null);
  assert.equal(clickSelectFallback([el("r", "rectangle", 0, 0, 100, 100, { locked: true })], { x: 50, y: 50 }), null);
  // заливка полностью прозрачная (#rrggbb00) считается прозрачной
  assert.deepEqual(sel(clickSelectFallback([el("r", "rectangle", 0, 0, 100, 100, { backgroundColor: "#ff000000" })], { x: 50, y: 50 })), ["r"]);
});

test("п.5: верхняя прозрачная фигура важнее секции под ней; удалённые пропускаем", () => {
  const els = [el("f", "frame", 0, 0, 500, 400), el("r", "rectangle", 50, 50, 100, 100), el("del", "rectangle", 60, 60, 20, 20, { isDeleted: true })];
  assert.deepEqual(sel(clickSelectFallback(els, { x: 70, y: 70 })), ["r"]);
});

test("п.5: фигура в группе — выделяется вся группа (внешняя), внутри редактируемой группы — сама фигура", () => {
  const a = el("a", "rectangle", 0, 0, 100, 100, { groupIds: ["g1", "g2"] });
  const b = el("b", "rectangle", 200, 0, 10, 10, { groupIds: ["g2"], backgroundColor: "#000" });
  const r = clickSelectFallback([a, b], { x: 50, y: 50 });
  assert.deepEqual(sel(r), ["a", "b"]);
  assert.deepEqual(r?.selectedGroupIds, { g2: true });
  assert.deepEqual(sel(clickSelectFallback([a, b], { x: 50, y: 50 }, "g2")), ["a"]);
});

test("п.5: поворот учитывается; тонкие линии и текст не перекрывают", () => {
  const rot = el("r", "rectangle", 0, 0, 200, 20, { angle: Math.PI / 2 }); // стоит вертикально: x 90..110, y -90..110
  assert.ok(pointInside(rot, { x: 100, y: -80 }));
  assert.ok(!pointInside(rot, { x: 10, y: 10 }));
  assert.deepEqual(sel(clickSelectFallback([el("r", "rectangle", 0, 0, 100, 100), el("ln", "line", 0, 0, 100, 100)], { x: 50, y: 50 })), ["r"]);
});

test("короткий клик и прозрачность", () => {
  const d = { x: 0, y: 0, button: 0, shift: false, mod: false, alt: false };
  assert.ok(isPlainClick(d, { x: 2, y: 2 }));
  assert.ok(!isPlainClick(d, { x: 5, y: 0 }));
  assert.ok(!isPlainClick({ ...d, shift: true }, { x: 0, y: 0 }));
  assert.ok(!isPlainClick({ ...d, button: 2 }, { x: 0, y: 0 }));
  assert.ok(isTransparentBg("transparent") && isTransparentBg("") && !isTransparentBg("#ffffff"));
});

import { isShiftClick, shiftClickAdd } from "./canvas-moodboard-click";
test("волна 4: Shift+клик внутри прозрачной фигуры добавляет её к выделению", () => {
  const pick = clickSelectFallback([el("a", "rectangle", 0, 0, 100, 100), el("b", "rectangle", 300, 0, 100, 100)], { x: 350, y: 50 });
  const add = shiftClickAdd({ a: true }, { a: true }, pick)!;
  assert.deepEqual(Object.keys(add.selectedElementIds).sort(), ["a", "b"]);
  assert.equal(shiftClickAdd({ a: true }, { a: true, b: true }, pick), null, "Excalidraw уже изменил выделение");
  assert.equal(shiftClickAdd({ b: true }, { b: true }, pick), null, "уже выделен");
  assert.equal(shiftClickAdd({ a: true }, { a: true }, null), null);
});
test("волна 4: isShiftClick — только Shift, без сдвига", () => {
  const d = { x: 10, y: 10, button: 0, shift: true, mod: false, alt: false };
  assert.equal(isShiftClick(d, { x: 11, y: 10 }), true);
  assert.equal(isShiftClick({ ...d, shift: false }, { x: 10, y: 10 }), false);
  assert.equal(isShiftClick({ ...d, mod: true }, { x: 10, y: 10 }), false);
  assert.equal(isShiftClick(d, { x: 30, y: 10 }), false);
});
