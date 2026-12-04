import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultAutoLayout, layout, orderByPrimary, readLayout, type LayoutChild, type LayoutSpec } from "./layout";

function spec(partial: Partial<LayoutSpec> = {}): LayoutSpec {
  return {
    ...defaultAutoLayout(),
    padding: [0, 0, 0, 0],
    gap: 0,
    ...partial,
    align: { main: "start", cross: "start", ...(partial.align ?? {}) },
    sizing: partial.sizing ?? { h: "fixed", v: "fixed" },
  };
}

function child(id: string, w: number, h: number, extra: Partial<LayoutChild> = {}): LayoutChild {
  return { id, x: 0, y: 0, w, h, ...extra };
}

test("1. горизонталь, start, зазор: дети встают в ряд", () => {
  const r = layout({ w: 0, h: 0 }, spec({ gap: 10, sizing: { h: "hug", v: "hug" } }), [child("a", 10, 10), child("b", 20, 8)]);
  assert.equal(r.w, 40);
  assert.equal(r.h, 10);
  assert.deepEqual(r.children[0], { id: "a", x: 0, y: 0, w: 10, h: 10 });
  assert.deepEqual(r.children[1], { id: "b", x: 20, y: 0, w: 20, h: 8 });
});

test("2. вертикаль, главная ось по центру в фиксированной рамке", () => {
  const r = layout({ w: 100, h: 100 }, spec({ mode: "vertical", align: { main: "center", cross: "center" } }), [child("a", 20, 20), child("b", 10, 20)]);
  assert.equal(r.w, 100);
  assert.equal(r.h, 100);
  assert.equal(r.children[0].y, 30);
  assert.equal(r.children[1].y, 50);
  assert.equal(r.children[0].x, 40);
  assert.equal(r.children[1].x, 45);
});

test("3. padding четыре стороны сдвигает содержимое и hug-размер", () => {
  const r = layout({ w: 0, h: 0 }, spec({ padding: [10, 20, 30, 40], sizing: { h: "hug", v: "hug" } }), [child("a", 10, 10)]);
  assert.equal(r.w, 70);
  assert.equal(r.h, 50);
  assert.equal(r.children[0].x, 40);
  assert.equal(r.children[0].y, 10);
});

test("4. fill по главной оси забирает остаток", () => {
  const r = layout({ w: 100, h: 40 }, spec({}), [child("a", 30, 10), child("b", 10, 10, { sh: "fill" })]);
  assert.equal(r.children[0].w, 30);
  assert.equal(r.children[1].x, 30);
  assert.equal(r.children[1].w, 70);
  assert.equal(r.w, 100);
});

test("5. stretch по поперечной оси растягивает высоту до рамки", () => {
  const r = layout({ w: 80, h: 50 }, spec({ align: { main: "start", cross: "stretch" } }), [child("a", 20, 10)]);
  assert.equal(r.children[0].h, 50);
  assert.equal(r.children[0].y, 0);
  assert.equal(r.children[0].w, 20);
});

test("6. hug сжимает рамку до детей и padding", () => {
  const r = layout({ w: 500, h: 500 }, spec({ gap: 4, padding: [8, 8, 8, 8], sizing: { h: "hug", v: "hug" } }), [child("a", 20, 15), child("b", 10, 12)]);
  assert.equal(r.w, 8 + 20 + 4 + 10 + 8);
  assert.equal(r.h, 8 + 15 + 8);
  assert.equal(r.children[0].x, 8);
  assert.equal(r.children[1].x, 32);
});

test("7. space-between сохраняет края и игнорирует gap", () => {
  const r = layout({ w: 100, h: 10 }, spec({ gap: 99, align: { main: "space-between", cross: "start" } }), [child("a", 10, 10), child("b", 10, 10), child("c", 10, 10)]);
  assert.equal(r.children[0].x, 0);
  assert.equal(r.children[1].x, 45);
  assert.equal(r.children[2].x, 90);
});

test("8. wrap переносит на следующую строку", () => {
  const r = layout({ w: 100, h: 200 }, spec({ wrap: true, gap: 0, sizing: { h: "fixed", v: "hug" } }), [child("a", 60, 10), child("b", 60, 12), child("c", 60, 8)]);
  assert.equal(r.children[0].x, 0);
  assert.equal(r.children[0].y, 0);
  assert.equal(r.children[1].x, 0);
  assert.equal(r.children[1].y, 10);
  assert.equal(r.children[2].x, 0);
  assert.equal(r.children[2].y, 22);
  assert.equal(r.h, 30);
  assert.equal(r.w, 100);
});

test("9. absolute и скрытый не входят в поток", () => {
  const r = layout({ w: 100, h: 20 }, spec({ gap: 0, sizing: { h: "hug", v: "hug" } }), [
    child("a", 10, 10),
    child("abs", 5, 5, { x: 70, y: 3, absolute: true }),
    child("hid", 100, 100, { visible: false, x: 1, y: 2 }),
    child("b", 10, 10),
  ]);
  assert.equal(r.w, 20);
  assert.equal(r.h, 10);
  assert.equal(r.children[1].x, 70);
  assert.equal(r.children[1].y, 3);
  assert.equal(r.children[2].x, 1);
  assert.equal(r.children[2].w, 100);
  assert.equal(r.children[3].x, 10);
});

test("10. вертикаль, конец главной оси и padding сверху/слева", () => {
  const r = layout({ w: 50, h: 80 }, spec({ mode: "vertical", padding: [5, 0, 7, 4], align: { main: "end", cross: "start" } }), [child("a", 10, 20)]);
  assert.equal(r.children[0].y, 80 - 7 - 20);
  assert.equal(r.children[0].x, 4);
  assert.equal(r.h, 80);
});

test("11. fill внутри hug не раздувает рамку и берёт свой размер", () => {
  const r = layout({ w: 0, h: 0 }, spec({ sizing: { h: "hug", v: "hug" }, gap: 0 }), [child("a", 25, 14, { sh: "fill", sv: "fill" })]);
  assert.equal(r.w, 25);
  assert.equal(r.h, 14);
  assert.equal(r.children[0].w, 25);
  assert.equal(r.children[0].h, 14);
});

test("12. чтение layout: null и строка-алиас align, перестановка по центру оси", () => {
  assert.equal(readLayout(null), null);
  assert.equal(readLayout({ mode: "none" }), null);
  const parsed = readLayout({ mode: "horizontal", align: "center", gap: 4, padding: [1, 2, 3, 4], wrap: true, sizing: { h: "hug", v: "fill" } });
  assert.ok(parsed);
  assert.equal(parsed!.align.main, "center");
  assert.equal(parsed!.align.cross, "start");
  assert.equal(parsed!.padding[3], 4);
  assert.equal(parsed!.sizing.h, "hug");
  const order = orderByPrimary(
    [
      child("a", 10, 10, { x: 40, index: "a1" }),
      child("b", 10, 10, { x: 0, index: "a0" }),
      child("c", 10, 10, { x: 5, absolute: true, index: "a2" }),
    ],
    "horizontal",
  );
  assert.deepEqual(order, ["b", "a"]);
});

test("13. поперечное выравнивание по центру не меняет ширину", () => {
  const r = layout({ w: 40, h: 30 }, spec({ align: { main: "start", cross: "center" } }), [child("a", 10, 10)]);
  assert.equal(r.children[0].y, 10);
  assert.equal(r.children[0].h, 10);
  assert.equal(r.children[0].x, 0);
});
