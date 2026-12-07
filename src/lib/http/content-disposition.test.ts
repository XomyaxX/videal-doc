import assert from "node:assert/strict";
import test from "node:test";
import { asciiFilename, contentDisposition, isHeaderByteString, transliterateRu } from "./content-disposition";

test("транслит кириллических номеров УО и ГО", () => {
  assert.equal(transliterateRu("УО-2027-ab12cd"), "UO-2027-ab12cd");
  assert.equal(transliterateRu("ГО-2027"), "GO-2027");
  assert.equal(asciiFilename("vacation-notice-УО-2027-ab12cd.pdf"), "vacation-notice-UO-2027-ab12cd.pdf");
  assert.equal(asciiFilename("vacation-ack-ГО-2027.docx"), "vacation-ack-GO-2027.docx");
});

test("ASCII-фолбэк вычищает кавычки и не-ASCII, пустое имя не оставляет", () => {
  assert.equal(asciiFilename('отчёт "2027".pdf'), "otchyot_2027_.pdf");
  assert.equal(asciiFilename("   "), "download");
});

test("Content-Disposition: filename ASCII + filename* UTF-8, ByteString-safe", () => {
  const name = "vacation-notice-УО-2027-ab12cd.pdf";
  const header = contentDisposition(name, "attachment");
  assert.equal(isHeaderByteString(header), true);
  assert.ok([...header].every((c) => c.charCodeAt(0) <= 127));
  assert.equal(header.startsWith('attachment; filename="vacation-notice-UO-2027-ab12cd.pdf"; filename*=UTF-8\'\''), true);
  assert.ok(header.includes(encodeURIComponent(name)));
  assert.doesNotMatch(header, /УО|ГО|ознаком/);

  const inline = contentDisposition("vacation-ack-ГО-2027.pdf", "inline");
  assert.ok(inline.startsWith('inline; filename="vacation-ack-GO-2027.pdf"; filename*=UTF-8\'\''));
  assert.ok(inline.includes(encodeURIComponent("vacation-ack-ГО-2027.pdf")));
  assert.equal(isHeaderByteString(inline), true);
});
