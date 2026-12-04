import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager, absBounds } from "@/lib/canvas-ydoc";
import { getTemplate } from "@/lib/canvas-templates/catalog";
import { PLUGIN_META } from "./catalog";
import { GAP, insertTemplate, templateOrigin } from "./templates";

const count = (doc: Y.Doc) => Object.keys(docToSnapshot(doc).nodes).length;

test("плагин «Шаблоны» есть в каталоге", () => {
  const p = PLUGIN_META.find((m) => m.id === "templates");
  assert.equal(p?.name, "Шаблоны");
});

test("пустая страница — шаблон в (120,120), корни выделяются, всё одним шагом undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const before = count(doc);
  const roots = insertTemplate(doc, pageId, [], getTemplate("storyboard-16x9")!, () => um.stopCapturing());
  const ix = buildIndex(docToSnapshot(doc).nodes);
  assert.ok(roots.length > 6);
  const firstFrame = roots.map((id) => ix.byId[id]).find((n) => n.type === "frame")!;
  assert.deepEqual(absBounds(ix, firstFrame.id), { x: GAP, y: GAP + 120, w: 480, h: 270 });
  assert.ok(count(doc) > before + 20);
  um.undo();
  assert.equal(count(doc), before, "Ctrl+Z убирает весь шаблон");
});

test("есть содержимое — справа от него; есть выделение — справа от выделения; поверх существующих слоёв", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const r = defaultNode("rect", { parentId: pageId, x: 0, y: 50, w: 400, h: 100, index: "a5" });
  const s = defaultNode("rect", { parentId: pageId, x: 1000, y: 700, w: 100, h: 100, index: "a6" });
  insertNodes(doc, [r, s]);
  const ix = buildIndex(docToSnapshot(doc).nodes);
  assert.deepEqual(templateOrigin(ix, [], pageId), { x: 1100 + GAP, y: 50 });
  assert.deepEqual(templateOrigin(ix, [r.id], pageId), { x: 400 + GAP, y: 50 });
  const roots = insertTemplate(doc, pageId, [r.id], getTemplate("kanban")!);
  const ix2 = buildIndex(docToSnapshot(doc).nodes);
  assert.ok(roots.every((id) => ix2.byId[id].index > "a6"));
});

test("не страница — ничего не вставляем", () => {
  const doc = new Y.Doc();
  initDesignDoc(doc);
  assert.deepEqual(insertTemplate(doc, "nope", [], getTemplate("retro")!), []);
});
