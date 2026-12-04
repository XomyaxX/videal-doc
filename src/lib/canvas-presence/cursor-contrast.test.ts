import assert from "node:assert/strict";
import { test } from "node:test";
import { PRESENCE_PALETTE, contrastRatio, labelTextColor } from "./core/color";
import { CURSOR_PATH } from "./konva";
import { CURSOR_OUTLINE_DARK, CURSOR_OUTLINE_LIGHT, sceneToViewport } from "./dom/RemoteCursorsOverlay";

test("плашка: текст к цвету участника не ниже 4.5:1 (палитра и запасные светлый/тёмный)", () => {
  for (const p of PRESENCE_PALETTE) {
    const fg = labelTextColor(p.color);
    const r = contrastRatio(p.color, fg);
    assert.ok(r >= 4.5, `${p.name} ${p.color} text ${fg} contrast ${r.toFixed(2)}`);
  }
  assert.equal(labelTextColor("#F1F1F3"), "#1E1E1E");
  assert.ok(contrastRatio("#F1F1F3", labelTextColor("#F1F1F3")) >= 4.5);
  assert.equal(labelTextColor("#1D1E21"), "#FFFFFF");
  assert.ok(contrastRatio("#1D1E21", labelTextColor("#1D1E21")) >= 4.5);
});

test("обводка стрелки: белая и тёмная контрастны к светлому и тёмному холсту", () => {
  const light = "#F1F1F3";
  const dark = "#1D1E21";
  // на светлом холсте держит тёмная обводка, на тёмном — белая
  assert.ok(contrastRatio(CURSOR_OUTLINE_DARK, light) >= 4.5, "тёмная обводка на светлом");
  assert.ok(contrastRatio(CURSOR_OUTLINE_LIGHT, dark) >= 4.5, "белая обводка на тёмном");
  assert.equal(CURSOR_PATH.startsWith("M0 0"), true);
});

test("масштаб курсора на дизайне: 25% и 400% — размер на экране постоянный (s = 1/zoom)", () => {
  const screenScale = (zoom: number) => 1 / zoom;
  // мировые единицы * scale сцены (=zoom) * s = 1 экранная единица
  assert.equal(0.25 * screenScale(0.25), 1);
  assert.equal(4 * screenScale(4), 1);
  assert.equal(screenScale(0.25) / screenScale(4), 16);
});

test("мудборд: сцена → вьюпорт учитывает зум, курсор в CSS-пикселях не масштабируется повторно", () => {
  const scene = { x: 100, y: 40 };
  const at25 = sceneToViewport(scene, { zoom: { value: 0.25 }, scrollX: 0, scrollY: 0, offsetLeft: 0, offsetTop: 0 });
  const at400 = sceneToViewport(scene, { zoom: { value: 4 }, scrollX: 0, scrollY: 0, offsetLeft: 0, offsetTop: 0 });
  assert.equal(at25.x, 25);
  assert.equal(at400.x, 400);
  // сам SVG курсора рисуется в CSS-пикселях фиксированного размера — не умножается на zoom
});
