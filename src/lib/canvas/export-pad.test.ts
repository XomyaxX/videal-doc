import { test } from "node:test";
import assert from "node:assert/strict";
import { exportPadFor } from "./export-pad";

const shadow = [{ type: "drop-shadow", x: 20, y: 20, blur: 4, spread: 0, color: "#000000", opacity: 0.9 }];
const nodes = {
  p1: { type: "page", parentId: null },
  p2: { type: "page", parentId: null },
  r1: { type: "rect", parentId: "p1", effects: shadow },
  f1: { type: "frame", parentId: "p1" },
  c1: { type: "rect", parentId: "f1", effects: [{ type: "layer-blur", blur: 10 }] },
  r2: { type: "rect", parentId: "p2" },
};

test("QA P2-14: экспорт объекта с тенью получает поля под тень", () => {
  assert.ok(exportPadFor(nodes, { nodeIds: ["r1"] }) >= 24);
  assert.ok(exportPadFor(nodes, { rootId: "p1" }) >= 24);
});

test("экспорт без эффектов — без полей (размер прежний)", () => {
  assert.equal(exportPadFor(nodes, { rootId: "p2" }), 0);
  assert.equal(exportPadFor(nodes, { nodeIds: ["r2"] }), 0);
});

test("размытие ребёнка фрейма учитывается", () => {
  assert.ok(exportPadFor(nodes, { rootId: "f1" }) >= 10);
});

test("QA P2-14: шрифты SVG берутся только с выгружаемых узлов", async () => {
  const { exportSubset } = await import("./export-pad");
  const doc = {
    p1: { type: "page", parentId: null },
    t1: { type: "text", parentId: "p1", text: "Golos", style: { fontFamily: "Golos Text" } },
    p2: { type: "page", parentId: null },
    r2: { type: "rect", parentId: "p2" },
    f2: { type: "frame", parentId: "p2" },
    t2: { type: "text", parentId: "f2", text: "Внутри", style: { fontFamily: "Inter" } },
  };
  assert.deepEqual(Object.keys(exportSubset(doc, { nodeIds: ["r2"] })), ["r2"]);
  assert.deepEqual(Object.keys(exportSubset(doc, { rootId: "p2" })).sort(), ["f2", "r2", "t2"]);
  const { collectUsedFaces } = await import("@/lib/canvas-design/fonts/collect");
  assert.deepEqual(collectUsedFaces(exportSubset(doc, { nodeIds: ["r2"] })), []);
  assert.equal(collectUsedFaces(exportSubset(doc, { rootId: "p2" }))[0].family, "Inter");
});
