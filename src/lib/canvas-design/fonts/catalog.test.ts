import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { create } from "fontkit";
import { builtinFamilies, builtinStats, findBuiltinFile, loadBuiltinCatalog } from "./builtin";

test("встроенный набор: 20–30 семейств с кириллицей, Ubuntu есть, Lato нет", async () => {
  await loadBuiltinCatalog();
  const families = builtinFamilies();
  const stats = builtinStats();
  assert.ok(families.length >= 20 && families.length <= 30);
  assert.equal(stats.familyCount, families.length);
  assert.equal(families.some((f) => f.slug === "lato" || f.family === "Lato"), false);
  const ubuntu = families.find((f) => f.slug === "ubuntu");
  assert.equal(ubuntu?.family, "Ubuntu");
  assert.equal(ubuntu?.license, "UFL-1.0");
  assert.equal(ubuntu?.yo, true);
  assert.equal(families.filter((f) => f.license === "UFL-1.0").length, 1);
  assert.equal(families.find((f) => f.family === "Philosopher")?.category, "serif");
  assert.equal(families.find((f) => f.family === "Russo One")?.category, "display");
  assert.equal(families.find((f) => f.family === "Unbounded")?.category, "display");
  assert.ok(stats.woff2Bytes > 0);
  assert.ok(stats.woffBytes > 0);
  for (const fam of families) {
    const licenseOk = fam.slug === "ubuntu" ? fam.license === "UFL-1.0" : fam.license === "OFL-1.1" || fam.license === "Apache-2.0";
    assert.ok(licenseOk, fam.family);
    assert.equal(fam.yo, true, fam.family);
    const face = fam.faces.find((f) => f.weight === 400 && f.style === "normal");
    assert.ok(face, fam.family);
    const cyr = face!.files.find((f) => f.subset === "cyrillic");
    assert.ok(cyr, fam.family);
    const abs = path.join("node_modules", "@fontsource", fam.slug, "files", cyr!.file);
    assert.equal(existsSync(abs), true, abs);
    const font = create(readFileSync(abs));
    assert.equal(font.hasGlyphForCodePoint?.(0x0410), true, fam.family);
    assert.equal(font.hasGlyphForCodePoint?.(0x044f), true, fam.family);
    assert.equal(findBuiltinFile(fam.slug, cyr!.file)?.file, cyr!.file);
  }
  assert.equal(findBuiltinFile("../open-sans", "open-sans-cyrillic-400-normal.woff2"), null);
  assert.equal(findBuiltinFile("open-sans", "../secret.woff2"), null);
});
