import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode, type NodeData, type NodeType } from "../../canvas-ydoc";
import { similarIds, similarSignature } from "./similar";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

function tree() {
  const page = node("page", "page", null, "a0");
  const other = node("page2", "page", null, "a1");
  const red = node("red", "rect", "page", "a0", { name: "Кнопка", w: 100, h: 40, fills: [{ type: "solid", color: "#F00" }] });
  const red2 = node("red2", "rect", "page", "a1", { name: "Кнопка", w: 100, h: 40, fills: [{ type: "solid", color: "#ff0000" }] });
  const blue = node("blue", "rect", "page", "a2", { name: "Кнопка", w: 80, h: 40, fills: [{ type: "solid", color: "#0000ff" }] });
  const text = node("t", "text", "page", "a3", {
    name: "Подпись",
    w: 100,
    h: 40,
    style: { ...defaultNode("text").style!, fontFamily: "DejaVu Sans", fontWeight: 700, fontSize: 18 },
  });
  const text2 = node("t2", "text", "page", "a4", {
    name: "Другое",
    style: { ...defaultNode("text").style!, fontFamily: "DejaVu Sans", fontWeight: 400 },
  });
  const hidden = node("hid", "rect", "page", "a5", { name: "Кнопка", w: 100, h: 40, visible: false, fills: [{ type: "solid", color: "#ff0000" }] });
  const foreign = node("f", "rect", "page2", "a0", { name: "Кнопка", w: 100, h: 40, fills: [{ type: "solid", color: "#ff0000" }] });
  const line = node("ln", "line", "page", "a6", { strokes: [{ color: "#111111", width: 2, align: "center" }] });
  const line2 = node("ln2", "line", "page", "a7", { strokes: [{ color: "#111", width: 2, align: "center" }] });
  const ix = buildIndex(Object.fromEntries([page, other, red, red2, blue, text, text2, hidden, foreign, line, line2].map((n) => [n.id, n])));
  return ix;
}

test("сигнатуры: цвет, шрифт, размер, обводка", () => {
  const ix = tree();
  assert.equal(similarSignature(ix.byId.red, "fill"), similarSignature(ix.byId.red2, "fill"));
  assert.notEqual(similarSignature(ix.byId.red, "fill"), similarSignature(ix.byId.blue, "fill"));
  assert.equal(similarSignature(ix.byId.red, "size"), "100x40");
  assert.notEqual(similarSignature(ix.byId.t, "font"), similarSignature(ix.byId.t2, "font"));
  assert.equal(similarSignature(ix.byId.t, "font"), "DejaVu Sans\u0000" + "700");
  assert.equal(similarSignature(ix.byId.ln, "stroke"), similarSignature(ix.byId.ln2, "stroke"));
});

test("отбор по типу, заливке, имени и странице", () => {
  const ix = tree();
  assert.deepEqual(similarIds(ix, "page", "red", ["fill", "name"]), ["red", "red2"]);
  assert.deepEqual(similarIds(ix, "page", "red", ["type"]), ["red", "red2", "blue"]);
  assert.deepEqual(similarIds(ix, "page", "red", ["name", "size"]), ["red", "red2"]);
  assert.deepEqual(similarIds(ix, "page", "red", ["fill"], true), ["red", "red2", "hid"]);
  assert.deepEqual(similarIds(ix, "page", "t", ["font"]), ["t"]);
  assert.deepEqual(similarIds(ix, "page", "ln", ["stroke"]), ["ln", "ln2"]);
  assert.deepEqual(similarIds(ix, "page", "red", []), []);
  assert.deepEqual(similarIds(ix, "page", "page", ["type"]), []);
});
