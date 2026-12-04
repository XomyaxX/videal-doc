import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { LOCAL_ORIGIN, defaultNode, docToSnapshot, initDesignDoc, insertNodes, nodesMap, updateNodes } from "@/lib/canvas-ydoc";
import { recentIds, textRefitPatches, touchedNodeIds } from "./text-refit";

const measure = (n: { text?: string }) => ({ w: (n.text ?? "").length * 10, h: 20 * Math.max(1, Math.ceil(((n.text ?? "").length * 10) / 200)) });

test("QA P2-12: рамка текста догоняет содержимое, fixed и другие типы не трогаем", () => {
  const a = defaultNode("text", { id: "a", text: "Lorem ipsum dolor sit amet", w: 40, h: 20, textAutoResize: "width" });
  const b = defaultNode("text", { id: "b", text: "Lorem ipsum dolor sit amet", w: 200, h: 20, textAutoResize: "height" });
  const c = defaultNode("text", { id: "c", text: "Lorem ipsum dolor sit amet", w: 40, h: 20, textAutoResize: "fixed" });
  const d = defaultNode("rect", { id: "d", w: 1, h: 1 });
  const ok = defaultNode("text", { id: "ok", text: "abc", w: 30, h: 20, textAutoResize: "width" });
  const p = textRefitPatches([a, b, c, d, ok], measure as never);
  assert.deepEqual(p, { a: { w: 260, h: 40 }, b: { h: 40 } });
});

test("правка плагином видна observeDeep как id узла; вставка — как ключ карты", () => {
  const doc = new Y.Doc();
  const page = initDesignDoc(doc);
  const seen: string[][] = [];
  nodesMap(doc).observeDeep((events) => seen.push(touchedNodeIds(events as never)));
  insertNodes(doc, [defaultNode("text", { id: "t1", parentId: page, index: "a0", text: "x" })], LOCAL_ORIGIN);
  updateNodes(doc, { t1: { text: "Рыба текст" } }, LOCAL_ORIGIN);
  updateNodes(doc, { t1: { style: { ...docToSnapshot(doc).nodes.t1.style, fontFamily: "Manrope" } } as never }, LOCAL_ORIGIN);
  assert.ok(seen[0].includes("t1"));
  assert.deepEqual(seen[1], ["t1"]);
  assert.deepEqual(seen[2], ["t1"]);
});

test("после загрузки шрифта перемеряем только недавние правки", () => {
  const m = new Map([["old", 0], ["new", 9000]]);
  assert.deepEqual(recentIds(m, 20000), ["new"]);
  assert.equal(m.has("old"), false);
});
