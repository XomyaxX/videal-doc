import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN, REMOTE_ORIGIN, absBounds, absMatrix, apply, buildIndex, cloneSubtrees, compareNodes, defaultNode, docToSnapshot,
  groupNodes, indexBetween, indicesBetween, initDesignDoc, insertNodes, moveNode, newUndoManager, nodesMap, restoreSnapshot,
  snapshotToDoc, ungroupNode, updateNode, type NodeData,
} from "./canvas-ydoc";
import { generateKeyBetween } from "fractional-indexing";

function pageOf(doc: Y.Doc) {
  return Object.values(docToSnapshot(doc).nodes).find((n) => n.type === "page")!;
}

test("fractional index: ключи упорядочены, валидны для fractional-indexing, между любыми двумя есть место", () => {
  const a = indexBetween(null, null);
  const b = indexBetween(a, null);
  const mid = indexBetween(a, b);
  assert.ok(a < mid && mid < b);
  const keys = indicesBetween(a, b, 50);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i]);
  assert.ok(keys[0] > a && keys[49] < b);
  for (const k of [a, b, mid, ...keys]) assert.doesNotThrow(() => generateKeyBetween(k, null));
  // повреждённый порядок (одинаковые ключи после слияния) — не бросаем
  assert.ok(indexBetween(b, a) > b);
  assert.equal(compareNodes({ index: "a1", id: "x" }, { index: "a1", id: "y" }), -1);
});

test("moveNode: смена родителя сохраняет абсолютную позицию и поворот (вложенные повёрнутые фреймы)", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f1 = defaultNode("frame", { id: "f1", parentId: pageId, index: "a0", x: 100, y: 50, w: 400, h: 300, rotation: 30 });
  const f2 = defaultNode("frame", { id: "f2", parentId: "f1", index: "a0", x: 40, y: 20, w: 200, h: 150, rotation: -15 });
  const r = defaultNode("rect", { id: "r", parentId: "f2", index: "a0", x: 10, y: 15, w: 60, h: 40, rotation: 20 });
  const f3 = defaultNode("frame", { id: "f3", parentId: pageId, index: "a1", x: -300, y: 400, w: 200, h: 200, rotation: 75 });
  insertNodes(doc, [f1, f2, r, f3]);
  const before = buildIndex(docToSnapshot(doc).nodes);
  const absBefore = absMatrix(before, "r");
  for (const target of ["f3", pageId, "f1"]) {
    assert.ok(moveNode(doc, "r", target, "a5"));
    const ix = buildIndex(docToSnapshot(doc).nodes);
    assert.equal(ix.byId.r.parentId, target);
    const m = absMatrix(ix, "r");
    for (let i = 0; i < 6; i++) assert.ok(Math.abs(m[i] - absBefore[i]) < 1e-4, `${target}: m[${i}] ${m[i]} vs ${absBefore[i]}`);
    const c1 = apply(m, { x: 30, y: 20 });
    const c0 = apply(absBefore, { x: 30, y: 20 });
    assert.ok(Math.hypot(c1.x - c0.x, c1.y - c0.y) < 1e-3);
  }
  // циклы и не-контейнеры запрещены
  assert.equal(moveNode(doc, "f1", "f2", "a0"), false);
  assert.equal(moveNode(doc, "f3", "r", "a0"), false);
});

