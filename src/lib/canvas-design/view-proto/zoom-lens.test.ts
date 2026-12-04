import assert from "node:assert/strict";
import { test } from "node:test";
import { LENS_DRAG_PX, LENS_PAD, isLensKey, isTypingTarget, lensApply, lensClick, lensFitRect, lensGesture, lensZoomAt, rectFrom } from "./zoom-lens";

const V = { x: 100, y: 50, scale: 1 };
const SIZE = { w: 1000, h: 600 };
const world = (v: typeof V, p: { x: number; y: number }) => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });

test("клавиша: Z без Ctrl/Cmd/Shift (Alt можно), Ctrl+Z — это undo, не лупа", () => {
  const k = (code: string, o: Partial<KeyboardEvent> = {}) => isLensKey({ code, ctrlKey: false, metaKey: false, shiftKey: false, ...o });
  assert.equal(k("KeyZ"), true);
  assert.equal(k("KeyZ", { altKey: true } as never), true);
  assert.equal(k("KeyZ", { ctrlKey: true }), false);
  assert.equal(k("KeyZ", { metaKey: true }), false);
  assert.equal(k("KeyZ", { shiftKey: true }), false);
  assert.equal(k("KeyX"), false);
});

test("ввод текста: поля, textarea, contenteditable, select и role=textbox — лупа не включается", () => {
  assert.equal(isTypingTarget({ tagName: "INPUT" } as never), true);
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" } as never), true);
  assert.equal(isTypingTarget({ tagName: "SELECT" } as never), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true } as never), true);
  assert.equal(isTypingTarget({ tagName: "SPAN", closest: (s: string) => (s.includes("textbox") ? {} : null) } as never), true);
  assert.equal(isTypingTarget({ tagName: "DIV", closest: () => null } as never), false);
  assert.equal(isTypingTarget({ tagName: "BODY" } as never), false);
  assert.equal(isTypingTarget(null), false);
});

test("клик приближает ×2, Alt+клик отдаляет ×0,5; точка под курсором остаётся на месте", () => {
  const p = { x: 400, y: 300 };
  const w0 = world(V, p);
  const a = lensClick(V, p, false);
  assert.equal(a.scale, 2);
  assert.deepEqual(world(a, p), w0);
  const b = lensClick(V, p, true);
  assert.equal(b.scale, 0.5);
  assert.deepEqual(world(b, p), w0);
});

test("пределы масштаба 2%…25600% как у колеса", () => {
  assert.equal(lensZoomAt({ x: 0, y: 0, scale: 200 }, { x: 5, y: 5 }, 2).scale, 256);
  assert.equal(lensZoomAt({ x: 0, y: 0, scale: 0.03 }, { x: 5, y: 5 }, 0.5).scale, 0.02);
});

test("рамка: вписывается с полем, стоит по центру, центр рамки в мире — в центре окна", () => {
  const rect = { x: 300, y: 200, w: 200, h: 100 }; // экранные
  const v = lensFitRect(V, rect, SIZE);
  const expected = Math.min((SIZE.w - LENS_PAD * 2) / 200, (SIZE.h - LENS_PAD * 2) / 100);
  assert.ok(Math.abs(v.scale - expected) < 1e-9);
  const cw = world(V, { x: 400, y: 250 });
  const sc = { x: cw.x * v.scale + v.x, y: cw.y * v.scale + v.y };
  assert.ok(Math.abs(sc.x - SIZE.w / 2) < 1e-6 && Math.abs(sc.y - SIZE.h / 2) < 1e-6);
});

test("рамка учитывает текущий масштаб: тот же участок мира даёт тот же итоговый вид", () => {
  const v2 = { x: 0, y: 0, scale: 2 };
  const a = lensFitRect(V, { x: 300, y: 200, w: 200, h: 100 }, SIZE); // мир: (200,150) 200×100
  const b = lensFitRect(v2, { x: 400, y: 300, w: 400, h: 200 }, SIZE); // тот же мир при масштабе 2
  assert.ok(Math.abs(a.scale - b.scale) < 1e-9);
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6);
});

test("жест: короче порога — клик, дальше — рамка (в любую сторону); Alt с рамкой всё равно приближает", () => {
  assert.equal(lensGesture({ x: 10, y: 10 }, { x: 10 + LENS_DRAG_PX - 1, y: 10 }).kind, "click");
  const g = lensGesture({ x: 300, y: 300 }, { x: 100, y: 200 });
  assert.equal(g.kind, "rect");
  assert.deepEqual(g.rect, { x: 100, y: 200, w: 200, h: 100 });
  assert.deepEqual(rectFrom({ x: 5, y: 9 }, { x: 1, y: 3 }), { x: 1, y: 3, w: 4, h: 6 });
  const viaAlt = lensApply(V, g, { x: 300, y: 300 }, true, SIZE);
  assert.ok(viaAlt.scale > 1, "рамка с Alt не отдаляет");
  const click = lensApply(V, lensGesture({ x: 5, y: 5 }, { x: 5, y: 5 }), { x: 5, y: 5 }, true, SIZE);
  assert.equal(click.scale, 0.5);
});

test("вырожденная рамка без ширины не даёт NaN", () => {
  const v = lensFitRect(V, { x: 10, y: 10, w: 0, h: 0 }, SIZE);
  assert.ok(Number.isFinite(v.scale) && Number.isFinite(v.x) && Number.isFinite(v.y));
});
