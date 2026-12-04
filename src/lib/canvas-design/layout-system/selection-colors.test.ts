import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEXT_STYLE, defaultNode, type NodeData } from "../../canvas-ydoc";
import { patchesForSelectionColor, selectionColors } from "./selection-colors";

function rect(id: string, partial: Partial<NodeData> = {}) {
  return defaultNode("rect", { id, parentId: "page", index: id, ...partial });
}

test("одинаковый цвет в заливке, обводке и тексте — одна строка, регистр не важен", () => {
  const a = rect("a", { fills: [{ type: "solid", color: "#ff0000", opacity: 0.5 }], strokes: [{ color: "#00ff00", width: 1, align: "inside" }] });
  const b = rect("b", { fills: [{ type: "solid", color: "#FF0000" }] });
  const text = defaultNode("text", { id: "t", parentId: "p", style: { ...DEFAULT_TEXT_STYLE, color: "#ff0000" } });
  const hidden = rect("h", { fills: [{ type: "solid", color: "#123456", visible: false }] });
  const rows = selectionColors([a, b, text, hidden, defaultNode("page", { id: "p" })]);
  assert.deepEqual(rows, [
    { color: "#FF0000", count: 3 },
    { color: "#00FF00", count: 1 },
  ]);
});

test("правка цвета меняет только его вхождения и сохраняет прозрачность", () => {
  const a = rect("a", {
    fills: [
      { type: "solid", color: "#ff0000", opacity: 0.4 },
      { type: "linear", angle: 0, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#FFFFFF" }] },
    ],
    strokes: [{ color: "#00ff00", width: 2, align: "center" }],
  });
  const text = defaultNode("text", {
    id: "t",
    parentId: "p",
    style: { ...DEFAULT_TEXT_STYLE, color: "#111111" },
    fills: [{ type: "solid", color: "#ff0000" }],
  });
  const locked = rect("b", { locked: true, fills: [{ type: "solid", color: "#ff0000" }] });
  const patches = patchesForSelectionColor([a, text, locked], "#FF0000", "00aa00");
  assert.equal(patches.b, undefined);
  const fills = patches.a.fills as { type: string; color?: string; opacity?: number; stops?: { color: string }[] }[];
  assert.equal(fills[0].color, "#00AA00");
  assert.equal(fills[0].opacity, 0.4);
  assert.equal(fills[1].stops?.[0].color, "#00AA00");
  assert.equal(fills[1].stops?.[1].color, "#FFFFFF");
  assert.equal((patches.a.strokes as { color: string }[])?.[0], undefined);
  assert.equal((patches.t.fills as { color: string }[])[0].color, "#00AA00");
  assert.equal(patches.t.style && (patches.t.style as { color: string }).color, "#00AA00");
  assert.deepEqual(patchesForSelectionColor([a], "#ff0000", "красный"), {});
  assert.deepEqual(patchesForSelectionColor([a], "#ff0000", "#FF0000"), {});
});

test("текст без fills пишет только style.color, стикер красит и плашку, и надпись", () => {
  const text = defaultNode("text", { id: "t", parentId: "p", style: { ...DEFAULT_TEXT_STYLE, color: "#abcdef" } });
  const sticky = defaultNode("sticky", { id: "s", parentId: "p", style: { ...DEFAULT_TEXT_STYLE, color: "#abcdef" } });
  const rows = selectionColors([text, sticky]);
  assert.equal(rows.find((r) => r.color === "#ABCDEF")?.count, 2);
  assert.equal(rows.find((r) => r.color === "#FFE27A")?.count, 1);
  const patches = patchesForSelectionColor([text, sticky], "#abcdef", "#010101");
  assert.equal(patches.t.fills, undefined);
  assert.equal(patches.t.style && (patches.t.style as { color: string }).color, "#010101");
  assert.equal((patches.s.fills as { color: string }[])?.[0], undefined);
  assert.equal(patches.s.style && (patches.s.style as { color: string }).color, "#010101");
});
