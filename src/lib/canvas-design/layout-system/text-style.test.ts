import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEXT_STYLE, defaultNode } from "../../canvas-ydoc";
import { applyBindings, type DesignLibrary } from "./styles";
import { textStylePayload } from "./text-style";

test("стиль текста не забирает выравнивание и заливку", () => {
  const raw = { ...DEFAULT_TEXT_STYLE, fontSize: 18, italic: true, align: "right" as const, color: "#ff00aa", verticalAlign: "bottom" as const, paragraphSpacing: 12 };
  const payload = textStylePayload(raw);
  assert.equal(payload.fontSize, 18);
  assert.equal(payload.italic, true);
  assert.equal(payload.fontFamily, "DejaVu Sans");
  assert.equal("color" in payload, false);
  assert.equal("align" in payload, false);
  assert.equal("verticalAlign" in payload, false);
  assert.equal((payload as { paragraphSpacing?: number }).paragraphSpacing, 12);
  assert.deepEqual(textStylePayload(null), {});
});

test("применение стиля меняет кегль и оставляет цвет и выравнивание узла", () => {
  const lib: DesignLibrary = {
    mode: "light",
    styles: [{ id: "t1", name: "Заголовок", kind: "text", style: { fontSize: 40, letterSpacing: 2, color: "#010101", align: "center" } }],
    variables: [],
  };
  const node = defaultNode("text", {
    id: "b",
    textStyleId: "t1",
    text: "А",
    style: { ...DEFAULT_TEXT_STYLE, color: "#abcdef", align: "right" },
  });
  const patch = applyBindings({ b: node }, lib);
  assert.equal(patch.b.style?.fontSize, 40);
  assert.equal(patch.b.style?.letterSpacing, 2);
  assert.equal(patch.b.style?.color, "#abcdef");
  assert.equal(patch.b.style?.align, "right");
});
