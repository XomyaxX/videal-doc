import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  defaultNode,
  docToSnapshot,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  lastChildIndex,
  newUndoManager,
  type NodeData,
  type NodeType,
} from "../../canvas-ydoc";
import { commitLocal, commitUpdate, freshIndex } from "./api";
import { applyRenameTemplate, renameByTemplate, renameTargets, replaceInName, replacePatches, templatePatches } from "./rename";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

test("шаблон: $n, $nn, %* и нумерация со стартом и шагом", () => {
  assert.deepEqual(renameByTemplate(["Рамка", "Кнопка"], "Слой $nn", 1, 1), ["Слой 01", "Слой 02"]);
  assert.deepEqual(renameByTemplate(["а", "б", "в"], "Блок $n", 5, 2), ["Блок 5", "Блок 7", "Блок 9"]);
  assert.equal(applyRenameTemplate("Прямоугольник", "%* $n", 3), "Прямоугольник 3");
  assert.equal(applyRenameTemplate("Иконка $n", "Новый %*", 4), "Новый Иконка $n");
  assert.equal(applyRenameTemplate("Слой", "Пункт $nnn", 8), "Пункт 008");
  assert.equal(applyRenameTemplate("Слой", "Пункт $nn", -3), "Пункт -03");
  assert.equal(applyRenameTemplate("А", "Только имя", 1), "Только имя");
  assert.deepEqual(renameByTemplate(["А", "Б"], "Ряд $n", 1, 1), ["Ряд 1", "Ряд 2"]);
});

test("поиск и замена: все вхождения, регистр, пустой поиск", () => {
  assert.equal(replaceInName("Rect Rect", "Rect", "Блок"), "Блок Блок");
  assert.equal(replaceInName("Rect", "rect", "Блок", true), "Rect");
  assert.equal(replaceInName("Rect", "rect", "Блок", false), "Блок");
  assert.equal(replaceInName("Рамка", "", "Х"), "Рамка");
  assert.equal(replaceInName("a.b", ".", "-"), "a-b");
});

test("цели — выделенные узлы без страницы, запись одним undo", () => {
  const page = node("page", "page", null, "a0", { name: "Страница" });
  const a = node("a", "rect", "page", "a0", { name: "Раз" });
  const b = node("b", "text", "page", "a1", { name: "Два" });
  const ix = buildIndex(Object.fromEntries([page, a, b].map((n) => [n.id, n])));
  assert.deepEqual(renameTargets(ix, ["page", "b", "b", "a"]), ["b", "a"]);
  const patches = templatePatches(ix, ["b", "a"], "%* $nn", 1, 1);
  assert.deepEqual(patches, { b: { name: "Два 01" }, a: { name: "Раз 02" } });
  assert.deepEqual(replacePatches(ix, ["a", "b"], "а", "я", false), { a: { name: "Ряз" }, b: { name: "Двя" } });

  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const left = defaultNode("rect", { parentId: pageId, name: "Лево" });
  const right = defaultNode("rect", { parentId: pageId, name: "Право" });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 2);
    left.index = idx[0];
    right.index = idx[1];
    insertNodes(doc, [left, right], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const before = um.undoStack.length;
  const next = templatePatches(freshIndex(doc), [left.id, right.id], "Кнопка $n", 1, 1);
  commitUpdate(doc, next, () => um.stopCapturing());
  assert.equal(um.undoStack.length, before + 1);
  assert.equal(docToSnapshot(doc).nodes[left.id].name, "Кнопка 1");
  assert.equal(docToSnapshot(doc).nodes[right.id].name, "Кнопка 2");
  um.undo();
  assert.equal(docToSnapshot(doc).nodes[left.id].name, "Лево");
  assert.equal(docToSnapshot(doc).nodes[right.id].name, "Право");
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[left.id].name, "Кнопка 1");
});
