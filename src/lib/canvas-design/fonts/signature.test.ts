import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { detectFontFormat, FONT_MAX_BYTES, inspectFont } from "./signature";

function sig(text: string, len = 8) {
  const b = new Uint8Array(len);
  for (let i = 0; i < text.length; i++) b[i] = text.charCodeAt(i);
  return b;
}

test("сигнатура: ttf 00010000, true, otf, woff, woff2", () => {
  const ttf = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(detectFontFormat(ttf), "ttf");
  assert.equal(detectFontFormat(sig("true")), "ttf");
  assert.equal(detectFontFormat(sig("OTTO")), "otf");
  assert.equal(detectFontFormat(sig("wOFF")), "woff");
  assert.equal(detectFontFormat(sig("wOF2")), "woff2");
  assert.equal(inspectFont(sig("XXXX")).ok, false);
  assert.equal(inspectFont(new Uint8Array()).ok, false);
});

test("слишком большой файл отвергается без чтения всего буфера", () => {
  const head = sig("wOFF");
  const big = inspectFont(head, FONT_MAX_BYTES + 1);
  assert.equal(big.ok, false);
  if (!big.ok) assert.equal(big.status, 413);
});

test("реальные файлы: DejaVu ttf, Open Sans woff и woff2", () => {
  const ttf = readFileSync("src/fonts/DejaVuSans.ttf");
  const woff = readFileSync("node_modules/@fontsource/open-sans/files/open-sans-cyrillic-400-normal.woff");
  const woff2 = readFileSync("node_modules/@fontsource/open-sans/files/open-sans-cyrillic-400-normal.woff2");
  assert.equal(detectFontFormat(ttf), "ttf");
  assert.equal(detectFontFormat(woff), "woff");
  assert.equal(detectFontFormat(woff2), "woff2");
});
