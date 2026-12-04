import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUnicodeRange, rangeNeeded, usedCodepoints } from "./unicode-range";

const LATIN = "U+0000-00FF,U+0131,U+0152-0153";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5";
const CYR = "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116";
const CYR_EXT = "U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F";

test("QA C-5: из граней шрифта остаются только нужные тексту диапазоны", () => {
  const used = usedCodepoints({ a: { type: "text", text: "Привет Ёж Щука" }, b: { type: "rect", text: "Ѣ" } });
  assert.equal(rangeNeeded(CYR, used), true);
  assert.equal(rangeNeeded(CYR_EXT, used), false, "расширенная кириллица не нужна");
  assert.equal(rangeNeeded(LATIN, used), false, "пробел не тянет латиницу");
  assert.equal(rangeNeeded(LATIN_EXT, used), false);
  assert.equal(rangeNeeded(undefined, used), true, "без unicode-range — целиком");
  assert.equal(rangeNeeded(LATIN, usedCodepoints({ a: { type: "text", text: "Hello" } })), true);
});

test("разбор unicode-range: маски и мусор", () => {
  assert.deepEqual(parseUnicodeRange("U+04??"), [[0x400, 0x4ff]]);
  assert.equal(parseUnicodeRange("мусор"), null);
  assert.equal(parseUnicodeRange(""), null);
});
