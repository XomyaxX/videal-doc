import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutText } from "@videal-doc/canvas-export-import";
import { DEFAULT_TEXT_STYLE, defaultNode, type NodeData, type TextStyle } from "@/lib/canvas-ydoc";
import { blockLayout } from "./basics";
import {
  chooseWrapWidth,
  featureSettings,
  injectSvgTextExtras,
  mergeExtraAttrs,
  normalizeLink,
  shapePiece,
  underlineMarks,
  variationSettings,
} from "./details";
import { assignTextWithUnits } from "./metrics";

function textNode(partial: Partial<NodeData>): NodeData {
  return defaultNode("text", partial);
}

function style(patch: Partial<TextStyle> = {}): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, fontSize: 20, lineHeight: 20, letterSpacing: 0, ...patch };
}

const px = (text: string) => text.length * 10;

function lineCount(node: NodeData, width: number) {
  return layoutText(node as never, style(node.style) as never, px, width).length;
}

test("баланс сужает ширину, число строк то же", () => {
  const st = style();
  const node = textNode({ text: "аа аа аа аа", textAutoResize: "height", w: 100, style: st });
  const balanced = chooseWrapWidth(node, st, px, 100, "balance");
  assert.equal(lineCount(node, 100), 2);
  assert.equal(lineCount(node, balanced), 2);
  assert.ok(balanced < 100);
  assert.ok(lineCount(node, balanced - 2) > 2);
});

test("красивый перенос короче полной ширины и не раздувает строки больше чем на одну", () => {
  const st = style();
  const node = textNode({ text: "аа аа аа", textAutoResize: "height", w: 70, style: st });
  const pretty = chooseWrapWidth(node, st, px, 70, "pretty");
  assert.ok(pretty < 70);
  assert.ok(lineCount(node, pretty) <= lineCount(node, 70) + 1);
});

test("висячая кавычка уходит влево и не входит в ширину строки", () => {
  const node = textNode({
    text: "«аб",
    textAutoResize: "height",
    w: 200,
    style: style({ hangingQuotes: true }),
  });
  const box = blockLayout(node, px);
  assert.equal(node.text, "«аб");
  const quote = box.pieces.find((p) => p.text === "«");
  const rest = box.pieces.find((p) => p.text === "аб");
  assert.ok(quote);
  assert.ok(rest);
  assert.equal(quote.x, -10);
  assert.equal(rest.x, 0);
});

test("висячий маркер снаружи, без флага маркер на прежнем месте", () => {
  const hung = blockLayout(
    textNode({
      text: "а",
      textAutoResize: "height",
      w: 200,
      style: style({ listType: "bullet", hangingLists: true, paragraphIndent: 8 }),
    }),
    px,
  );
  assert.equal(hung.pieces[0].text, "• ");
  assert.equal(hung.pieces[0].x, -12);
  assert.equal(hung.pieces[1].text, "а");
  assert.equal(hung.pieces[1].x, 8);
  const plain = blockLayout(
    textNode({
      text: "а",
      textAutoResize: "height",
      w: 200,
      style: style({ listType: "bullet", paragraphIndent: 8 }),
    }),
    px,
  );
  assert.equal(plain.pieces[0].x, 8);
  assert.equal(plain.pieces[1].x, 28);
});

test("вертикальная обрезка уменьшает высоту, зазор между строками остаётся", () => {
  const one = blockLayout(textNode({ text: "а", style: style({ lineHeight: 40, verticalTrim: true }) }), px);
  assert.equal(one.height, 20);
  assert.equal(one.pieces[0].y, 0);
  const two = blockLayout(textNode({ text: "а\nб", style: style({ lineHeight: 40, verticalTrim: true }) }), px);
  assert.equal(two.pieces[1].y, 40);
  assert.equal(two.height, 60);
});

test("надстрочные уменьшают кегль и поднимают кусок", () => {
  const up = shapePiece("2", style({ features: { sups: true } }));
  assert.equal(up.style.fontSize, 13);
  assert.equal(up.dy, -7);
  const down = shapePiece("2", style({ features: { subs: true } }));
  assert.equal(down.dy, 4);
  const box = blockLayout(textNode({ text: "2", style: style({ features: { sups: true } }) }), px);
  assert.equal(box.pieces[0].dy, -7);
  assert.equal(box.pieces[0].style.fontSize, 13);
});

