/**
 * Интеграция пакета @videal-doc/canvas-export-import 0.1.1 с моделью CRM (canvas-ydoc): тот же путь, что
 * src/lib/canvas/{snapshot,export,import}.ts (Y.Doc → deltaToRuns → пакет), без БД. Шрифты — src/fonts/DejaVuSans*.ttf.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { readFileSync } from "fs";
import * as Y from "yjs";
import { deltaToRuns, importSvg, sceneToSvg, toRawNodeParts, type RawDoc } from "@videal-doc/canvas-export-import";
import { exportPdf, exportPngWithInfo, importPdf } from "@videal-doc/canvas-export-import/node";
import { generateKeyBetween } from "fractional-indexing";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, nodesMap } from "./canvas-ydoc";

const FONTS = [path.join(process.cwd(), "src/fonts/DejaVuSans.ttf"), path.join(process.cwd(), "src/fonts/DejaVuSans-Bold.ttf")];

function raw(doc: Y.Doc): RawDoc {
  const nodes: Record<string, unknown> = {};
  nodesMap(doc).forEach((v, id) => {
    const n = v.toJSON() as Record<string, unknown>;
    const t = v.get("text");
    if (t instanceof Y.Text) Object.assign(n, deltaToRuns(t.toDelta()));
    nodes[id] = n;
  });
  return { nodes } as RawDoc;
}

function sample() {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("frame", { id: "f1", parentId: pageId, name: "Макет", x: 0, y: 0, w: 320, h: 200 }),
    defaultNode("rect", {
      id: "r1", parentId: "f1", x: 20, y: 20, w: 120, h: 80, rotation: 15, cornerRadius: [8, 8, 8, 8],
      fills: [{ type: "linear", angle: 90, stops: [{ offset: 0, color: "#16324F" }, { offset: 1, color: "#A57C3B" }] }],
      strokes: [{ color: "#111111", width: 2, align: "inside" }],
    }),
    defaultNode("text", {
      id: "t1", parentId: "f1", index: "a1", x: 160, y: 40, text: "Привет, Видеал!",
      runs: [{ start: 0, end: 6, style: { fontWeight: 700 } }],
      style: { fontFamily: "DejaVu Sans", fontSize: 20, fontWeight: 400, lineHeight: "auto", letterSpacing: 0, align: "left", color: "#1E1E1E" },
    }),
    defaultNode("frame", { id: "f2", parentId: pageId, index: "a1", name: "Второй", x: 400, y: 0, w: 200, h: 200 }),
  ]);
  return { doc, pageId };
}

test("export SVG: фрейм, градиент CSS-угол, кириллица; runs из Y.Text дошли до пакета", () => {
  const { doc } = sample();
  const r = raw(doc);
  const t1 = (r.nodes as Record<string, { text?: string; runs?: unknown[] }>).t1;
  assert.equal(t1.text, "Привет, Видеал!");
  assert.equal(t1.runs?.length, 1);
  const svg = sceneToSvg(r, { rootId: "f1" });
  assert.match(svg, /^<svg|<\?xml/);
  assert.match(svg, /linearGradient/);
  assert.ok(svg.includes("Привет") || svg.includes("&#"), "кириллица в SVG");
  assert.doesNotMatch(svg, /<script/i);
});

test("export PNG ×1/×2 (resvg + DejaVu) — размеры фрейма", async () => {
  const { doc } = sample();
  const one = await exportPngWithInfo(raw(doc), { rootId: "f1", scale: 1, fontFiles: FONTS });
  const two = await exportPngWithInfo(raw(doc), { rootId: "f1", scale: 2, fontFiles: FONTS });
  assert.equal(one.width, 320);
  assert.equal(one.height, 200);
  assert.equal(two.width, 640);
  assert.equal(Buffer.from(one.png.subarray(1, 4)).toString(), "PNG");
});

test("export PDF: страница на каждый верхний frame, 1 px = 1 pt, встроенный DejaVu", async () => {
  const { doc } = sample();
  const fonts = [{ family: "DejaVu Sans", data: new Uint8Array(readFileSync(FONTS[0])) }, { family: "DejaVu Sans", style: "bold" as const, data: new Uint8Array(readFileSync(FONTS[1])) }];
  const pdf = await exportPdf(raw(doc), { fonts, title: "Тест" });
  const s = Buffer.from(pdf).toString("latin1");
  assert.ok(s.startsWith("%PDF-"));
  assert.equal((s.match(/\/Type\s*\/Page\b/g) || []).length, 2);
  assert.ok(/\/MediaBox\s*\[\s*0\s+0\s+320\.?0*\s+200\.?0*\s*\]/.test(s), "MediaBox 320×200 pt");
  assert.ok(/DejaVu/.test(s), "встроен DejaVu");
  const only = await exportPdf(raw(doc), { fonts, frameIds: ["f2"] });
  assert.equal((Buffer.from(only).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, 1);
});

test("import SVG: валидные fractional-индексы, fit (не imageFit), text/runs отдельно; XSS вычищен", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" onload="alert(1)">
    <script>alert(2)</script>
    <rect x="0" y="0" width="40" height="20" fill="#ff0000"/>
    <a href="javascript:alert(3)"><circle cx="70" cy="25" r="10" fill="blue"/></a>
    <text x="5" y="45" font-size="12">Текст</text>
    <image href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" x="0" y="0" width="10" height="10"/>
  </svg>`;
  let k = 0;
  const r = importSvg(svg, { parentId: "page", x: 10, y: 10, idGenerator: () => `n${++k}` });
  const nodes = Object.values(r.nodes);
  assert.ok(nodes.length >= 3);
  for (const n of nodes) assert.doesNotThrow(() => generateKeyBetween(n.index, null), `index ${n.index}`);
  const json = JSON.stringify(r.nodes);
  assert.doesNotMatch(json, /javascript:|alert\(|onload/i);
  for (const n of nodes) {
    const parts = toRawNodeParts(n);
    assert.equal("imageFit" in parts.fields, false);
    assert.equal("text" in parts.fields, false);
    assert.equal("runs" in parts.fields, false);
    if (n.type === "image") assert.ok(parts.fields.fit);
  }
  assert.ok(r.assets.length >= 1);
});

test("import PDF: страница → frame в pt с image внутри; круг экспорт → импорт", async () => {
  const { doc } = sample();
  const fonts = [{ family: "DejaVu Sans", data: new Uint8Array(readFileSync(FONTS[0])) }];
  const pdf = await exportPdf(raw(doc), { fonts, frameIds: ["f1"] });
  let k = 0;
  const r = await importPdf(pdf, { parentId: "page", idGenerator: () => `p${++k}`, scale: 1 });
  assert.equal(r.frameIds.length, 1);
  const f = r.nodes[r.frameIds[0]];
  assert.equal(Math.round(f.w), 320);
  assert.equal(Math.round(f.h), 200);
  assert.ok(Object.values(r.nodes).some((n) => n.type === "image" && n.parentId === f.id));
  assert.ok(r.assets.length === 1 && r.assets[0].bytes.byteLength > 100);
  // узлы импорта ложатся в Y.Doc канонично
  const d2 = new Y.Doc();
  const pageId = initDesignDoc(d2);
  insertNodes(d2, Object.values(r.nodes).map((n) => {
    const p = toRawNodeParts(n);
    return { ...(p.fields as object), ...(p.text ?? {}), parentId: n.parentId === "page" ? pageId : n.parentId } as never;
  }));
  assert.equal(Object.keys(docToSnapshot(d2).nodes).length, Object.keys(r.nodes).length + 1);
});
