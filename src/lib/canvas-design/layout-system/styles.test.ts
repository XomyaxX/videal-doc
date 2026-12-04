import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager, type NodeData } from "../../canvas-ydoc";
import { applyBindings, fillStyleMenu, libraryFromDoc, readLibrary, writeLibrary, type DesignLibrary } from "./styles";

const lib: DesignLibrary = {
  mode: "light",
  styles: [
    { id: "c1", name: "Акцент", kind: "color", paint: { type: "solid", color: "#112233" } },
    { id: "t1", name: "Заголовок", kind: "text", style: { fontSize: 32, color: "#010101" } },
    { id: "e1", name: "Тень", kind: "effect", effects: [{ type: "drop-shadow", x: 0, y: 4, blur: 8 }] },
  ],
  variables: [
    { id: "v1", name: "Фон", kind: "color", light: "#FFFFFF", dark: "#111111" },
    { id: "v2", name: "Плотность", kind: "number", light: 1, dark: 0.4 },
  ],
};

test("стили цвета, текста и эффектов пишутся в привязанные узлы", () => {
  const nodes: Record<string, NodeData> = {
    a: defaultNode("rect", { id: "a", colorStyleId: "c1", fills: [{ type: "solid", color: "#000000" }] }),
    b: defaultNode("text", { id: "b", textStyleId: "t1", text: "А" }),
    c: defaultNode("rect", { id: "c", effectStyleId: "e1" }),
    d: defaultNode("rect", { id: "d" }),
  };
  const p = applyBindings(nodes, lib);
  assert.equal(p.a.fills?.[0] && (p.a.fills[0] as { color?: string }).color, "#112233");
  assert.equal(p.b.style?.fontSize, 32);
  assert.equal(p.b.style?.color, "#111111");
  assert.equal((p.c.effects as { type?: string }[])[0].type, "drop-shadow");
  assert.equal(p.d, undefined);
});

test("переменные меняют заливку и прозрачность вместе с режимом", () => {
  const n = defaultNode("rect", { id: "a", variables: { fill: "v1", opacity: "v2" }, fills: [{ type: "solid", color: "#ABCDEF" }], opacity: 1 });
  const light = applyBindings({ a: n }, lib);
  assert.equal((light.a.fills?.[0] as { color: string }).color, "#FFFFFF");
  assert.equal(light.a.opacity, 1);
  const dark = applyBindings({ a: n }, { ...lib, mode: "dark" });
  assert.equal((dark.a.fills?.[0] as { color: string }).color, "#111111");
  assert.equal(dark.a.opacity, 0.4);
});

test("запись библиотеки обновляет узлы одним undo и читается обратно", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("rect", { id: "a", parentId: pageId, colorStyleId: "c1", fills: [{ type: "solid", color: "#000000" }] })]);
  const um = newUndoManager(doc);
  um.stopCapturing();
  writeLibrary(doc, lib);
  const snap = docToSnapshot(doc);
  assert.equal((snap.nodes.a.fills[0] as { color: string }).color, "#112233");
  assert.equal(libraryFromDoc(doc).styles[0].name, "Акцент");
  assert.equal(readLibrary({}).mode, "light");
  assert.equal(um.undoStack.length, 1);
  um.undo();
  assert.equal((docToSnapshot(doc).nodes.a.fills[0] as { color: string }).color, "#000000");
  assert.equal(libraryFromDoc(doc).styles.length, 0);
});

test("меню стиля заливки показывает только цвета и находит привязку", () => {
  const menu = fillStyleMenu(lib.styles, "c1");
  assert.deepEqual(menu.list.map((s) => s.id), ["c1"]);
  assert.equal(menu.linked?.name, "Акцент");
  assert.equal(fillStyleMenu(lib.styles, "нет").linked, null);
  assert.equal(fillStyleMenu([], undefined).list.length, 0);
});
