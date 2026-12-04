import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONNECTOR_APPSTATE,
  bindingProblems,
  connectorsOf,
  elbowPoints,
  isConnectable,
  pickSides,
  planConnect,
  sideFixedPoint,
  withBoundArrow,
  type ConnectEl,
} from "./canvas-moodboard-connectors";
import { sanitizeDoc } from "./canvas-doc";

const el = (id: string, type: string, x: number, y: number, w = 100, h = 60, extra: Partial<ConnectEl> = {}): ConnectEl => ({
  id, type, x, y, width: w, height: h, angle: 0, isDeleted: false, locked: false, boundElements: null, version: 1, versionNonce: 1, ...extra,
});

/** Связь как её добавляет хост: стрелка из плана + ссылки в boundElements у обоих концов. */
function connect(scene: ConnectEl[], a: string, b: string, arrowId = "arr") {
  const plan = planConnect(scene.filter((e) => e.id === a || e.id === b).sort((x) => (x.id === a ? -1 : 1)))!;
  const arrow = { ...plan.arrow, id: arrowId, version: 1, versionNonce: 1, isDeleted: false } as unknown as ConnectEl;
  return [...scene.map((e) => (e.id === a || e.id === b ? withBoundArrow(e, arrowId, 1, () => 0.3) : e)), arrow];
}

test("п.58: инструмент «Связь» по умолчанию — локоть с привязкой", () => {
  assert.equal(CONNECTOR_APPSTATE.currentItemArrowType, "elbow");
  assert.equal(CONNECTOR_APPSTATE.isBindingEnabled, true);
  assert.equal(CONNECTOR_APPSTATE.currentItemEndArrowhead, "arrow");
});

test("п.58: к чему можно цеплять связь", () => {
  assert.ok(isConnectable(el("r", "rectangle", 0, 0)));
  assert.ok(isConnectable(el("i", "image", 0, 0)));
  assert.ok(isConnectable(el("f", "frame", 0, 0)));
  assert.equal(isConnectable(el("a", "arrow", 0, 0)), false);
  assert.equal(isConnectable(el("l", "line", 0, 0)), false);
  assert.equal(isConnectable(el("t", "text", 0, 0, 10, 10, { containerId: "r" })), false);
  assert.equal(isConnectable(el("k", "rectangle", 0, 0, 10, 10, { locked: true })), false);
  assert.equal(isConnectable(el("bg", "rectangle", 0, 0, 10, 10, { customData: { vdSectionBg: "f" } })), false);
  assert.equal(isConnectable(el("d", "rectangle", 0, 0, 10, 10, { isDeleted: true })), false);
});

test("п.58: стороны — по главному направлению, как в FigJam", () => {
  const a = el("a", "rectangle", 0, 0);
  assert.deepEqual(pickSides(a, el("b", "rectangle", 300, 20)), { from: "right", to: "left" });
  assert.deepEqual(pickSides(a, el("b", "rectangle", -300, 20)), { from: "left", to: "right" });
  assert.deepEqual(pickSides(a, el("b", "rectangle", 10, 300)), { from: "bottom", to: "top" });
  assert.deepEqual(pickSides(a, el("b", "rectangle", 10, -300)), { from: "top", to: "bottom" });
  assert.deepEqual(sideFixedPoint("right"), [1, 0.5001]);
  assert.deepEqual(sideFixedPoint("top"), [0.5001, 0]);
});

test("п.58: локоть — только горизонтальные и вертикальные отрезки", () => {
  const pts = elbowPoints({ x: 0, y: 0 }, { x: 200, y: 80 }, true);
  assert.deepEqual(pts, [[0, 0], [100, 0], [100, 80], [200, 80]]);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] === pts[i - 1][0] || pts[i][1] === pts[i - 1][1]);
  assert.deepEqual(elbowPoints({ x: 0, y: 0 }, { x: 200, y: 0 }, true), [[0, 0], [200, 0]]);
  assert.deepEqual(elbowPoints({ x: 0, y: 0 }, { x: 50, y: 200 }, false), [[0, 0], [0, 100], [50, 100], [50, 200]]);
});

