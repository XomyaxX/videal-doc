import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode, indicesBetween, type NodeData } from "@/lib/canvas-ydoc";
import { layerMatchSet, layerTopLevel, planLayerDrop } from "./layer-tree";

function doc(nodes: NodeData[]) {
  const rec: Record<string, NodeData> = {};
  for (const n of nodes) rec[n.id] = n;
  return buildIndex(rec);
}

function rect(id: string, parentId: string, index: string, name: string, type: NodeData["type"] = "rect"): NodeData {
  return defaultNode(type, { id, parentId, index, name, w: 10, h: 10 });
}

test("поиск: пустой запрос не фильтрует", () => {
  const ix = doc([defaultNode("page", { id: "p", index: "a0" }), rect("a", "p", "a0", "Шапка")]);
  assert.equal(layerMatchSet(ix, "p", "  "), null);
});

test("поиск: без учёта регистра, предок виден, чужие скрыты", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("f", "p", "a0", "Макет", "frame"),
    rect("a", "f", "a0", "Шапка"),
    rect("b", "f", "a1", "Подвал"),
    rect("c", "p", "a1", "Вне"),
  ]);
  const s = layerMatchSet(ix, "p", "шап");
  assert.ok(s);
  assert.equal(s.has("a"), true);
  assert.equal(s.has("f"), true);
  assert.equal(s.has("b"), false);
  assert.equal(s.has("c"), false);
  assert.equal(s.has("p"), false);
});

test("поиск: совпал контейнер — потомки тоже в наборе", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("f", "p", "a0", "Макет", "frame"),
    rect("a", "f", "a0", "Иконка"),
  ]);
  const s = layerMatchSet(ix, "p", "макет");
  assert.ok(s?.has("f") && s.has("a"));
});

test("поиск: ничего не найдено — пустой набор", () => {
  const ix = doc([defaultNode("page", { id: "p", index: "a0" }), rect("a", "p", "a0", "Шапка")]);
  const s = layerMatchSet(ix, "p", "нет-такого");
  assert.ok(s && s.size === 0);
});

test("перестановка: above ставит индекс между целью и верхним соседом", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("a", "p", "a0", "Низ"),
    rect("b", "p", "a1", "Середина"),
    rect("c", "p", "a2", "Верх"),
  ]);
  const plan = planLayerDrop(ix, ["a"], "b", "above");
  assert.ok(plan);
  assert.equal(plan.parentId, "p");
  assert.deepEqual(plan.ordered, ["a"]);
  assert.equal(plan.lo, "a1");
  assert.equal(plan.hi, "a2");
  const [k] = indicesBetween(plan.lo, plan.hi, 1);
  assert.ok(k > "a1" && k < "a2");
});

test("перестановка: below — между нижним соседом и целью", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("a", "p", "a0", "Низ"),
    rect("b", "p", "a1", "Середина"),
    rect("c", "p", "a2", "Верх"),
  ]);
  const plan = planLayerDrop(ix, ["c"], "b", "below");
  assert.ok(plan);
  assert.equal(plan.lo, "a0");
  assert.equal(plan.hi, "a1");
  const [k] = indicesBetween(plan.lo, plan.hi, 1);
  assert.ok(k > "a0" && k < "a1");
});

test("перестановка: inside кладёт в конец контейнера", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("f", "p", "a0", "Фрейм", "frame"),
    rect("k", "f", "a0", "Внутри"),
    rect("a", "p", "a1", "Снаружи"),
  ]);
  const plan = planLayerDrop(ix, ["a"], "f", "inside");
  assert.ok(plan);
  assert.equal(plan.parentId, "f");
  assert.equal(plan.lo, "a0");
  assert.equal(plan.hi, null);
});

test("перестановка: цикл (фрейм внутрь своего потомка) запрещён", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("f", "p", "a0", "Фрейм", "frame"),
    rect("k", "f", "a0", "Внутри", "frame"),
  ]);
  assert.equal(planLayerDrop(ix, ["f"], "k", "inside"), null);
});

test("перестановка: родитель и ребёнок в одном драге — двигается только родитель", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("f", "p", "a0", "Фрейм", "frame"),
    rect("k", "f", "a0", "Внутри"),
    rect("a", "p", "a1", "Сосед"),
  ]);
  assert.deepEqual(layerTopLevel(ix, ["f", "k"]), ["f"]);
  const plan = planLayerDrop(ix, ["f", "k"], "a", "above");
  assert.ok(plan);
  assert.deepEqual(plan.ordered, ["f"]);
});

test("перестановка: внутрь прямоугольника нельзя", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("a", "p", "a0", "А"),
    rect("b", "p", "a1", "Б"),
  ]);
  assert.equal(planLayerDrop(ix, ["a"], "b", "inside"), null);
});

test("перестановка: бросок на страницу — в самый верх z", () => {
  const ix = doc([
    defaultNode("page", { id: "p", index: "a0" }),
    rect("a", "p", "a0", "А"),
    rect("b", "p", "a1", "Б"),
  ]);
  const plan = planLayerDrop(ix, ["a"], "p", "inside");
  assert.ok(plan);
  assert.equal(plan.parentId, "p");
  assert.equal(plan.lo, "a1");
  assert.equal(plan.hi, null);
});
