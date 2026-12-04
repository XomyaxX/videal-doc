import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEXT_STYLE, defaultNode } from "../../canvas-ydoc";
import { patchesForCommon, primaryFill } from "./mixed";
import { displayedFills, paintColor, textFillPatch } from "./text-paint";

test("старый текст без fills показывает style.color и не получает поле, пока его не правят", () => {
  const n = defaultNode("text", { id: "t", style: { ...DEFAULT_TEXT_STYLE, color: "#00ff00" } });
  const shown = displayedFills(n);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].type, "solid");
  assert.equal(shown[0].type === "solid" ? shown[0].color : "", "#00ff00");
  assert.deepEqual(n.fills, []);
  assert.equal(primaryFill(n), "#00FF00");
  assert.deepEqual(displayedFills({ ...n, style: { ...DEFAULT_TEXT_STYLE, color: "" } }), []);
});

test("правка заливки пишет fills и тот же цвет в style.color", () => {
  const n = defaultNode("text", { id: "t", style: { ...DEFAULT_TEXT_STYLE, color: "#111111" } });
  const solid = textFillPatch(n, [{ type: "solid", color: "#abcdef", opacity: 0.5 }]);
  assert.equal(solid.style?.color, "#abcdef");
  assert.equal(solid.fills?.[0] && (solid.fills[0] as { color: string }).color, "#abcdef");
  const gradient = textFillPatch(n, [
    { type: "linear", angle: 90, stops: [{ offset: 0, color: "#112233" }, { offset: 1, color: "#FFFFFF" }] },
  ]);
  assert.equal(gradient.style?.color, "#112233");
  const cleared = textFillPatch(n, []);
  assert.deepEqual(cleared.fills, []);
  assert.equal(cleared.style?.color, "");
  assert.deepEqual(displayedFills({ ...n, ...cleared }), []);
  assert.equal(paintColor([{ type: "solid", color: "#010101", visible: false }]), null);
});

test("у текста с fills цвет и обводка правятся, стиль цвета не отстаёт", () => {
  const n = defaultNode("text", {
    id: "t",
    style: { ...DEFAULT_TEXT_STYLE, color: "#111111" },
    fills: [{ type: "solid", color: "#111111" }],
  });
  const fill = patchesForCommon([n], "fill", "#aa00ff");
  assert.equal(fill.t.style && (fill.t.style as { color: string }).color, "#AA00FF");
  assert.equal((fill.t.fills as { color: string }[])[0].color, "#AA00FF");
  const stroke = patchesForCommon([defaultNode("text", { id: "t" })], "strokeWidth", 2);
  const s = (stroke.t.strokes as { width: number; align: string }[])[0];
  assert.equal(s.width, 2);
  assert.equal(s.align, "center");
});
