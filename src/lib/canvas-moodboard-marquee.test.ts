import { test } from "node:test";
import assert from "node:assert/strict";
import { moodboardMarqueeSelection, type MarqueeElement } from "./canvas-moodboard-marquee";

const el = (id: string, x: number, y: number, w: number, h: number, extra: Partial<MarqueeElement> = {}): MarqueeElement => ({
  id, type: "rectangle", x, y, width: w, height: h, angle: 0, groupIds: [], frameId: null, isDeleted: false, locked: false, containerId: null, ...extra,
});
const ids = (r: Record<string, boolean>) => Object.keys(r).filter((k) => r[k]).sort();

test("мудборд п.3: рамка берёт задетые фигуры, а не только целиком попавшие", () => {
  const els = [el("a", 0, 0, 100, 100), el("b", 200, 0, 100, 100), el("c", 1000, 0, 10, 10)];
  const r = moodboardMarqueeSelection({ elements: els, box: { x: 50, y: 50, width: 200, height: 10 }, selectedIds: {} });
  assert.ok(r);
  assert.deepEqual(ids(r.selectedElementIds), ["a", "b"]);
});

test("мудборд п.3: рамка с отрицательной шириной (тянули влево-вверх) нормализуется", () => {
  const r = moodboardMarqueeSelection({ elements: [el("a", 0, 0, 100, 100)], box: { x: 150, y: 150, width: -100, height: -100 }, selectedIds: {} });
  assert.deepEqual(ids(r!.selectedElementIds), ["a"]);
});

test("мудборд п.3: удалённые, залоченные и привязанный текст не берутся; уже выделенные (Shift) сохраняются", () => {
  const els = [
    el("del", 0, 0, 50, 50, { isDeleted: true }),
    el("lock", 0, 0, 50, 50, { locked: true }),
    el("box", 0, 0, 50, 50),
    el("txt", 10, 10, 20, 10, { type: "text", containerId: "box" }),
    el("far", 900, 900, 10, 10),
  ];
  const r = moodboardMarqueeSelection({ elements: els, box: { x: 40, y: 40, width: 20, height: 20 }, selectedIds: { far: true } });
  assert.deepEqual(ids(r!.selectedElementIds), ["box", "far"]);
});

test("мудборд п.3: задетый член группы выделяет всю внешнюю группу", () => {
  const els = [el("g1", 0, 0, 10, 10, { groupIds: ["inner", "outer"] }), el("g2", 500, 500, 10, 10, { groupIds: ["outer"] })];
  const r = moodboardMarqueeSelection({ elements: els, box: { x: 5, y: 5, width: 10, height: 10 }, selectedIds: {} });
  assert.deepEqual(ids(r!.selectedElementIds), ["g1", "g2"]);
  assert.deepEqual(ids(r!.selectedGroupIds), ["outer"]);
});

test("мудборд п.3: фрейм частично задет — сам не выделяется, его задетые дети выделяются; целиком внутри — фрейм без детей", () => {
  const els = [el("f", 0, 0, 400, 400, { type: "frame" }), el("k1", 10, 10, 50, 50, { frameId: "f" }), el("k2", 300, 300, 50, 50, { frameId: "f" })];
  const part = moodboardMarqueeSelection({ elements: els, box: { x: 40, y: 40, width: 30, height: 30 }, selectedIds: {} });
  assert.deepEqual(ids(part!.selectedElementIds), ["k1"]);
  const whole = moodboardMarqueeSelection({ elements: els, box: { x: -10, y: -10, width: 500, height: 500 }, selectedIds: {} });
  assert.deepEqual(ids(whole!.selectedElementIds), ["f"]);
});

test("мудборд п.3: линия учитывается по точкам, повёрнутая фигура — по повёрнутому контуру", () => {
  const line = el("l", 100, 100, 100, 100, { type: "line", points: [[0, 0], [-100, -100]] });
  const r = moodboardMarqueeSelection({ elements: [line], box: { x: 0, y: 0, width: 20, height: 20 }, selectedIds: {} });
  assert.deepEqual(ids(r!.selectedElementIds), ["l"]);
  // узкая планка 200×10 вокруг центра (100,5), повёрнута на 90° — вертикальная x≈95..105, y≈-95..105
  const bar = el("bar", 0, 0, 200, 10, { angle: Math.PI / 2 });
  assert.deepEqual(ids(moodboardMarqueeSelection({ elements: [bar], box: { x: 98, y: -90, width: 4, height: 4 }, selectedIds: {} })!.selectedElementIds), ["bar"]);
  assert.deepEqual(ids(moodboardMarqueeSelection({ elements: [bar], box: { x: 0, y: 0, width: 10, height: 10 }, selectedIds: {} })!.selectedElementIds), []);
});

test("мудборд п.3: внутри редактируемой группы не вмешиваемся", () => {
  assert.equal(moodboardMarqueeSelection({ elements: [el("a", 0, 0, 10, 10)], box: { x: 0, y: 0, width: 5, height: 5 }, selectedIds: {}, editingGroupId: "g" }), null);
});
