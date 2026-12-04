import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readFontMeta } from "./meta";

test("метаданные DejaVu Sans и Bold", () => {
  const regular = readFontMeta(readFileSync("src/fonts/DejaVuSans.ttf"));
  assert.equal(regular.family, "DejaVu Sans");
  assert.equal(regular.weight, 400);
  assert.equal(regular.style, "normal");
  assert.equal(regular.category, "sans");
  assert.equal(regular.hasCyrillic, true);
  const bold = readFontMeta(readFileSync("src/fonts/DejaVuSans-Bold.ttf"));
  assert.equal(bold.weight, 700);
  assert.equal(bold.style, "normal");
});

test("метаданные Open Sans woff2 и курсив", () => {
  const regular = readFontMeta(readFileSync("node_modules/@fontsource/open-sans/files/open-sans-cyrillic-400-normal.woff2"));
  assert.equal(regular.family, "Open Sans");
  assert.equal(regular.weight, 400);
  assert.equal(regular.style, "normal");
  assert.equal(regular.hasCyrillic, true);
  const italic = readFontMeta(readFileSync("node_modules/@fontsource/open-sans/files/open-sans-cyrillic-400-italic.woff2"));
  assert.equal(italic.style, "italic");
  assert.equal(italic.family, "Open Sans");
});

test("битый файл с сигнатурой ttf отвергается", () => {
  const bad = Buffer.alloc(64);
  bad[1] = 1;
  assert.throws(() => readFontMeta(bad), /повреждён/);
  const otto = Buffer.alloc(200);
  otto.write("OTTO");
  assert.throws(() => readFontMeta(otto), /повреждён/);
});
