import { test } from "node:test";
import assert from "node:assert/strict";
import { bundledFaces, faceLabel, substituteFace, substitutionWarning } from "./bundled";
import { substituteFor } from "./fallback";

test("QA C-8: замена отсутствующего шрифта — того же веса (700 → DejaVu Sans Bold)", () => {
  const sans = substituteFor("QA Century OTF", "sans");
  const bold = substituteFace(sans, 700, false);
  const regular = substituteFace(sans, 400, false);
  assert.ok(bold && regular);
  assert.equal(bold.weight, 700);
  assert.match(bold.ttfRel, /Bold/);
  assert.equal(regular.weight, 400);
  assert.notEqual(bold.woff2Rel, regular.woff2Rel, "PDF/SVG/PNG получают разные файлы для 400 и 700");
  // семейства нет в пакете — DejaVu Sans того же веса
  const none = substituteFace("Нет такого", 700, false);
  assert.equal(none?.family, "DejaVu Sans");
  assert.equal(none?.weight, 700);
  // курсив, если есть у замены
  const it = substituteFace("PT Serif", 700, true);
  assert.equal(it?.style, "italic");
  assert.equal(it?.weight, 700);
});

test("QA C-8: текст предупреждения о замене называет начертание", () => {
  const bold = bundledFaces().find((f) => f.family === "DejaVu Sans" && f.weight === 700)!;
  assert.equal(faceLabel(bold), "DejaVu Sans Bold");
  assert.equal(substitutionWarning("QA Century OTF", bold), "Шрифт «QA Century OTF» не найден — текст набран шрифтом «DejaVu Sans Bold»");
});
