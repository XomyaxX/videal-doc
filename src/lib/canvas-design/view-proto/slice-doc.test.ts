import { test } from "node:test";
import assert from "node:assert/strict";
import { pdfBodyFor, SECTION_BACKDROP_OPACITY, SLICE_FRAME_ID, sliceExport, viewExportNodes } from "./slice-doc";
import { resolvePdfTarget } from "@/lib/canvas/pdf-target";
import { exportNodeIds, selectionPad, textGlyphPad } from "@/lib/canvas/export-pad";

const page = { id: "p", type: "page", parentId: null, index: "a0", x: 0, y: 0, w: 0, h: 0 };
const frame = { id: "f", type: "frame", parentId: "p", index: "a1", x: 100, y: 50, w: 800, h: 600, fills: [{ type: "solid", color: "#FFFFFF" }] };
const inside = { id: "t1", type: "text", parentId: "f", index: "a2", x: 20, y: 20, w: 200, h: 40, style: { fontFamily: "Golos Text", fontSize: 24 } };
const far = { id: "t2", type: "text", parentId: "f", index: "a3", x: 600, y: 500, w: 150, h: 40, style: { fontFamily: "Unbounded", fontSize: 24 } };
const slice = { id: "s", type: "rect", parentId: "f", index: "a4", x: 10, y: 10, w: 300, h: 100, slice: true, name: "Срез 2", strokes: [{ color: "#0D99FF", width: 1, dash: [4, 3] }] };
const looseRect = { id: "r", type: "rect", parentId: "p", index: "a5", x: 2000, y: 0, w: 50, h: 50 };
const nodes = { p: page, f: frame, t1: inside, t2: far, s: slice, r: looseRect } as Record<string, unknown>;

test("C-3: рамка среза в экспорт не попадает", () => {
  const out = viewExportNodes(nodes) as Record<string, { visible?: boolean }>;
  assert.equal(out.s.visible, false);
  assert.equal((nodes.s as { visible?: boolean }).visible, undefined, "исходник не меняется");
});

test("C-4: у секции подложка цвета метки под заливками F", () => {
  const sec = { id: "x", type: "section", parentId: "p", index: "b0", x: 0, y: 0, w: 10, h: 10, sectionColor: "#0D99FF", fills: [{ type: "solid", color: "#FF0000", opacity: 0.4 }] };
  const out = viewExportNodes({ x: sec }) as Record<string, { fills: { color: string; opacity?: number }[] }>;
  assert.equal(out.x.fills.length, 2);
  assert.equal(out.x.fills[0].opacity, SECTION_BACKDROP_OPACITY);
  assert.equal(out.x.fills[1].color, "#FF0000");
});

test("C-5: в срез идут только пересекающиеся узлы, цель — фрейм с обрезкой по рамке", () => {
  const r = sliceExport(nodes, { nodeIds: ["s"] });
  assert.equal(r.sliceId, "s");
  assert.deepEqual(r.goal, { rootId: SLICE_FRAME_ID });
  const z = r.nodes[SLICE_FRAME_ID] as Record<string, unknown>;
  assert.equal(z.clipContent, true);
  assert.deepEqual([z.x, z.y, z.w, z.h], [110, 60, 300, 100]);
  const ids = exportNodeIds(r.nodes as Record<string, { type?: unknown; parentId?: unknown }>, r.goal);
  assert.ok(ids.has("t1"), "текст внутри среза есть");
  assert.ok(!ids.has("t2"), "текст вне среза не уходит в файл");
  assert.ok(!ids.has("s"), "сам срез не рисуется");
  // фрейм-контейнер переложен в координаты среза
  const f = r.nodes.f as { x: number; y: number; parentId: string };
  assert.deepEqual([f.parentId, f.x, f.y], [SLICE_FRAME_ID, -10, -10]);
});

test("C-1/C-2: PDF среза — векторная страница-фрейм на сервере, не картинка", () => {
  for (const goal of [{ rootId: "s" }, { nodeIds: ["s"] }]) {
    const r = sliceExport(nodes, goal);
    const t = resolvePdfTarget(r.nodes as Record<string, { type?: unknown; parentId?: unknown }>, r.goal);
    assert.deepEqual(t, { frameIds: [SLICE_FRAME_ID] });
  }
  assert.deepEqual(pdfBodyFor(nodes, "s"), { rootId: "s" });
  assert.deepEqual(pdfBodyFor(nodes, "f"), { rootId: "f" });
  assert.deepEqual(pdfBodyFor(nodes, "t1"), { nodeIds: ["t1"] });
});

test("срез прямо на странице: берутся узлы страницы, пересекающие срез", () => {
  const s2 = { id: "s2", type: "rect", parentId: "p", index: "c0", x: 1990, y: -5, w: 30, h: 30, slice: true };
  const r = sliceExport({ ...nodes, s2 }, { rootId: "s2" });
  const ids = exportNodeIds(r.nodes as Record<string, { type?: unknown; parentId?: unknown }>, r.goal);
  assert.ok(ids.has("r"));
  assert.ok(!ids.has("f") && !ids.has("t1"));
  assert.deepEqual([(r.nodes.r as { x: number }).x, (r.nodes.r as { y: number }).y], [10, 5]);
});

test("не срез — цель и документ как есть (кроме скрытых срезов)", () => {
  const r = sliceExport(nodes, { rootId: "f" });
  assert.equal(r.sliceId, null);
  assert.deepEqual(r.goal, { rootId: "f" });
  assert.equal((r.nodes.s as { visible?: boolean }).visible, false);
});

test("N1: PDF выделения с текстом — запас под выносные глифы", () => {
  assert.equal(textGlyphPad(nodes, { nodeIds: ["t2"] }), 9);
  const big = { ...far, id: "t3", style: { fontFamily: "Unbounded", fontSize: 400 } };
  assert.equal(textGlyphPad({ ...nodes, t3: big }, { nodeIds: ["t3"] }), 64);
  assert.equal(textGlyphPad(nodes, { nodeIds: ["r"] }), 0);
});

test("QA C-10: PNG/SVG выделения с Lobster — поля под выносные глифы; страница и фрейм — без лишних полей", () => {
  const lob = { id: "l", type: "text", parentId: "p", index: "d0", x: 0, y: 0, w: 120, h: 34, text: "Ёлка Лж", style: { fontFamily: "QA Lobster TTF", fontSize: 28 } };
  const all = { ...nodes, l: lob } as Record<string, unknown>;
  assert.equal(selectionPad(all, { nodeIds: ["l"] }), 10, "0.35 кегля: точки Ё, хвост Л, край ж");
  assert.equal(selectionPad(all, { rootId: "f" }), 0, "фрейм режется своей рамкой — поля не нужны");
  const shadow = { ...lob, id: "ls", effects: [{ type: "drop-shadow", visible: true, x: 0, y: 30, blur: 20, spread: 0, color: "#000000", opacity: 0.5 }] };
  assert.ok(selectionPad({ ...all, ls: shadow }, { nodeIds: ["ls"] }) >= 10, "тень и глифы — берём большее");
});