test("снимок §2.1 ⇄ Y.Doc: text — Y.Text, runs — атрибуты (ключи style, UTF-16), в Y.Map нет runs/imageFit", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const text = "Привет 👋 мир";
  const t = defaultNode("text", {
    id: "t1",
    parentId: pageId,
    text,
    runs: [{ start: 7, end: 9, style: { fontWeight: 700, color: "#FF0000" } }],
  });
  const img = defaultNode("image", { id: "i1", parentId: pageId, index: "a1", assetId: "asset1" });
  (img as Record<string, unknown>).imageFit = "fit";
  delete (img as Record<string, unknown>).fit;
  insertNodes(doc, [t, img]);
  const m = nodesMap(doc).get("t1")!;
  assert.ok(m.get("text") instanceof Y.Text);
  assert.equal(m.has("runs"), false);
  assert.equal(nodesMap(doc).get("i1")!.has("imageFit"), false);
  const snap = docToSnapshot(doc);
  assert.equal(snap.nodes.t1.text, text);
  assert.deepEqual(snap.nodes.t1.runs, [{ start: 7, end: 9, style: { fontWeight: 700, color: "#FF0000" } }]);
  assert.equal(text.slice(7, 9), "👋");
  assert.equal(snap.nodes.t1.textAutoResize, "width");
  assert.equal(snap.nodes.i1.fit, undefined); // imageFit не пишется — алиас только при чтении
  assert.equal(snap.meta.format, "videal-canvas/yjs@1");
  // круг: снимок → новый Y.Doc → снимок
  const doc2 = snapshotToDoc(snap);
  assert.deepEqual(docToSnapshot(doc2), snap);
  // алиас imageFit при чтении чужих данных
  const doc3 = new Y.Doc();
  doc3.transact(() => {
    const mm = new Y.Map<unknown>();
    mm.set("id", "x");
    mm.set("type", "image");
    mm.set("imageFit", "fit");
    nodesMap(doc3).set("x", mm);
  });
  assert.equal(docToSnapshot(doc3).nodes.x.fit, "fit");
  assert.equal("imageFit" in docToSnapshot(doc3).nodes.x, false);
});

test("слияние двух update (две вкладки): правки разных полей и текста сходятся без потерь", () => {
  const base = new Y.Doc();
  const pageId = initDesignDoc(base);
  insertNodes(base, [defaultNode("rect", { id: "r", parentId: pageId, x: 0, y: 0 }), defaultNode("text", { id: "t", parentId: pageId, index: "a1", text: "Абв" })]);
  const seed = Y.encodeStateAsUpdate(base);
  const a = new Y.Doc();
  const b = new Y.Doc();
  Y.applyUpdate(a, seed);
  Y.applyUpdate(b, seed);
  const ua: Uint8Array[] = [];
  const ub: Uint8Array[] = [];
  a.on("update", (u: Uint8Array) => ua.push(u));
  b.on("update", (u: Uint8Array) => ub.push(u));
  updateNode(a, "r", { x: 50 });
  updateNode(b, "r", { fills: [{ type: "solid", color: "#112233" }] });
  updateNode(a, "t", { text: "Абв где" });
  updateNode(b, "t", { text: "Ж Абв" });
  insertNodes(b, [defaultNode("ellipse", { id: "e", parentId: pageId, index: "a2" })]);
  // «сервер»: doc.bin + оба PUT (merge, порядок не важен)
  const server = new Y.Doc();
  Y.applyUpdate(server, seed);
  Y.applyUpdate(server, Y.mergeUpdates(ub));
  Y.applyUpdate(server, Y.mergeUpdates(ua));
  const s = docToSnapshot(server).nodes;
  assert.equal(s.r.x, 50);
  assert.deepEqual(s.r.fills, [{ type: "solid", color: "#112233" }]);
  assert.equal(s.t.text, "Ж Абв где");
  assert.ok(s.e);
  // повторное применение идемпотентно
  Y.applyUpdate(server, Y.mergeUpdates(ua));
  assert.deepEqual(docToSnapshot(server).nodes, s);
  // вкладки, получившие состояние сервера, сходятся
  Y.applyUpdate(a, Y.encodeStateAsUpdate(server));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(server));
  assert.deepEqual(docToSnapshot(a), docToSnapshot(b));
});

