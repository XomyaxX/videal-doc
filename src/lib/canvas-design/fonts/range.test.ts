import assert from "node:assert/strict";
import { test } from "node:test";
import * as Y from "yjs";
import {
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  insertNodes,
  newUndoManager,
  nodesMap,
  type NodeData,
} from "@/lib/canvas-ydoc";
import { assignTextWithUnits, expandNodeMetrics } from "./metrics";
import { applyTextStyle, styleOverRange } from "./range";

function docWith(text: string) {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("text", { id: "t", parentId: pageId, text })]);
  return doc;
}

test("частичный диапазон пишет runs и не меняет базовый стиль", () => {
  const doc = docWith("Привет мир");
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyTextStyle(doc, "t", { fontSize: 40 }, { start: 0, end: 6 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.style?.fontSize, 24);
  assert.equal(n.runs?.[0].style.fontSize, 40);
  assert.equal(n.runs?.[0].end, 6);
  assert.equal(um.undoStack.length, 1);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.t.runs, undefined);
  assert.equal(docToSnapshot(doc).nodes.t.style?.fontSize, 24);
});

test("весь текст с runs: база и диапазон одним шагом, verticalAlign не в runs", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { fontWeight: 700 }, { start: 0, end: 3 });
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyTextStyle(doc, "t", { fontSize: 18, verticalAlign: "middle", align: "center" }, { start: 0, end: 6 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.style?.fontSize, 18);
  assert.equal(n.style?.verticalAlign, "middle");
  assert.equal(n.style?.align, "center");
  assert.equal(n.runs?.[0].style.fontSize, 18);
  assert.equal(n.runs?.[0].style.verticalAlign, undefined);
  assert.equal(n.runs?.[0].style.align, undefined);
  assert.equal(um.undoStack.length, 1);
});

test("свёрнутая каретка меняет только базу", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { fontWeight: 700 }, { start: 0, end: 3 });
  applyTextStyle(doc, "t", { fontSize: 48 }, { start: 2, end: 2 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.style?.fontSize, 48);
  assert.notEqual(n.runs?.[0].style.fontSize, 48);
});

test("регистр и подчёркивание фрагмента не переписывают строку и базу", () => {
  const doc = docWith("Привет мир");
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyTextStyle(doc, "t", { textCase: "upper", decoration: "underline" }, { start: 0, end: 6 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.text, "Привет мир");
  assert.equal(n.style?.textCase, undefined);
  assert.equal(n.style?.decoration, undefined);
  assert.equal(n.runs?.[0].style.textCase, "upper");
  assert.equal(n.runs?.[0].style.decoration, "underline");
  assert.equal(n.runs?.[0].end, 6);
  assert.equal(um.undoStack.length, 1);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.t.text, "Привет мир");
  assert.equal(docToSnapshot(doc).nodes.t.runs, undefined);
});

test("капитель ставится на весь слой даже при выделении", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { fontSize: 40 }, { start: 0, end: 3 });
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyTextStyle(doc, "t", { smallCaps: true, textCase: "none" }, { start: 0, end: 3 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.text, "Привет");
  assert.equal(n.style?.smallCaps, true);
  assert.equal(n.style?.textCase, "none");
  assert.equal(n.style?.fontSize, 24);
  assert.ok((n.runs ?? []).every((r) => r.style.textCase === "none"));
  assert.equal(um.undoStack.length, 1);
});

test("список пишется на узел, не в runs", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { listType: "numbered", listSpacing: 4, paragraphIndent: 8 }, { start: 0, end: 2 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.text, "Привет");
  assert.equal(n.style?.listType, "numbered");
  assert.equal(n.style?.listSpacing, 4);
  assert.equal(n.style?.paragraphIndent, 8);
  assert.equal(n.runs, undefined);
});

test("смешанный диапазон и проценты доезжают до экспорта", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { lineHeight: 150, lineHeightUnit: "percent" });
  applyTextStyle(doc, "t", { fontSize: 40 }, { start: 0, end: 3 });
  const snap = docToSnapshot(doc).nodes.t;
  const view = styleOverRange(snap, { start: 0, end: 6 });
  assert.ok(view.mixed.has("fontSize"));
  assert.equal(styleOverRange(snap, null).mixed.has("fontSize"), true);
  const ytext = nodesMap(doc).get("t")?.get("text");
  assert.ok(ytext instanceof Y.Text);
  const raw: Record<string, unknown> = { ...(nodesMap(doc).get("t") as Y.Map<unknown>).toJSON() };
  assignTextWithUnits(raw, (ytext as Y.Text).toDelta());
  const expanded = expandNodeMetrics(raw as unknown as NodeData);
  assert.equal(expanded.style?.lineHeightUnit, undefined);
  assert.equal(expanded.style?.lineHeight, 24 * 1.5);
  const run = expanded.runs?.find((r) => r.style.fontSize === 40);
  assert.equal(run?.style.lineHeight, 60);
});

test("ссылка и фича фрагмента не меняют строку и базу", () => {
  const doc = docWith("Привет мир");
  const um = newUndoManager(doc);
  um.stopCapturing();
  applyTextStyle(doc, "t", { link: "https://a.example", features: { liga: false } }, { start: 0, end: 6 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.text, "Привет мир");
  assert.equal(n.style?.link, undefined);
  assert.equal(n.style?.features, undefined);
  assert.equal(n.runs?.[0].style.link, "https://a.example");
  assert.equal(n.runs?.[0].style.features?.liga, false);
  assert.equal(n.runs?.[0].end, 6);
  assert.equal(um.undoStack.length, 1);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes.t.runs, undefined);
  applyTextStyle(doc, "t", { link: "javascript:alert(1)" }, { start: 0, end: 4 });
  const bad = docToSnapshot(doc).nodes.t;
  assert.equal(bad.text, "Привет мир");
  assert.equal(bad.style?.link, undefined);
  assert.equal(bad.runs, undefined);
});

test("перенос и оси пишутся на узел, не в runs", () => {
  const doc = docWith("Привет");
  applyTextStyle(doc, "t", { wrapMode: "balance", hangingQuotes: true, verticalTrim: true, variation: { wght: 500 } }, { start: 0, end: 2 });
  const n = docToSnapshot(doc).nodes.t;
  assert.equal(n.text, "Привет");
  assert.equal(n.style?.wrapMode, "balance");
  assert.equal(n.style?.hangingQuotes, true);
  assert.equal(n.style?.verticalTrim, true);
  assert.equal(n.style?.variation?.wght, 500);
  assert.equal(n.runs, undefined);
});
