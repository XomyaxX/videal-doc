import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes } from "@/lib/canvas-ydoc";
import { applyProperties, encodeProperties, nodeToCss } from "./props";

test("css содержит размер, заливку, обводку и радиус", () => {
  const n = defaultNode("rect", {
    id: "r",
    parentId: "p",
    w: 80,
    h: 40,
    rotation: 15,
    opacity: 0.5,
    cornerRadius: [4, 4, 4, 4],
    fills: [{ type: "solid", color: "#abcdef" }],
    strokes: [{ color: "#111111", width: 2, align: "center" }],
  });
  const css = nodeToCss(n);
  assert.match(css, /width: 80px;/);
  assert.match(css, /height: 40px;/);
  assert.match(css, /rotate\(15deg\)/);
  assert.match(css, /opacity: 0.5;/);
  assert.match(css, /background: #abcdef;/);
  assert.match(css, /border: 2px solid #111111;/);
  assert.match(css, /border-radius: 4px 4px 4px 4px;/);
});

test("вставка свойств меняет краску и не двигает узел", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const a = defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 12, y: 8, w: 20, h: 10, opacity: 1 });
  const src = defaultNode("rect", {
    id: "s",
    parentId: "p",
    opacity: 0.25,
    fills: [{ type: "solid", color: "#ff00aa" }],
  });
  insertNodes(doc, [a]);
  assert.equal(applyProperties(doc, ["a"], encodeProperties(src)), true);
  const n = buildIndex(docToSnapshot(doc).nodes).byId.a;
  assert.equal(n.opacity, 0.25);
  assert.equal(n.x, 12);
  assert.equal(n.y, 8);
  assert.equal(n.fills[0] && n.fills[0].type === "solid" ? n.fills[0].color : "", "#ff00aa");
  assert.equal(applyProperties(doc, ["a"], "{"), false);
});
