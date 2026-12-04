import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager } from "@/lib/canvas-ydoc";
import { applyOutline, outlineOf } from "./outline";

function node(doc: Y.Doc, id: string) {
  return buildIndex(docToSnapshot(doc).nodes).byId[id];
}

test("прямоугольник: лента шире фигуры на половину штриха и с дыркой", () => {
  const rect = defaultNode("rect", {
    id: "r",
    parentId: "p",
    x: 10,
    y: 20,
    w: 100,
    h: 40,
    strokes: [{ color: "#112233", width: 10, align: "center" }],
  });
  const g = outlineOf(rect);
  assert.ok(g);
  assert.equal(g!.fill, "#112233");
  assert.ok(Math.abs(g!.x - -5) < 0.2, String(g!.x));
  assert.ok(Math.abs(g!.y - -5) < 0.2, String(g!.y));
  assert.ok(Math.abs(g!.w - 110) < 0.5, String(g!.w));
  assert.ok(Math.abs(g!.h - 50) < 0.5, String(g!.h));
  assert.ok((g!.d.match(/Z/g) || []).length >= 2);
});

test("без штриха контура нет", () => {
  assert.equal(outlineOf(defaultNode("rect", { id: "r", parentId: "p", w: 20, h: 10 })), null);
});

test("линия становится лентой и исчезает, один шаг отмены", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const line = defaultNode("line", {
    id: "ln",
    parentId: pageId,
    index: "a0",
    x: 0,
    y: 30,
    w: 100,
    h: 0,
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    strokes: [{ color: "#111111", width: 4, align: "center" }],
    fills: [],
  });
  insertNodes(doc, [line]);
  um.stopCapturing();
  const ids = applyOutline(doc, ["ln"]);
  assert.ok(ids && ids.length === 1);
  assert.equal(node(doc, "ln"), undefined);
  const v = node(doc, ids![0]);
  assert.equal(v.type, "vector");
  assert.equal(v.name, "Линия");
  assert.ok(Math.abs(v.h - 4) < 0.2, String(v.h));
  assert.ok(Math.abs(v.w - 100) < 0.5, String(v.w));
  assert.ok(Math.abs(v.y - 28) < 0.2, String(v.y));
  um.undo();
  assert.equal(node(doc, "ln")?.type, "line");
  assert.equal(node(doc, ids![0]), undefined);
});

test("стрелка: наконечник входит в контур и выше голой ленты", () => {
  const stroke = [{ color: "#111111", width: 2, align: "center" as const }];
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];
  const bare = outlineOf(defaultNode("line", { id: "ln", parentId: "p", w: 100, h: 0, points, strokes: stroke }));
  const arrow = outlineOf(defaultNode("arrow", { id: "ar", parentId: "p", w: 100, h: 0, points, strokes: stroke }));
  const tri = outlineOf(
    defaultNode("arrow", { id: "tr", parentId: "p", w: 100, h: 0, points, strokes: stroke, endHead: "triangle", startHead: "none" }),
  );
  assert.ok(bare && arrow && tri);
  assert.ok(bare!.h < 3, String(bare!.h));
  assert.ok(arrow!.h > bare!.h + 2, `${arrow!.h} vs ${bare!.h}`);
  assert.ok(tri!.h > 5, String(tri!.h));
  assert.ok(arrow!.w > 90 && tri!.w > 90);
});

test("заливка остаётся, штрих снимается, обводка лежит сверху", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const rect = defaultNode("rect", {
    id: "r",
    parentId: pageId,
    index: "a0",
    x: 10,
    y: 20,
    w: 100,
    h: 40,
    strokes: [{ color: "#ff0000", width: 10, align: "center" }],
  });
  insertNodes(doc, [rect]);
  const ids = applyOutline(doc, ["r"]);
  assert.ok(ids);
  const src = node(doc, "r");
  assert.equal(src.strokes.length, 0);
  assert.ok(src.fills.length > 0);
  const v = node(doc, ids![0]);
  assert.equal(v.name, "Обводка");
  assert.ok(v.index > src.index);
  assert.ok(Math.abs(v.x - 5) < 0.3, String(v.x));
  assert.ok(Math.abs(v.y - 15) < 0.3, String(v.y));
});
