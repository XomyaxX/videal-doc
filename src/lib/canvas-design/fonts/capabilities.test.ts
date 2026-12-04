import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { featureAvailable, readFontCapabilities, unionCapabilities } from "./capabilities";

test("Open Sans latin: лигатуры и дроби есть, осей нет", () => {
  const bytes = readFileSync("node_modules/@fontsource/open-sans/files/open-sans-latin-400-normal.woff");
  const caps = readFontCapabilities(bytes);
  assert.ok(caps);
  assert.ok(caps.features.includes("liga"));
  assert.ok(caps.features.includes("frac"));
  assert.equal(caps.axes.length, 0);
});

test("битые байты и неизвестный шрифт не включают фичи", () => {
  assert.equal(readFontCapabilities(Buffer.from("not-a-font")), null);
  assert.equal(readFontCapabilities(new Uint8Array()), null);
  assert.equal(featureAvailable(false, ["liga"], "liga"), false);
  assert.equal(featureAvailable(true, ["liga"], "dlig"), false);
  const union = unionCapabilities([
    { features: ["liga"], axes: [{ tag: "wght", name: "Weight", min: 100, max: 900, default: 400 }] },
    { features: ["frac"], axes: [] },
  ]);
  assert.deepEqual(union.features, ["frac", "liga"]);
  assert.equal(union.axes[0].tag, "wght");
});
