import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode } from "../../canvas-ydoc";
import { DEFAULT_PEN_STYLE, PEN_WIDTH_MAX, PEN_WIDTH_MIN, backgroundAt, clampPenWidth, isDarkColor, parsePenStyle, parsePenWidthInput, resolvePenStroke } from "./pen-style";

test("перо п.5: по умолчанию толщина 2 и цвет «авто»", () => {
  assert.deepEqual(DEFAULT_PEN_STYLE, { color: "auto", width: 2 });
});

test("P2-04: толщина — любое целое 1..16; дробное округляется, вне диапазона прижимается", () => {
  assert.equal(PEN_WIDTH_MIN, 1);
  assert.equal(PEN_WIDTH_MAX, 16);
  for (let w = 1; w <= 16; w++) assert.equal(clampPenWidth(w), w);
  assert.equal(clampPenWidth(3.6), 4);
  assert.equal(clampPenWidth(0), 1);
  assert.equal(clampPenWidth(99), 16);
  assert.equal(clampPenWidth(Number.NaN), 2);
  assert.deepEqual(parsePenStyle('{"color":"auto","width":5}'), { color: "auto", width: 5 });
  assert.deepEqual(parsePenStyle('{"color":"#FF3B30","width":13}'), { color: "#FF3B30", width: 13 });
});

test("перо п.5: тёмный/светлый фон", () => {
  assert.equal(isDarkColor("#111111"), true);
  assert.equal(isDarkColor("#1E1E2E"), true);
  assert.equal(isDarkColor("#F1F1F3"), false);
  assert.equal(isDarkColor("#FFFFFF"), false);
  assert.equal(isDarkColor("not-a-color"), false);
});

test("перо п.5: «авто» — светлая обводка на тёмном фрейме, тёмная на светлом; явный цвет — как выбран", () => {
  assert.deepEqual(resolvePenStroke({ color: "auto", width: 4 }, "#101010"), { color: "#FFFFFF", width: 4 });
  assert.deepEqual(resolvePenStroke({ color: "auto", width: 2 }, "#F1F1F3"), { color: "#111111", width: 2 });
  assert.deepEqual(resolvePenStroke({ color: "#FF3B30", width: 8 }, "#101010"), { color: "#FF3B30", width: 8 });
});

test("перо п.5: фон под точкой — первая сплошная заливка вверх по фреймам, иначе фон страницы или темы", () => {
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const dark = defaultNode("frame", { id: "dark", parentId: "page", index: "a0", x: 0, y: 0, w: 500, h: 500, fills: [{ type: "solid", color: "#141414" }] });
  const clear = defaultNode("frame", { id: "clear", parentId: "dark", index: "a0", x: 0, y: 0, w: 100, h: 100, fills: [] });
  const ix = buildIndex({ page, dark, clear });
  assert.equal(backgroundAt({ ix, containerId: "clear", themeBg: "#F1F1F3" }), "#141414");
  assert.equal(backgroundAt({ ix, containerId: "page", themeBg: "#F1F1F3" }), "#F1F1F3");
  const darkPage = defaultNode("page", { id: "p2", index: "a1", w: 10, h: 10, fills: [{ type: "solid", color: "#000000" }] });
  assert.equal(backgroundAt({ ix: buildIndex({ p2: darkPage }), containerId: "p2", themeBg: "#F1F1F3" }), "#000000");
});

test("перо п.5: сохранённый стиль разбирается безопасно", () => {
  assert.deepEqual(parsePenStyle('{"color":"#00FF00","width":8}'), { color: "#00FF00", width: 8 });
  assert.deepEqual(parsePenStyle('{"color":"javascript:1","width":5}'), DEFAULT_PEN_STYLE);
  assert.deepEqual(parsePenStyle('{"color":"#00FF00","width":999}'), DEFAULT_PEN_STYLE);
  assert.deepEqual(parsePenStyle("мусор"), DEFAULT_PEN_STYLE);
  assert.deepEqual(parsePenStyle(null), DEFAULT_PEN_STYLE);
});

test("п.7: стиль переживает перезагрузку — «авто» и явный цвет пишутся и читаются из хранилища", async () => {
  const mem = new Map<string, string>();
  const g = globalThis as { localStorage?: Pick<Storage, "getItem" | "setItem"> };
  g.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)) };
  const m1 = await import(new URL("./pen-style.ts", import.meta.url).href + "?reload=1");
  m1.setPenStyle({ color: "#FF3B30", width: 6 });
  m1.setPenStyle({ color: "auto", width: 6 });
  const m2 = await import(new URL("./pen-style.ts", import.meta.url).href + "?reload=2"); // «перезагрузка»: новый модуль, то же хранилище
  assert.deepEqual(m2.getPenStyle(), { color: "auto", width: 6 });
  m2.setPenStyle({ color: "#0A84FF", width: 11 });
  const m3 = await import(new URL("./pen-style.ts", import.meta.url).href + "?reload=3");
  assert.deepEqual(m3.getPenStyle(), { color: "#0A84FF", width: 11 });
  delete g.localStorage;
});

test("B2: толщина из поля разбирается целиком, после ввода, а не по символу", () => {
  assert.equal(parsePenWidthInput("05", 4), 5);
  assert.equal(parsePenWidthInput("-3", 4), 1);
  assert.equal(parsePenWidthInput("2,5", 4), 3);
  assert.equal(parsePenWidthInput("2.4", 4), 2);
  assert.equal(parsePenWidthInput(" 7 ", 4), 7);
  assert.equal(parsePenWidthInput("17", 4), 16);
  assert.equal(parsePenWidthInput("0", 4), 1);
  assert.equal(parsePenWidthInput("16", 4), 16);
});

test("B2: пустое и мусор — остаётся прежнее значение", () => {
  for (const raw of ["", "  ", "-", ",", "abc", "5px", "1e3x", "Infinity"]) assert.equal(parsePenWidthInput(raw, 9), 9, JSON.stringify(raw));
});
