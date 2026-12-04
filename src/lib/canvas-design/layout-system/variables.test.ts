import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEXT_STYLE, defaultNode } from "../../canvas-ydoc";
import { applyBindings, type DesignLibrary, type DesignVariable } from "./styles";
import { renameVariable, setVariableMode } from "./variables";

const color: DesignVariable = { id: "v1", name: "Фон", kind: "color", light: "#FFFFFF", dark: "#111111" };
const num: DesignVariable = { id: "v2", name: "Толщина", kind: "number", light: 2, dark: 8 };
const lib: DesignLibrary = { mode: "light", styles: [], variables: [color, num] };

test("светлое и тёмное значения правятся, мусор не пишется", () => {
  assert.equal(setVariableMode(color, "dark", "abcdef")?.dark, "#ABCDEF");
  assert.equal(setVariableMode(color, "light", "красный"), null);
  assert.equal(setVariableMode(num, "light", 900)?.light, 500);
  assert.equal(setVariableMode(num, "dark", -3)?.dark, 0);
  assert.equal(setVariableMode(num, "dark", "1,5")?.dark, 1.5);
  assert.equal(setVariableMode(num, "light", "нет"), null);
  assert.equal(renameVariable(color, "  Фон страницы ")?.name, "Фон страницы");
  assert.equal(renameVariable(color, "  "), null);
});

test("цвет обводки, толщина и цвет текста зависят от режима", () => {
  const rect = defaultNode("rect", {
    id: "a",
    variables: { fill: "v1", stroke: "v1", strokeWidth: "v2" },
    fills: [{ type: "solid", color: "#ABCDEF" }],
    strokes: [{ color: "#000000", width: 1, align: "inside", sides: { top: 1, right: 1, bottom: 1, left: 1 } }],
  });
  const text = defaultNode("text", {
    id: "t",
    variables: { textColor: "v1" },
    style: { ...DEFAULT_TEXT_STYLE, color: "#222222" },
  });
  const darkLib: DesignLibrary = { ...lib, mode: "dark", variables: [setVariableMode(color, "dark", "#010101")!, num] };
  const dark = applyBindings({ a: rect, t: text }, darkLib);
  assert.equal((dark.a.fills?.[0] as { color: string }).color, "#010101");
  assert.equal(dark.a.strokes?.[0].color, "#010101");
  assert.equal(dark.a.strokes?.[0].width, 8);
  assert.deepEqual(dark.a.strokes?.[0].sides, { top: 8, right: 8, bottom: 8, left: 8 });
  assert.equal(dark.t.style?.color, "#010101");
  const light = applyBindings({ a: rect }, lib);
  assert.equal(light.a.strokes?.[0].color, "#FFFFFF");
  assert.equal(light.a.strokes?.[0].width, 2);
  assert.equal(applyBindings({ g: defaultNode("group", { id: "g", variables: { stroke: "v1" } }) }, lib).g, undefined);
});