test("п.58: создание связи между двумя объектами — привязка к серединам сторон", () => {
  const a = el("a", "rectangle", 0, 0, 100, 60);
  const b = el("b", "ellipse", 300, 100, 100, 60);
  const plan = planConnect([a, b])!;
  assert.equal(plan.arrow.elbowed, true);
  assert.equal(plan.arrow.startBinding.elementId, "a");
  assert.equal(plan.arrow.endBinding.elementId, "b");
  assert.deepEqual(plan.arrow.startBinding.fixedPoint, [1, 0.5001]);
  assert.deepEqual(plan.arrow.endBinding.fixedPoint, [0, 0.5001]);
  assert.deepEqual([plan.arrow.x, plan.arrow.y], [105, 30]); // правая сторона a + зазор 5
  const last = plan.arrow.points.at(-1)!;
  assert.deepEqual([plan.arrow.x + last[0], plan.arrow.y + last[1]], [295, 130]); // левая сторона b − зазор
  assert.equal(plan.arrow.width, 190);
  assert.equal(plan.arrow.height, 100);
});

test("п.58: «Соединить» — только ровно два подходящих объекта", () => {
  const a = el("a", "rectangle", 0, 0);
  assert.equal(planConnect([a]), null);
  assert.equal(planConnect([a, el("b", "rectangle", 1, 1), el("c", "rectangle", 2, 2)]), null);
  assert.equal(planConnect([a, el("x", "arrow", 1, 1)]), null);
  assert.ok(planConnect([a, el("x", "arrow", 1, 1), el("b", "diamond", 300, 0)]), "стрелка в выделении не мешает");
});

test("п.58: после создания связи привязки целы, объект знает о связи (boundElements без дублей)", () => {
  const scene = connect([el("a", "rectangle", 0, 0), el("b", "rectangle", 300, 0)], "a", "b");
  assert.deepEqual(bindingProblems(scene), []);
  const a = scene.find((e) => e.id === "a")!;
  assert.deepEqual(a.boundElements, [{ id: "arr", type: "arrow" }]);
  assert.deepEqual(withBoundArrow(a, "arr").boundElements, [{ id: "arr", type: "arrow" }]);
  assert.equal(withBoundArrow(a, "arr", 1, () => 0).version, a.version + 1);
  assert.deepEqual(connectorsOf(scene, "a").map((e) => e.id), ["arr"]);
  assert.deepEqual(connectorsOf(scene, "zzz"), []);
});

test("п.58: удаление объекта — связь видна как оборванная, пока Excalidraw её не отвяжет", () => {
  const scene = connect([el("a", "rectangle", 0, 0), el("b", "rectangle", 300, 0)], "a", "b");
  const del = scene.map((e) => (e.id === "b" ? { ...e, isDeleted: true } : e));
  assert.deepEqual(bindingProblems(del), ["arr.endBinding → b: объекта нет"]);
  // Excalidraw при удалении снимает endBinding — проблем нет, связь жива с началом у a
  const fixed = del.map((e) => (e.id === "arr" ? { ...e, endBinding: null } : e));
  assert.deepEqual(bindingProblems(fixed), []);
  assert.deepEqual(connectorsOf(fixed, "a").map((e) => e.id), ["arr"]);
});

test("п.58: сохранение/загрузка сохраняют локоть, fixedPoint и boundElements", () => {
  const scene = connect([el("a", "rectangle", 0, 0), el("b", "rectangle", 300, 0)], "a", "b");
  const doc = sanitizeDoc(JSON.parse(JSON.stringify({ elements: scene.map((e) => ({ ...e, type: e.type })), appState: {} })));
  const back = doc.elements as unknown as ConnectEl[];
  const arr = back.find((e) => e.id === "arr")!;
  assert.equal(arr.elbowed, true);
  assert.deepEqual((arr.startBinding as { fixedPoint: number[] }).fixedPoint, [1, 0.5001]);
  assert.deepEqual(bindingProblems(back), []);
});

import { arrowForLabel } from "./canvas-moodboard-connectors";
test("п.58: двойной клик по связи — находим стрелку без подписи", () => {
  const arrow = el("arr", "arrow", 100, 100, 200, 0, { points: [[0, 0], [100, 0], [100, 50], [200, 50]] });
  assert.equal(arrowForLabel([arrow], { x: 150, y: 103 }, 10), "arr");
  assert.equal(arrowForLabel([arrow], { x: 200, y: 125 }, 10), "arr");
  assert.equal(arrowForLabel([arrow], { x: 150, y: 140 }, 10), null);
  const withLabel = [arrow, el("t", "text", 0, 0, 10, 10, { containerId: "arr" })];
  assert.equal(arrowForLabel(withLabel, { x: 150, y: 100 }, 10), null, "подпись уже есть — Excalidraw сам");
  assert.equal(arrowForLabel([{ ...arrow, locked: true }], { x: 150, y: 100 }, 10), null);
});
