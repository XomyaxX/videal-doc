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
import { backgroundBehind, contrastRatio, isLargeText, judgeContrast, nearestPassing, passingColorPatches } from "./contrast";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

function indexOf(nodes: NodeData[]) {
  return buildIndex(Object.fromEntries(nodes.map((n) => [n.id, n])));
}

test("известные пары WCAG: чёрный, белый, граница AA", () => {
  const bw = contrastRatio("#000000", "#ffffff");
  assert.ok(bw != null && Math.abs(bw - 21) < 0.01);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);

  const edge = contrastRatio("#767676", "#ffffff");
  assert.ok(edge != null && edge >= 4.5 && edge < 4.6);
  const under = contrastRatio("#777777", "#ffffff");
  assert.ok(under != null && under < 4.5 && under > 4.4);

  const black = judgeContrast("#000000", "#ffffff", 16, 400);
  assert.equal(black?.aa, true);
  assert.equal(black?.aaa, true);
  assert.equal(black?.large, false);

  const gray = judgeContrast("#777777", "#ffffff", 16, 400);
  assert.equal(gray?.aa, false);
  assert.equal(gray?.aaa, false);
  const grayLarge = judgeContrast("#777777", "#ffffff", 24, 400);
  assert.equal(grayLarge?.large, true);
  assert.equal(grayLarge?.aa, true);
  assert.equal(grayLarge?.aaa, false);

  assert.equal(isLargeText(24, 400), true);
  assert.equal(isLargeText(23.9, 400), false);
  assert.equal(isLargeText(18.67, 700), true);
  assert.equal(isLargeText(18.67, 400), false);
  assert.equal(judgeContrast("не-цвет", "#ffffff", 16, 400), null);
});

test("ближайший проходящий цвет: чёрный на белом не трогаем, серый темнеет", () => {
  assert.equal(nearestPassing("#000000", "#ffffff", 4.5), "#000000");
  assert.equal(nearestPassing("#000", "#ffffff", 7), "#000000");

  const aa = nearestPassing("#777777", "#ffffff", 4.5);
  const aaa = nearestPassing("#777777", "#ffffff", 7);
  assert.ok(aa && aaa);
  assert.ok((contrastRatio(aa!, "#ffffff") ?? 0) >= 4.5);
  assert.ok((contrastRatio(aaa!, "#ffffff") ?? 0) >= 7);
  assert.ok((contrastRatio(aaa!, "#ffffff") ?? 0) > (contrastRatio(aa!, "#ffffff") ?? 0));
  assert.equal(nearestPassing("#777777", "#ffffff", 4.5), aa);

  const onBlack = nearestPassing("#000000", "#000000", 4.5);
  assert.ok(onBlack);
  assert.ok((contrastRatio(onBlack!, "#000000") ?? 0) >= 4.5);
  assert.notEqual(onBlack, "#000000");
});

test("фон: фрейм, прозрачность, стикер, градиент", () => {
  const page = node("page", "page", null, "a0");
  const outer = node("o", "frame", "page", "a0", { fills: [{ type: "solid", color: "#000000" }] });
  const inner = node("i", "frame", "o", "a0", { fills: [] });
  const text = node("t", "text", "i", "a0", { style: { ...defaultNode("text").style!, color: "#ffffff" } });
  const ix = indexOf([page, outer, inner, text]);
  assert.deepEqual(backgroundBehind(ix, "t"), { color: "#000000", nonSolid: false });

  const veil = node("v", "frame", "page", "a1", { fills: [{ type: "solid", color: "#000000", opacity: 0.5 }] });
  const tv = node("tv", "text", "v", "a0");
  const ix2 = indexOf([page, veil, tv]);
  assert.equal(backgroundBehind(ix2, "tv").color, "#808080");

  const sticky = defaultNode("sticky", { id: "s", parentId: "page", index: "a2" });
  const ix3 = indexOf([page, sticky]);
  assert.equal(backgroundBehind(ix3, "s").color.toLowerCase(), "#ffe27a");

  const grad = node("g", "frame", "page", "a3", {
    fills: [{ type: "linear", stops: [{ offset: 0, color: "#ff0000" }], angle: 180 }],
  });
  const tg = node("tg", "text", "g", "a0");
  const ix4 = indexOf([page, grad, tg]);
  assert.deepEqual(backgroundBehind(ix4, "tg"), { color: "#ffffff", nonSolid: true });
});

test("патч цвета — один шаг undo, годный цвет не меняется", () => {
  const page = node("page", "page", null, "a0");
  const frame = node("f", "frame", "page", "a0", { fills: [{ type: "solid", color: "#ffffff" }] });
  const weak = node("w", "text", "f", "a0", {
    text: "слабо",
    style: { ...defaultNode("text").style!, color: "#777777", fontSize: 16, fontWeight: 400 },
  });
  const strong = node("s", "text", "f", "a1", {
    text: "норм",
    style: { ...defaultNode("text").style!, color: "#000000" },
  });
  const ix = indexOf([page, frame, weak, strong]);
  const patches = passingColorPatches(ix, ["f"], "AA");
  assert.equal(patches.s, undefined);
  assert.ok(patches.w);
  assert.equal(patches.w.style.fontFamily, "DejaVu Sans");
  assert.ok((contrastRatio(patches.w.style.color, "#ffffff") ?? 0) >= 4.5);

  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const box = defaultNode("frame", { parentId: pageId, fills: [{ type: "solid", color: "#ffffff" }] });
  const label = defaultNode("text", {
    parentId: box.id,
    text: "было",
    style: { ...defaultNode("text").style!, color: "#777777", fontSize: 16, fontWeight: 400 },
  });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 1);
    box.index = idx[0];
    box.parentId = pageId;
    insertNodes(doc, [box], LOCAL_ORIGIN);
  });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), box.id), null, 1);
    label.index = idx[0];
    label.parentId = box.id;
    insertNodes(doc, [label], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const before = um.undoStack.length;
  const next = passingColorPatches(freshIndex(doc), [box.id], "AAA");
  commitUpdate(doc, next, () => um.stopCapturing());
  assert.equal(um.undoStack.length, before + 1);
  assert.equal(docToSnapshot(doc).nodes[label.id].style?.color, next[label.id].style.color);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes[label.id].style?.color, "#777777");
  assert.equal(docToSnapshot(doc).nodes[label.id].text, "было");
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[label.id].style?.color, next[label.id].style.color);
});
