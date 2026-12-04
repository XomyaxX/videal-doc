import { test } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { readFileSync } from "fs";
import { create } from "fontkit";
import { jsPDF } from "jspdf";
import { buildTtf, isCffSfnt } from "./sfnt-build";
import { unpackWoff } from "./woff";

type F = {
  numGlyphs: number;
  unitsPerEm: number;
  hasGlyphForCodePoint(cp: number): boolean;
  glyphForCodePoint(cp: number): { id: number; advanceWidth: number; bbox: { minX: number; minY: number; maxX: number; maxY: number } };
};
const open = (b: Buffer) => create(b) as unknown as F;
const cp = (s: string) => s.codePointAt(0)!;

const golosDir = path.join(process.cwd(), "node_modules/@fontsource/golos-text/files");
const subsets = ["latin", "latin-ext", "cyrillic", "cyrillic-ext"].map((s) => unpackWoff(readFileSync(path.join(golosDir, `golos-text-${s}-400-normal.woff`))));

test("QA P1-2: подмножества @fontsource склеиваются в один TTF — и латиница, и кириллица", () => {
  const latinOnly = open(subsets[0]);
  assert.equal(latinOnly.hasGlyphForCodePoint(cp("П")), false, "в latin-подмножестве кириллицы нет — так кириллица и пропадала");
  const ttf = buildTtf(subsets, { family: "Golos Text", weight: 400, italic: false });
  assert.equal(ttf.readUInt32BE(0), 0x00010000);
  const f = open(ttf);
  for (const ch of "AZaz09ПриветЁжё№") assert.ok(f.hasGlyphForCodePoint(cp(ch)), `нет глифа ${ch}`);
  // ширины те же, что в исходных подмножествах
  const cyr = open(subsets[2]);
  assert.equal(f.glyphForCodePoint(cp("Ж")).advanceWidth, cyr.glyphForCodePoint(cp("Ж")).advanceWidth);
  assert.equal(f.glyphForCodePoint(cp("A")).advanceWidth, latinOnly.glyphForCodePoint(cp("A")).advanceWidth);
});

const otf = readFileSync(path.join(__dirname, "fixtures/c059-bold-subset.otf"));

test("QA P1-3: OTF с CFF переводится в TrueType (glyf) с теми же контурами", () => {
  assert.equal(isCffSfnt(otf), true);
  const ttf = buildTtf([otf], { family: "QA Century OTF", weight: 700, italic: false });
  assert.equal(isCffSfnt(ttf), false);
  const src = open(otf);
  const out = open(ttf);
  for (const ch of "ПиксельOTFBold") {
    assert.ok(out.hasGlyphForCodePoint(cp(ch)), `нет глифа ${ch}`);
    const a = src.glyphForCodePoint(cp(ch));
    const b = out.glyphForCodePoint(cp(ch));
    assert.equal(b.advanceWidth, a.advanceWidth);
    for (const k of ["minX", "minY", "maxX", "maxY"] as const) assert.ok(Math.abs(a.bbox[k] - b.bbox[k]) <= 3, `${ch} ${k}: ${a.bbox[k]} vs ${b.bbox[k]}`);
  }
});

test("собранные TTF встраиваются jsPDF (CID TrueType), ширины текста считаются", () => {
  const golos = buildTtf(subsets, { family: "Golos Text", weight: 400, italic: false });
  const cent = buildTtf([otf], { family: "QA Century OTF", weight: 700, italic: false });
  const pdf = new jsPDF({ unit: "pt", format: [500, 200], orientation: "landscape", compress: false });
  pdf.addFileToVFS("g.ttf", golos.toString("base64"));
  pdf.addFont("g.ttf", "Golos Text", "normal");
  pdf.addFileToVFS("c.ttf", cent.toString("base64"));
  pdf.addFont("c.ttf", "QA Century OTF", "bold");
  pdf.setFont("Golos Text", "normal");
  pdf.setFontSize(24);
  const w = pdf.getTextWidth("Привет Ёж");
  assert.ok(w > 50 && w < 300, `ширина ${w}`);
  pdf.text("Golos: Привет Ёж", 20, 50);
  pdf.setFont("QA Century OTF", "bold");
  pdf.text("Пиксель OTF Bold", 20, 120);
  const out = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
  assert.match(out, /\/Subtype \/CIDFontType2/);
  assert.match(out, /\/FontFile2/);
  assert.equal((out.match(/\/ToUnicode/g) || []).length, 2);
});

test("пустой набор шрифтов — ошибка (вызывающий делает честный фолбэк)", () => {
  assert.throws(() => buildTtf([], { family: "X", weight: 400, italic: false }));
  assert.throws(() => buildTtf([Buffer.from("not a font")], { family: "X", weight: 400, italic: false }));
});
