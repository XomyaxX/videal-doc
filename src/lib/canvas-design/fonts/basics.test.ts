import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TEXT_STYLE, defaultNode, type NodeData, type TextStyle } from "@/lib/canvas-ydoc";
import { applyCase, bakeBasics, blockLayout, prepareExportDoc, smallCapsParts } from "./basics";

function textNode(partial: Partial<NodeData>): NodeData {
  return defaultNode("text", partial);
}

function style(patch: Partial<TextStyle> = {}): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, fontSize: 20, lineHeight: 20, ...patch };
}

const px = (text: string) => text.length * 10;

test("регистр не меняет исходную строку", () => {
  const src = "привет мир";
  assert.equal(applyCase(src, "title"), "Привет Мир");
  assert.equal(applyCase(src, "upper"), "ПРИВЕТ МИР");
  assert.equal(applyCase("ЁЖИК", "lower"), "ёжик");
  assert.equal(src, "привет мир");
});

test("капитель: прописные как есть, строчные уменьшенными прописными", () => {
  const st = style();
  const ab = smallCapsParts("Ab", st);
  assert.deepEqual(ab.map((p) => p.text), ["A", "B"]);
  assert.equal(ab[0].style.fontSize, 20);
  assert.equal(ab[1].style.fontSize, 15);
  const ru = smallCapsParts("Привет", st);
  assert.deepEqual(ru.map((p) => p.text), ["П", "РИВЕТ"]);
  assert.equal(ru[0].style.fontSize, 20);
  assert.equal(ru[1].style.fontSize, 15);
});

test("список, отступ и интервал абзаца только в раскладке", () => {
  const node = textNode({
    text: "а\nб",
    textAutoResize: "height",
    w: 200,
    style: style({ listType: "bullet", paragraphSpacing: 10, listSpacing: 4, paragraphIndent: 8 }),
  });
  const box = blockLayout(node, px);
  assert.equal(node.text, "а\nб");
  const texts = box.pieces.map((p) => p.text);
  assert.deepEqual(texts, ["• ", "а", "• ", "б"]);
  assert.equal(box.pieces[0].x, 8);
  assert.equal(box.pieces[1].x, 28);
  assert.equal(box.pieces[2].y, 34);
  assert.equal(box.pieces[3].y, 34);
});

test("обрезка оставляет одну строку и многоточие", () => {
  const node = textNode({
    text: "раз\nдва",
    textAutoResize: "height",
    w: 200,
    style: style({ truncate: true, maxLines: 1 }),
  });
  const box = blockLayout(node, px);
  assert.equal(node.text, "раз\nдва");
  assert.deepEqual(box.pieces.map((p) => p.text), ["раз", "…"]);
  assert.ok(box.pieces.every((p) => p.y === 0));
  assert.equal(box.height, 20);
});

test("экспорт: маркеры и сдвиг runs, обычный узел тот же объект", () => {
  const plain = textNode({ text: "а", style: style({ paragraphSpacing: 12, paragraphIndent: 4 }) });
  assert.equal(bakeBasics(plain), plain);
  const node = textNode({
    text: "аб\nв",
    style: style({ listType: "bullet" }),
    runs: [{ start: 1, end: 2, style: { fontSize: 40 } }],
  });
  const baked = bakeBasics(node);
  assert.equal(node.text, "аб\nв");
  assert.equal(baked.text, "• аб\n• в");
  assert.equal(baked.runs?.[0].start, 3);
  assert.equal(baked.runs?.[0].end, 4);
  assert.equal(baked.runs?.[0].style.fontSize, 40);
  const numbered = bakeBasics(textNode({ text: "а\nб", style: style({ listType: "numbered" }) }));
  assert.equal(numbered.text, "1. а\n2. б");
});

test("экспорт: капитель становится меньшими прописными, обрезка — по абзацам", () => {
  const node = textNode({
    text: "Привет",
    style: style({ smallCaps: true }),
    runs: [{ start: 0, end: 6, style: { fontSize: 40, smallCaps: true } }],
  });
  const baked = bakeBasics(node);
  assert.equal(node.style?.fontSize, 20);
  assert.equal(node.text, "Привет");
  assert.equal(baked.style?.textCase, "upper");
  assert.equal(baked.style?.fontSize, 15);
  assert.equal(baked.style?.smallCaps, false);
  assert.equal(baked.runs?.[0].style.fontSize, 30);
  assert.equal(baked.runs?.[0].style.textCase, "upper");
  const cut = bakeBasics(textNode({ text: "а\nб", style: style({ truncate: true, maxLines: 1 }) }));
  assert.equal(cut.text, "а…");
  const doc = { nodes: { t: textNode({ text: "а\nб", style: style({ listType: "bullet" }) }) } };
  const out = prepareExportDoc(doc);
  assert.equal((doc.nodes.t as NodeData).text, "а\nб");
  assert.equal((out.nodes as Record<string, NodeData>).t.text, "• а\n• б");
});
