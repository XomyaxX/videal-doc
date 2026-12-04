import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager, updateNodes, LOCAL_ORIGIN, type NodeData } from "../../canvas-ydoc";
import { createComponent, createInstance, detachInstance, resetOverrides, swapVariant, syncDocument, syncInstances, addVariant } from "./components";

function docWith(nodes: NodeData[]) {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, nodes.map((n) => ({ ...n, parentId: n.parentId === "page" ? pageId : n.parentId })));
  return { doc, pageId };
}

test("создание компонента из прямоугольника и экземпляра справа", () => {
  const { doc, pageId } = docWith([defaultNode("rect", { id: "r", parentId: "page", x: 0, y: 0, w: 40, h: 20, fills: [{ type: "solid", color: "#FF0000" }] })]);
  const made = createComponent(doc, ["r"]);
  assert.deepEqual(made, { selected: ["r"] });
  assert.equal(docToSnapshot(doc).nodes.r.type, "component");
  const inst = createInstance(doc, "r");
  assert.ok("selected" in inst);
  if (!("selected" in inst)) return;
  const nodes = docToSnapshot(doc).nodes;
  const copy = nodes[inst.selected[0]];
  assert.equal(copy.type, "instance");
  assert.equal(copy.componentRef, "r");
  assert.equal(copy.x, 64);
  assert.equal(copy.parentId, pageId);
  assert.equal(copy.fills[0] && (copy.fills[0] as { color?: string }).color, "#FF0000");
});

test("текст мастера догоняет экземпляр, своё переопределение остаётся", () => {
  const master = defaultNode("component", { id: "c", parentId: "page", x: 0, y: 0, w: 80, h: 40, name: "Кнопка" });
  const label = defaultNode("text", { id: "t", parentId: "c", index: "a0", x: 4, y: 4, w: 40, h: 16, text: "Да" });
  const inst = defaultNode("instance", { id: "i", parentId: "page", x: 100, y: 0, w: 80, h: 40, componentRef: "c", fromMaster: "c", overrides: {}, name: "Экземпляр" });
  const it = defaultNode("text", { id: "it", parentId: "i", index: "a0", x: 4, y: 4, w: 40, h: 16, text: "Да", fromMaster: "t" });
  const before: Record<string, NodeData> = { page: defaultNode("page", { id: "page" }), c: master, t: label, i: inst, it };
  const edited = { ...before, t: { ...label, text: "Нет" } };
  const fix = syncDocument(before, edited);
  assert.equal(fix.next.it.text, "Нет");
  const kept = { ...fix.next, it: { ...fix.next.it, text: "Своё" } };
  const again = syncDocument(fix.next, kept);
  assert.equal(again.next.it.text, "Своё");
  assert.equal((again.next.i.overrides as { t?: { text?: string } }).t?.text, "Своё");
  const master2 = { ...again.next, t: { ...again.next.t, text: "Ещё" } };
  const third = syncDocument(again.next, master2);
  assert.equal(third.next.it.text, "Своё");
  assert.equal(third.next.t.text, "Ещё");
});

test("сброс переопределений возвращает текст мастера одним undo", () => {
  const { doc } = docWith([
    defaultNode("component", { id: "c", parentId: "page", w: 50, h: 20 }),
    defaultNode("text", { id: "t", parentId: "c", text: "Да" }),
  ]);
  const made = createInstance(doc, "c");
  assert.ok("selected" in made);
  if (!("selected" in made)) return;
  const id = made.selected[0];
  const nodes = docToSnapshot(doc).nodes;
  const child = Object.values(nodes).find((n) => n.parentId === id && n.type === "text");
  assert.ok(child);
  const um = newUndoManager(doc);
  um.stopCapturing();
  updateNodes(doc, { [child!.id]: { text: "Своё" } }, LOCAL_ORIGIN);
  const synced = syncDocument(nodes, docToSnapshot(doc).nodes);
  doc.transact(() => updateNodes(doc, synced.patches, LOCAL_ORIGIN), LOCAL_ORIGIN);
  assert.equal(docToSnapshot(doc).nodes[child!.id].text, "Своё");
  um.stopCapturing();
  resetOverrides(doc, id);
  assert.equal(docToSnapshot(doc).nodes[child!.id].text, "Да");
  assert.equal(um.undoStack.length >= 1, true);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes[child!.id].text, "Своё");
});

test("отвязать превращает экземпляр во фрейм без ссылки", () => {
  const { doc } = docWith([defaultNode("rect", { id: "r", parentId: "page", w: 10, h: 10 })]);
  createComponent(doc, ["r"]);
  const made = createInstance(doc, "r");
  if (!("selected" in made)) return;
  detachInstance(doc, made.selected[0]);
  const n = docToSnapshot(doc).nodes[made.selected[0]];
  assert.equal(n.type, "frame");
  assert.equal(n.componentRef, undefined);
});

test("новый ребёнок мастера появляется в экземпляре, повтор пустой", () => {
  const c = defaultNode("component", { id: "c", parentId: "page", w: 40, h: 40 });
  const i = defaultNode("instance", { id: "i", parentId: "page", x: 80, y: 0, w: 40, h: 40, componentRef: "c", fromMaster: "c", overrides: {} });
  const nodes: Record<string, NodeData> = { page: defaultNode("page", { id: "page" }), c, i };
  const withChild = { ...nodes, a: defaultNode("rect", { id: "a", parentId: "c", index: "a0", x: 2, y: 3, w: 8, h: 8 }) };
  const fix = syncInstances(withChild);
  assert.equal(fix.insert.length, 1);
  assert.equal(fix.insert[0].fromMaster, "a");
  assert.equal(fix.insert[0].parentId, "i");
  assert.equal(fix.insert[0].x, 2);
  const next = { ...withChild, [fix.insert[0].id]: fix.insert[0] };
  const again = syncInstances(next);
  assert.equal(again.insert.length, 0);
  assert.deepEqual(again.patches, {});
  assert.deepEqual(again.deleteIds, []);
});

test("вариант подменяет мастер и сбрасывает текст", () => {
  const { doc } = docWith([
    defaultNode("component", { id: "c", parentId: "page", x: 0, y: 0, w: 30, h: 20, name: "А", variantGroup: "g" }),
    defaultNode("text", { id: "t", parentId: "c", text: "А" }),
    defaultNode("component", { id: "c2", parentId: "page", x: 40, y: 0, w: 30, h: 20, name: "Б", variantGroup: "g" }),
    defaultNode("text", { id: "t2", parentId: "c2", text: "Б" }),
  ]);
  const made = createInstance(doc, "c");
  if (!("selected" in made)) return;
  const id = made.selected[0];
  let nodes = docToSnapshot(doc).nodes;
  const child = Object.values(nodes).find((n) => n.parentId === id && n.type === "text")!;
  updateNodes(doc, { [child.id]: { text: "Своё" }, [id]: { overrides: { [child.fromMaster as string]: { text: "Своё" } } } }, LOCAL_ORIGIN);
  swapVariant(doc, id, "c2");
  nodes = docToSnapshot(doc).nodes;
  assert.equal(nodes[id].componentRef, "c2");
  const text = Object.values(nodes).find((n) => n.parentId === id && n.type === "text");
  assert.equal(text?.text, "Б");
  const added = addVariant(doc, "c2");
  assert.ok("selected" in added);
});
