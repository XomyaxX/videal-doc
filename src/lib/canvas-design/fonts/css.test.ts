import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesToBase64, cssFamily, embedFontFacesInSvg, fontFaceRule } from "./css";

test("встраивание @font-face в svg: defs и без defs, только переданный css", () => {
  const css = fontFaceRule({ family: 'Шрифт "А"', weight: 400, style: "normal", bytes: new Uint8Array([0, 1, 2, 3]), format: "woff2", unicodeRange: "U+0400-045F" });
  assert.match(css, /font-family: "Шрифт \\"А\\""/);
  assert.match(css, /data:font\/woff2;base64,/);
  assert.match(css, /unicode-range: U\+0400-045F/);
  assert.equal(bytesToBase64(new Uint8Array([0, 1, 2, 3])), "AAECAw==");
  const withDefs = embedFontFacesInSvg('<svg><defs></defs><text>А</text></svg>', css);
  assert.match(withDefs, /<defs><style type="text\/css">/);
  const bare = embedFontFacesInSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>А</text></svg>', css, "<!-- шрифт «X» заменён на «DejaVu Sans» -->");
  assert.match(bare, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"><!-- шрифт/);
  assert.equal(embedFontFacesInSvg("<svg></svg>", "  "), "<svg></svg>");
  assert.equal(cssFamily('A"B'), '"A\\"B"');
});
