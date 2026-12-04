// Волна 6, п.54: тёмное поле дизайна — токены, контраст, безопасный вариант для старых документов.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildIndex, defaultNode, type NodeData } from "../../canvas-ydoc";
import { isDarkColor } from "../layers-vector/pen-style";
import { pageBackgroundColor } from "../layout-system/page-background";
import {
  CONTRAST_INK_ON_DARK, FIELD_DARK, FIELD_LIGHT, contrastDefaults, contrastInk, fieldBackground, hasDarkInkOnBareField, lightField, parseFieldPref,
} from "./design-field";

const css = fs.readFileSync("src/app/(office)/canvas/[id]/canvas.css", "utf8");
const lum = (hex: string) => {
  const ch = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tokenIn = (block: RegExp) => (block.exec(css)?.[1] ?? "").toLowerCase();

test("токены --cv-design-field в CSS совпадают с константами", () => {
  assert.equal(tokenIn(/--cv-design-field: (#[0-9a-f]{6});[\s\S]*?--cv-bg-input: var/i), FIELD_LIGHT.toLowerCase());
  assert.equal(tokenIn(/--cv-bg-canvas: #1d1e21;\s*--cv-design-field: (#[0-9a-f]{6});/i), FIELD_DARK.toLowerCase());
  assert.match(css, /html\[data-cv-field="light"\] \.cv-root \{\s*--cv-design-field: #f1f1f3;/i);
});

test("поле: светлое по умолчанию, тёмное только в тёмной теме без «Светлого поля»", () => {
  assert.equal(fieldBackground(false, "auto"), FIELD_LIGHT);
  assert.equal(fieldBackground(true, "auto"), FIELD_DARK);
  assert.equal(fieldBackground(true, "light"), FIELD_LIGHT);
  assert.equal(parseFieldPref(null), "auto");
  assert.equal(parseFieldPref("мусор"), "auto");
  assert.equal(parseFieldPref("light"), "light");
});

test("контраст: светлый текст на тёмном поле ≥ 4.5, #111 на светлом ≥ 4.5; DEFAULT_PAGE_BG не менялся", () => {
  assert.ok(contrast(CONTRAST_INK_ON_DARK, FIELD_DARK) >= 4.5);
  assert.ok(contrast("#111111", FIELD_LIGHT) >= 4.5);
  assert.ok(isDarkColor(FIELD_DARK) && !isDarkColor(FIELD_LIGHT));
  const host = fs.readFileSync("src/app/(office)/canvas/[id]/design/DesignHost.tsx", "utf8");
  assert.match(host, /const DEFAULT_PAGE_BG = "#F1F1F3";/);
});

test("contrastInk и contrastDefaults: на светлом пусто, на тёмном — светлые текст/линия/стрелка", () => {
  assert.equal(contrastInk("#FFFFFF"), null);
  assert.equal(contrastInk(FIELD_DARK), CONTRAST_INK_ON_DARK);
  const page = defaultNode("page", { id: "page", index: "a0" });
  const frame = defaultNode("frame", { id: "f", parentId: "page", index: "a1", w: 100, h: 100 });
  const dark = defaultNode("frame", { id: "d", parentId: "page", index: "a2", fills: [{ type: "solid", color: "#202020" }] });
  const ix = buildIndex({ page, f: frame, d: dark });
  assert.deepEqual(contrastDefaults("text", ix, "page", FIELD_LIGHT), {});
  assert.equal(contrastDefaults("text", ix, "page", FIELD_DARK).style?.color, CONTRAST_INK_ON_DARK);
  assert.equal(contrastDefaults("text", ix, "f", FIELD_DARK).style, undefined); // белый фрейм: стандартный #111
  assert.equal(contrastDefaults("text", ix, "d", FIELD_LIGHT).style?.color, CONTRAST_INK_ON_DARK); // тёмная заливка
  assert.equal(contrastDefaults("arrow", ix, "page", FIELD_DARK).strokes?.[0].color, CONTRAST_INK_ON_DARK);
  assert.deepEqual(contrastDefaults("rect", ix, "page", FIELD_DARK), {});
});

test("пустая страница: текст без своего фона — обязательно поле; страница со своим фоном не использует поле", () => {
  const bare = defaultNode("page", { id: "page", index: "a0" });
  const own = defaultNode("page", { id: "page", index: "a0", fills: [{ type: "solid", color: "#336699" }] });
  assert.equal(pageBackgroundColor(bare), null);
  assert.equal(pageBackgroundColor(own), "#336699");
});

const txt = (id: string, parentId: string, color: string): NodeData => defaultNode("text", { id, parentId, index: id, style: { ...defaultNode("text").style!, color } });

test("старый документ: тёмный текст на голой странице → светлое поле", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, t: txt("t", "page", "#111111") })), true);
});

test("старый документ: тёмный текст внутри белого фрейма — поле можно тёмное", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const f = defaultNode("frame", { id: "f", parentId: "page", index: "a1" });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, f, t: txt("t", "f", "#111111") })), false);
});

test("старый документ: светлый текст, пустой документ и страница со своим фоном — поле тёмное", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page })), false);
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, t: txt("t", "page", "#F5F5F5") })), false);
  const own = defaultNode("page", { id: "page", index: "a0", fills: [{ type: "solid", color: "#ffffff" }] });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page: own, t: txt("t", "page", "#111111") })), false);
});

test("старый документ: тёмная линия и стрелка на голом поле; линия в светлом фрейме — нет", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, l: defaultNode("line", { id: "l", parentId: "page", index: "a1" }) })), true);
  const f = defaultNode("frame", { id: "f", parentId: "page", index: "a1" });
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, f, l: defaultNode("arrow", { id: "l", parentId: "f", index: "a2" }) })), false);
});

test("текст без своего цвета считается цветом по умолчанию (#111111) — тёмным", () => {
  const page = defaultNode("page", { id: "page", index: "a0" });
  const t = defaultNode("text", { id: "t", parentId: "page", index: "a1" });
  const noColor = { ...t, style: { ...t.style!, color: undefined as unknown as string } };
  assert.equal(hasDarkInkOnBareField(buildIndex({ page, t: noColor })), true);
});

test("lightField: ручной выбор, авто-светлое для старого документа и его снятие на сессию", () => {
  assert.equal(lightField("auto", false, false), false);
  assert.equal(lightField("light", false, false), true);
  assert.equal(lightField("auto", true, false), true);
  assert.equal(lightField("auto", true, true), false); // снято на сессию
  assert.equal(lightField("light", true, true), true); // ручной выбор сильнее снятия
});

test("DesignHost: проверка старого документа ждёт loaded; в var() запасной цвет — константа DEFAULT_PAGE_BG", () => {
  const host = fs.readFileSync("src/app/(office)/canvas/[id]/design/DesignHost.tsx", "utf8");
  assert.match(host, /if \(legacyChecked\.current \|\| !loaded\) return;/);
  assert.match(host, /var\(--cv-design-field, \$\{DEFAULT_PAGE_BG\}\)/);
  const pb = fs.readFileSync("src/app/(office)/canvas/[id]/design/layout-system/PageBackground.tsx", "utf8");
  assert.ok(!/P2-18/.test(pb) && /stored \?\? field\.bg/.test(pb));
});
