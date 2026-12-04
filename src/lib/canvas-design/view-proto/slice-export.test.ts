import assert from "node:assert/strict";
import { test } from "node:test";
import * as Y from "yjs";
import { sceneToSvg } from "@videal-doc/canvas-export-import";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes } from "@/lib/canvas-ydoc";
import { isValidSvg } from "./export-spec";
import { hideSliceNodes, retargetSlice, svgViewBoxCrop } from "./slice-export";

test("обрезка среза меняет viewBox и размер файла", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="10" height="10"/></svg>';
  const cropped = svgViewBoxCrop(svg, { x: 0, y: 0, w: 200, h: 100 }, { x: 10, y: 20, w: 40, h: 30 }, 80, 60);
  assert.match(cropped, /viewBox="10 20 40 30"/);
  assert.match(cropped, /width="80"/);
  assert.match(cropped, /height="60"/);
  assert.equal(isValidSvg(cropped), true);
});

test("срез рисуется контейнером и обрезается, рамка среза в SVG не входит", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const frame = defaultNode("frame", { id: "f", parentId: "page", index: "a0", x: 100, y: 50, w: 200, h: 100 });
  const slice = defaultNode("rect", { id: "s", parentId: "f", index: "a0", x: 10, y: 20, w: 40, h: 30, slice: true });
  const nodes = { page, f: frame, s: slice };
  assert.deepEqual(retargetSlice(nodes, { rootId: "f" }), { rootId: "f" });
  assert.deepEqual(retargetSlice(nodes, { rootId: "s" }), { rootId: "f", crop: { x: 110, y: 70, w: 40, h: 30 } });
  assert.deepEqual(retargetSlice(nodes, { nodeIds: ["s"] }).crop, { x: 110, y: 70, w: 40, h: 30 });

  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("frame", { id: "f", parentId: pageId, x: 0, y: 0, w: 200, h: 100 }),
    defaultNode("rect", { id: "r", parentId: "f", x: 10, y: 10, w: 40, h: 30, fills: [{ type: "solid", color: "#3366CC" }] }),
    defaultNode("rect", {
      id: "s",
      parentId: "f",
      x: 10,
      y: 10,
      w: 40,
      h: 30,
      slice: true,
      fills: [],
      strokes: [{ color: "#0D99FF", width: 1, align: "inside", dash: [4, 3] }],
    }),
  ]);
  const hidden = hideSliceNodes(docToSnapshot(doc).nodes);
  const svg = sceneToSvg({ nodes: hidden }, { rootId: "f", xmlDeclaration: true });
  assert.match(svg, /#3366CC/i);
  assert.doesNotMatch(svg, /data-node-id="s"/);
  assert.doesNotMatch(svg, /#0D99FF/i);
});
