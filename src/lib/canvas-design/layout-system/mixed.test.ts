import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode, type NodeData } from "../../canvas-ydoc";
import { multiView, patchesForCommon, primaryFill, round2 } from "./mixed";

function rect(id: string, partial: Partial<NodeData> = {}) {
  return defaultNode("rect", { id, parentId: "page", index: id, name: id, ...partial });
}

test("одинаковые поля не смешанные, разные — «смешанно» по числам", () => {
  const a = rect("a", { x: 10, y: 20, w: 40, h: 50, rotation: 15, opacity: 0.5, fills: [{ type: "solid", color: "#ff0000" }] });
  const b = rect("b", { x: 10, y: 8, w: 40.004, h: 50, rotation: 15, opacity: 1, fills: [{ type: "solid", color: "#ff0000" }] });
  const view = multiView([a, b]);
  assert.equal(view.count, 2);
  assert.equal(view.x.mixed, false);
  assert.equal(view.x.value, 10);
  assert.equal(view.y.mixed, true);
  assert.equal(view.w.mixed, false);
  assert.equal(view.w.value, 40);
  assert.equal(view.h.mixed, false);
  assert.equal(view.rotation.mixed, false);
  assert.equal(view.opacity.mixed, true);
  assert.equal(view.opacity.value, 50);
  assert.equal(view.fill.mixed, false);
  assert.equal(view.fill.value, "#FF0000");
  assert.equal(round2(40.004), 40);
});

test("заливка текста — style.color, у прямоугольника — первая сплошная; разные цвета смешаны", () => {
  const text = defaultNode("text", { id: "t", parentId: "p", style: { ...defaultNode("text").style!, color: "#00ff00" }, text: "А" });
  const box = rect("r", { fills: [{ type: "solid", color: "#0000ff" }] });
  const view = multiView([text, box]);
  assert.equal(view.fill.mixed, true);
  assert.equal(primaryFill(text), "#00FF00");
  const patches = patchesForCommon([text, box], "fill", "#abcdef");
  assert.equal(patches.t.style && (patches.t.style as { color: string }).color, "#ABCDEF");
  assert.equal((patches.r.fills as { color: string }[])[0].color, "#ABCDEF");
});

test("правка X, прозрачности и обводки идёт на все незалоченные; группа без W; мусорный цвет не пишется", () => {
  const a = rect("a", { strokes: [{ color: "#111111", width: 2, align: "inside" }] });
  const b = rect("b", { locked: true, strokes: [{ color: "#222222", width: 4, align: "inside" }] });
  const g = defaultNode("group", { id: "g", parentId: "p", w: 10, h: 10 });
  const page = defaultNode("page", { id: "page" });
  const xy = patchesForCommon([a, b, g, page], "x", 12.345);
  assert.deepEqual(Object.keys(xy).sort(), ["a", "g"]);
  assert.equal(xy.a.x, 12.35);
  assert.equal(patchesForCommon([a, g], "w", 80).g, undefined);
  assert.equal(patchesForCommon([a], "w", 80).a.w, 80);
  const op = patchesForCommon([a, g], "opacity", 1.5);
  assert.equal(op.a.opacity, 1);
  const stroke = patchesForCommon([a, g], "strokeWidth", 5);
  assert.equal(stroke.g, undefined);
  assert.equal((stroke.a.strokes as { width: number }[])[0].width, 5);
  assert.deepEqual(patchesForCommon([a], "fill", "красный"), {});
  const added = patchesForCommon([defaultNode("ellipse", { id: "e", parentId: "p", strokes: [] })], "strokeColor", "00aa00");
  assert.equal((added.e.strokes as { color: string }[])[0].color, "#00AA00");
});

test("градиент сохраняется, сплошная добавляется первой, если её не было", () => {
  const n = rect("a", {
    fills: [{ type: "linear", angle: 90, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#FFFFFF" }] }],
  });
  const patches = patchesForCommon([n], "fill", "#123456");
  const fills = patches.a.fills as { type: string; color?: string }[];
  assert.equal(fills[0].type, "solid");
  assert.equal(fills[0].color, "#123456");
  assert.equal(fills[1].type, "linear");
});

test("замок пропорций при общей правке W тянет высоту", () => {
  const n = rect("a", { w: 100, h: 40, lockRatio: true });
  const patches = patchesForCommon([n], "w", 50);
  assert.equal(patches.a.w, 50);
  assert.equal(patches.a.h, 20);
});

test("пустой набор и линия без заливки", () => {
  assert.equal(multiView([]).count, 0);
  const line = defaultNode("line", { id: "l", parentId: "p" });
  const view = multiView([line]);
  assert.equal(view.canFill, false);
  assert.equal(view.canStroke, true);
  assert.equal(view.fill.value, null);
});
