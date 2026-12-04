import assert from "node:assert/strict";
import { test } from "node:test";
import { collectUsedFaces } from "./collect";

test("сбор лиц для экспорта: текст, runs, пустое и не-текст пропускаются", () => {
  const faces = collectUsedFaces({
    a: { type: "text", text: "Привет", style: { fontFamily: "Manrope", fontWeight: 600, italic: false } },
    b: { type: "text", text: "   ", style: { fontFamily: "Inter", fontWeight: 400 } },
    c: { type: "rect", text: "нет", style: { fontFamily: "Inter" } },
    d: {
      type: "sticky",
      text: "заметка",
      style: { fontFamily: "PT Serif", fontWeight: 400, italic: true },
      runs: [{ style: { fontFamily: "PT Mono", fontWeight: 400 } }],
    },
    e: { type: "arrow", text: "к", style: { fontFamily: "Manrope", fontWeight: 600 } },
    f: { type: "group", text: "группа", style: { fontFamily: "Roboto" } },
  });
  const keys = faces.map((f) => `${f.family}/${f.weight}/${f.style}`).sort();
  assert.deepEqual(keys, ["Manrope/600/normal", "PT Mono/400/italic", "PT Serif/400/italic"]);
});
