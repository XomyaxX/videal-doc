import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readFontMeta } from "./meta";
import { toSfnt, unpackWoff } from "./woff";

test("WOFF распаковывается в sfnt с тем же семейством", () => {
  const woff = readFileSync("node_modules/@fontsource/open-sans/files/open-sans-cyrillic-400-normal.woff");
  const sfnt = unpackWoff(woff);
  assert.equal(sfnt.readUInt32BE(0), 0x00010000);
  const meta = readFontMeta(sfnt);
  assert.equal(meta.family, "Open Sans");
  assert.equal(meta.weight, 400);
  assert.equal(meta.hasCyrillic, true);
  assert.equal(toSfnt("woff2", woff), null);
  assert.equal(toSfnt("ttf", sfnt), sfnt);
});