test("undo: ≥100 шагов, Ctrl+Z / Ctrl+Shift+Z; REMOTE не попадает в стек", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  insertNodes(doc, [defaultNode("rect", { id: "r", parentId: pageId, x: 0 })]);
  for (let i = 1; i <= 120; i++) {
    um.stopCapturing();
    updateNode(doc, "r", { x: i }, LOCAL_ORIGIN);
  }
  // чужая правка — вне undo
  updateNode(doc, "r", { name: "чужое" }, REMOTE_ORIGIN);
  assert.ok(um.undoStack.length >= 121);
  for (let i = 0; i < 110; i++) um.undo();
  assert.equal(docToSnapshot(doc).nodes.r.x, 10);
  assert.equal(docToSnapshot(doc).nodes.r.name, "чужое");
  for (let i = 0; i < 5; i++) um.redo();
  assert.equal(docToSnapshot(doc).nodes.r.x, 15);
  while (um.undoStack.length) um.undo();
  assert.equal(docToSnapshot(doc).nodes.r, undefined);
});

test("группа: Ctrl+G сохраняет абсолютные позиции детей, Ctrl+Shift+G возвращает", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 10, y: 10, w: 50, h: 50, rotation: 10 }),
    defaultNode("rect", { id: "b", parentId: pageId, index: "a1", x: 200, y: 80, w: 40, h: 30 }),
  ]);
  const ix0 = buildIndex(docToSnapshot(doc).nodes);
  const ba = absBounds(ix0, "a")!;
  const g = groupNodes(doc, ["a", "b"])!;
  const ix1 = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(ix1.byId.a.parentId, g);
  const ba1 = absBounds(ix1, "a")!;
  assert.ok(Math.abs(ba1.x - ba.x) < 1e-6 && Math.abs(ba1.y - ba.y) < 1e-6);
  ungroupNode(doc, g);
  const ix2 = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(ix2.byId[g], undefined);
  assert.equal(ix2.byId.a.parentId, pageId);
  assert.ok(Math.abs(ix2.byId.a.x - 10) < 1e-6 && Math.abs(ix2.byId.a.rotation - 10) < 1e-6);
});

test("cloneSubtrees: новые id у всего поддерева, связи parentId сохранены", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("frame", { id: "f", parentId: pageId }),
    defaultNode("rect", { id: "r", parentId: "f" }),
    defaultNode("text", { id: "t", parentId: "f", index: "a1", text: "X" }),
  ]);
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const { nodes, rootIds } = cloneSubtrees(ix, ["f"], { dx: 10, dy: 10 });
  assert.equal(nodes.length, 3);
  const root = nodes.find((n) => n.id === rootIds[0])!;
  assert.notEqual(root.id, "f");
  assert.equal(root.x, ix.byId.f.x + 10);
  assert.ok(nodes.filter((n) => n.id !== root.id).every((n) => n.parentId === root.id));
});

test("restoreSnapshot: «вперёд» к версии — удаляет новое, возвращает старое, текст и поля", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("rect", { id: "r", parentId: pageId, x: 5 }), defaultNode("text", { id: "t", parentId: pageId, index: "a1", text: "Было" })]);
  const v1 = docToSnapshot(doc);
  updateNode(doc, "r", { x: 99, opacity: 0.5 });
  updateNode(doc, "t", { text: "Стало" });
  insertNodes(doc, [defaultNode("ellipse", { id: "e", parentId: pageId, index: "a2" })]);
  doc.transact(() => nodesMap(doc).delete("r"));
  restoreSnapshot(doc, v1);
  assert.deepEqual(docToSnapshot(doc).nodes, v1.nodes);
  assert.equal(pageOf(doc).id, pageId);
});

test("defaultNode по SCHEMA §2.3: sticky 240×240 #FFE27A, image fit=fill, text textAutoResize=width", () => {
  const s = defaultNode("sticky");
  assert.equal(s.w, 240);
  assert.equal(s.h, 240);
  assert.deepEqual(s.fills, [{ type: "solid", color: "#FFE27A" }]);
  assert.equal(s.style?.fontFamily, "DejaVu Sans");
  assert.equal(s.style?.fontSize, 16);
  assert.equal(s.style?.color, "#1E1E1E");
  assert.equal(defaultNode("image").fit, "fill");
  assert.equal(defaultNode("text").textAutoResize, "width");
  const frame: NodeData = defaultNode("frame");
  assert.equal(frame.clipContent, undefined); // умолчание true — не пишем
});
