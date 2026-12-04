import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { converter } from "culori";
import {
  buildIndex,
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  newUndoManager,
  type NodeData,
  type NodeType,
} from "../../canvas-ydoc";
import { appendIndexes, commitInsert, freshIndex } from "./api";
import { harmony, normalizeHex, parsePaletteSets, quantizePalette, rememberSet, selectionColor, swatchNodes } from "./palette";

const toHsl = converter("hsl");

function hue(hex: string): number {
  const c = toHsl(hex);
  return Number(c?.h ?? 0);
}

function light(hex: string): number {
  return Number(toHsl(hex)?.l ?? 0);
}

function hueDelta(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

test("гармонии: шаг оттенка аналога, комплемента и триады, монохром по светлоте", () => {
  assert.equal(normalizeHex("#F00"), "#ff0000");
  const analog = harmony("#ff0000", "analog");
  assert.equal(analog.length, 5);
  assert.ok(hueDelta(hue(analog[2]), 0) < 1);
  for (let i = 1; i < analog.length; i++) {
    assert.ok(Math.abs(hueDelta(hue(analog[i]), hue(analog[i - 1])) - 15) < 1.5);
  }

  const complement = harmony("#ff0000", "complement");
  assert.equal(complement.length, 2);
  assert.equal(complement[0], "#ff0000");
  assert.ok(hueDelta(hue(complement[1]), 180) < 1);
  assert.equal(complement[1], "#00ffff");

  const triad = harmony("#ff0000", "triad");
  assert.deepEqual(triad, ["#ff0000", "#00ff00", "#0000ff"]);

  const mono = harmony("#336699", "mono");
  assert.equal(mono.length, 5);
  const hues = mono.map(hue);
  for (const h of hues) assert.ok(hueDelta(h, hues[0]) < 1);
  const lights = mono.map(light);
  for (let i = 1; i < lights.length; i++) assert.ok(lights[i] > lights[i - 1]);

  assert.deepEqual(harmony("не-цвет", "triad"), []);
  assert.equal(harmony("#ff0000", "analog")[2], analog[2]);
});

test("квантование: частый цвет первый, прозрачный пиксель не считается", () => {
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];
  const ghost = [0, 255, 0, 0];
  const data = [...red, ...red, ...red, ...blue, ...ghost];
  assert.deepEqual(quantizePalette(data, 2), ["#ff0000", "#0000ff"]);
  assert.deepEqual(quantizePalette([255, 255, 255, 255, 255, 255, 255, 255], 5), ["#ffffff"]);
  assert.deepEqual(quantizePalette([0, 255, 0, 10], 3), []);
  assert.deepEqual(quantizePalette(data, 2), ["#ff0000", "#0000ff"]);
});

test("цвет выделения и набор в localStorage", () => {
  const page = node("page", "page", null, "a0");
  const frame = node("f", "frame", "page", "a0", { fills: [{ type: "solid", color: "#112233" }] });
  const text = node("t", "text", "f", "a0", { style: { ...defaultNode("text").style!, color: "#abcdef" } });
  const ix = buildIndex(Object.fromEntries([page, frame, text].map((n) => [n.id, n])));
  assert.equal(selectionColor(ix, ["f"]), "#112233");
  assert.equal(selectionColor(ix, ["t"]), "#abcdef");
  assert.equal(selectionColor(ix, []), null);

  const saved = rememberSet([], { name: "  Вечер ", colors: ["#AABBCC", "#112233"] });
  assert.deepEqual(saved, [{ name: "Вечер", colors: ["#aabbcc", "#112233"] }]);
  const again = rememberSet(saved, { name: "Другое", colors: ["#aabbcc", "#112233"] });
  assert.equal(again.length, 1);
  assert.equal(again[0].name, "Другое");
  assert.deepEqual(parsePaletteSets(JSON.stringify(again)), again);
  assert.deepEqual(parsePaletteSets("не json"), []);
});

test("образцы вставляются одним шагом undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const colors = harmony("#336699", "triad");
  const indexes = appendIndexes(doc, pageId, colors.length);
  const nodes = swatchNodes(colors, pageId, { x: 12, y: 24 }, indexes);
  assert.equal(nodes.length, 3);
  assert.equal(nodes[1].x, 60);
  const fill = nodes[0].fills[0];
  assert.equal(fill.type === "solid" ? fill.color : "", colors[0]);
  commitInsert(doc, nodes, () => um.stopCapturing());
  assert.equal(um.undoStack.length, 1);
  assert.equal(docToSnapshot(doc).nodes[nodes[2].id].name, "Образец 3");
  um.undo();
  assert.equal(freshIndex(doc).byId[nodes[0].id], undefined);
  um.redo();
  const back = docToSnapshot(doc).nodes[nodes[0].id].fills[0];
  assert.equal(back.type === "solid" ? back.color : "", colors[0]);
});