test("ссылка: http, https и mailto; javascript и пустое отбрасываются", () => {
  assert.equal(normalizeLink("  https://a.example/x  "), "https://a.example/x");
  assert.equal(normalizeLink("http://a.example"), "http://a.example");
  assert.equal(normalizeLink("mailto:a@b.c"), "mailto:a@b.c");
  assert.equal(normalizeLink("javascript:alert(1)"), null);
  assert.equal(normalizeLink("javascript:alert(1)"), null);
  assert.equal(normalizeLink(""), null);
  assert.equal(normalizeLink("ftp://a.example"), null);
});

test("css фич и осей, обход выносных у подчёркивания", () => {
  assert.equal(featureSettings({ liga: true, dlig: false }), "'liga' 1, 'dlig' 0");
  assert.equal(variationSettings({ wght: 520, bad: Number.NaN }), "'wght' 520");
  const marks = underlineMarks("ag", style({ decoration: "underline", underlineSkipInk: true, underlineThickness: 2 }), px);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].x, 0);
  assert.equal(marks[0].w, 10);
  const wavy = underlineMarks("a", style({ decoration: "underline", underlineStyle: "wavy" }), px);
  assert.equal(wavy[0].wavy, true);
  const doubled = underlineMarks("a", style({ decoration: "underline", underlineStyle: "double", underlineThickness: 2 }), px);
  assert.equal(doubled.length, 2);
});

test("склейка delta возвращает ссылку, javascript не остаётся, разные ссылки не сливаются", () => {
  const node: Record<string, unknown> = {};
  assignTextWithUnits(node, [
    { insert: "аб", attributes: { link: "https://a.example" } },
    { insert: "вг", attributes: { fontSize: 40, link: "https://b.example" } },
  ]);
  const runs = node.runs as { start: number; end: number; style: Partial<TextStyle> }[];
  assert.equal(node.text, "абвг");
  assert.equal(runs.length, 2);
  assert.equal(runs[0].end, 2);
  assert.equal(runs[0].style.link, "https://a.example");
  assert.equal(runs[1].style.fontSize, 40);
  assert.equal(runs[1].style.link, "https://b.example");
  const bad: Record<string, unknown> = {};
  assignTextWithUnits(bad, [{ insert: "аб", attributes: { link: "javascript:alert(1)", fontSize: 30 } }]);
  const badRuns = bad.runs as { style: Partial<TextStyle> }[];
  assert.equal(badRuns[0].style.fontSize, 30);
  assert.equal(badRuns[0].style.link, undefined);
  const split = mergeExtraAttrs(
    [
      { insert: "а", attributes: { link: "https://a.example" } },
      { insert: "б", attributes: { link: "https://b.example" } },
    ],
    [],
  );
  assert.equal(split.length, 2);
});

test("svg получает фичи и одну ссылку, javascript и чужой id не трогает", () => {
  const svg = `<svg><g data-node-id="t2"><text>x</text></g><g data-node-id="t"><text>y</text></g></svg>`;
  const painted = injectSvgTextExtras(svg, {
    t: { id: "t", type: "text", style: { features: { liga: true }, link: "https://a.example", decoration: "underline", underlineStyle: "wavy" } },
    t2: { id: "t2", type: "text", style: { link: "javascript:alert(1)" } },
  });
  assert.match(painted, /data-node-id="t"><a href="https:\/\/a\.example"><text style="font-feature-settings:'liga' 1;text-decoration-style:wavy"/);
  assert.doesNotMatch(painted, /javascript/);
  assert.match(painted, /data-node-id="t2"><text>x<\/text>/);
  const mixed = injectSvgTextExtras(`<svg><g data-node-id="t"><text>y</text></g></svg>`, {
    t: {
      id: "t",
      type: "text",
      style: { link: "https://a.example" },
      runs: [{ start: 0, end: 1, style: { link: "https://b.example" } }],
    },
  });
  assert.doesNotMatch(mixed, /<a /);
});
