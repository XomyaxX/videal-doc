/** export-import 0.1.3: EMPTY_SCENE и FRAME_NOT_FOUND → 422 с русским текстом; сверка по code, не по тексту. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { EmptySceneError, FrameNotFoundError, type RawDoc } from "@videal-doc/canvas-export-import";
import { exportPdf, exportPngWithInfo } from "@videal-doc/canvas-export-import/node";
import { generateKeyBetween } from "fractional-indexing";
import path from "path";
import { readFileSync } from "fs";
import { EXPORT_ERROR_TEXT, exportWarningText, mapExportError } from "./canvas/export-errors";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes } from "./canvas-ydoc";

const FONT = path.join(process.cwd(), "src/fonts/DejaVuSans.ttf");
const fonts = [{ family: "DejaVu Sans", data: new Uint8Array(readFileSync(FONT)) }];

function raw(doc: Y.Doc): RawDoc {
  const s = docToSnapshot(doc);
  return { meta: s.meta, nodes: s.nodes } as unknown as RawDoc;
}
function docWithFrame() {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f = defaultNode("frame", { name: "Кадр", parentId: pageId, index: generateKeyBetween(null, null), x: 0, y: 0, w: 200, h: 100 });
  insertNodes(doc, [f]);
  return { doc, pageId, frameId: f.id };
}

test("маппинг по code: EMPTY_SCENE → 422, FRAME_NOT_FOUND → 422 + missing; текст ошибки не важен", () => {
  assert.deepEqual(mapExportError({ code: "EMPTY_SCENE", message: "whatever" }), { status: 422, message: EXPORT_ERROR_TEXT.EMPTY_SCENE, payload: { code: "EMPTY_SCENE" } });
  const m = mapExportError({ code: "FRAME_NOT_FOUND", message: "x", details: { missing: ["a", "b", 3] } });
  assert.deepEqual(m, { status: 422, message: EXPORT_ERROR_TEXT.FRAME_NOT_FOUND, payload: { code: "FRAME_NOT_FOUND", missing: ["a", "b"] } });
  assert.equal(mapExportError(new Error("пустая сцена")), null, "по тексту не угадываем");
  assert.equal(mapExportError(new Error("SVG has an invalid size")), null);
  assert.equal(mapExportError(null), null);
  assert.equal(mapExportError("EMPTY_SCENE"), null);
  for (const t of Object.values(EXPORT_ERROR_TEXT)) assert.match(t, /[а-яё]/i);
});

test("настоящие ошибки пакета (EMPTY_SCENE, FRAME_NOT_FOUND, частичный frameIds) распознаются", async () => {
  const empty = new Y.Doc();
  initDesignDoc(empty);
  const e1 = await exportPdf(raw(empty), { fonts }).then(() => null, (e) => e);
  assert.ok(e1 instanceof EmptySceneError, String(e1));
  assert.equal(mapExportError(e1)?.status, 422);
  const e2 = await exportPngWithInfo(raw(empty), { fontFiles: [FONT] }).then(() => null, (e) => e);
  assert.ok(e2 instanceof EmptySceneError, String(e2));
  assert.equal(mapExportError(e2)?.message, EXPORT_ERROR_TEXT.EMPTY_SCENE);

  const { doc, frameId } = docWithFrame();
  const e3 = await exportPdf(raw(doc), { fonts, frameIds: ["nope1", "nope2", "nope1"] }).then(() => null, (e) => e);
  assert.ok(e3 instanceof FrameNotFoundError, String(e3));
  assert.deepEqual(mapExportError(e3)?.payload, { code: "FRAME_NOT_FOUND", missing: ["nope1", "nope2"] });

  const warns: string[] = [];
  const pdf = await exportPdf(raw(doc), { fonts, frameIds: [frameId, "gone"], onWarning: (w) => warns.push(w) });
  assert.ok(pdf.byteLength > 500);
  assert.equal(warns.length, 1);
  assert.match(warns[0], /gone/);
  assert.equal(exportWarningText(warns), "Часть выбранных фреймов не найдена — PDF собран из остальных");
  assert.equal(exportWarningText([]), null);
});

// ---------- 0.1.4: таймауты и веса шрифтов ----------
import { ExportTimeoutError } from "@videal-doc/canvas-export-import";
import { DEFAULT_EXPORT_ASSET_TIMEOUT_MS, DEFAULT_EXPORT_PAGE_TIMEOUT_MS, exportTimeouts, parseTimeoutMs } from "./canvas/export-errors";
import { parseFontFile, pdfStyleOf, scanFontDir } from "./canvas/export-fonts";

test("таймауты из env: дефолты 15/60 с, мусор → дефолт, 0 — без таймаута", () => {
  assert.equal(DEFAULT_EXPORT_ASSET_TIMEOUT_MS, 15_000);
  assert.equal(DEFAULT_EXPORT_PAGE_TIMEOUT_MS, 60_000);
  assert.deepEqual(exportTimeouts({}), { assetTimeoutMs: 15_000, pageTimeoutMs: 60_000 });
  assert.deepEqual(exportTimeouts({ CANVAS_EXPORT_ASSET_TIMEOUT_MS: "3000", CANVAS_EXPORT_PAGE_TIMEOUT_MS: "120000" }), { assetTimeoutMs: 3000, pageTimeoutMs: 120_000 });
  assert.equal(parseTimeoutMs("abc", 7), 7);
  assert.equal(parseTimeoutMs("-1", 7), 7);
  assert.equal(parseTimeoutMs(" ", 7), 7);
  assert.equal(parseTimeoutMs("0", 7), 0);
});

test("EXPORT_TIMEOUT → 504 с русским текстом (по code)", () => {
  const a = mapExportError({ code: "EXPORT_TIMEOUT", message: "asset timeout", details: { stage: "asset", assetId: "k1", nodeIds: ["n1"], timeoutMs: 15000 } });
  assert.equal(a?.status, 504);
  assert.equal(a?.message, "Экспорт прерван: картинка не загрузилась вовремя. Повторите позже (15 с).");
  assert.deepEqual(a?.payload, { code: "EXPORT_TIMEOUT", stage: "asset", nodeIds: ["n1"] });
  const p = mapExportError({ code: "EXPORT_TIMEOUT", details: { stage: "page", page: 2, frameId: "f2", timeoutMs: 60000 } });
  assert.equal(p?.status, 504);
  assert.match(p!.message, /^Экспорт прерван: страница PDF собиралась слишком долго.* \(60 с\)\. Страница 2\.$/);
  assert.deepEqual(p?.payload, { code: "EXPORT_TIMEOUT", stage: "page", page: 2, frameId: "f2" });
  assert.equal(mapExportError({ code: "EXPORT_TIMEOUT" })?.message, "Экспорт не уложился во время. Повторите позже.");
});

test("настоящий ExportTimeoutError пакета: зависший resolveAsset → 504", async () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const img = defaultNode("image", { parentId: pageId, index: generateKeyBetween(null, null), x: 0, y: 0, w: 50, h: 50, assetId: "hang" });
  insertNodes(doc, [img]);
  const t0 = Date.now();
  const e = await exportPngWithInfo(raw(doc), { fontFiles: [FONT], assetTimeoutMs: 80, resolveAsset: () => new Promise(() => {}) }).then(() => null, (x) => x);
  assert.ok(e instanceof ExportTimeoutError, String(e));
  assert.ok(Date.now() - t0 < 5000);
  const m = mapExportError(e);
  assert.equal(m?.status, 504);
  assert.equal(m?.payload.stage, "asset");
});

test("локальные шрифты: разбор имён и src/fonts", () => {
  assert.deepEqual(parseFontFile("/f/DejaVuSans.ttf"), { file: "/f/DejaVuSans.ttf", family: "DejaVu Sans", weight: 400, italic: false });
  assert.deepEqual(parseFontFile("/f/DejaVuSans-Bold.ttf")?.weight, 700);
  assert.deepEqual(parseFontFile("/f/DejaVuSans-BoldOblique.ttf"), { file: "/f/DejaVuSans-BoldOblique.ttf", family: "DejaVu Sans", weight: 700, italic: true });
  assert.deepEqual(parseFontFile("/f/DejaVuSans-ExtraLight.ttf")?.weight, 200);
  assert.deepEqual(parseFontFile("/f/Inter-SemiBold.ttf"), { file: "/f/Inter-SemiBold.ttf", family: "Inter", weight: 600, italic: false });
  assert.equal(parseFontFile("/f/readme.txt"), null);
  assert.equal(parseFontFile("/f/DejaVuSans-Condensed.ttf"), null);
  assert.equal(pdfStyleOf({ file: "", family: "x", weight: 700, italic: true }), "bolditalic");
  assert.equal(pdfStyleOf({ file: "", family: "x", weight: 500, italic: false }), "normal");
  const faces = scanFontDir(path.join(process.cwd(), "src/fonts"));
  assert.deepEqual(faces.map((f) => `${f.family} ${f.weight}${f.italic ? "i" : ""}`), ["DejaVu Sans 400", "DejaVu Sans 700"]);
});

test("PDF: веса 500/600 с кириллицей — сводятся к 400/700, без падения, с warning", async () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const fr = defaultNode("frame", { name: "Кадр", parentId: pageId, index: generateKeyBetween(null, null), x: 0, y: 0, w: 300, h: 120 });
  insertNodes(doc, [fr]);
  const k1 = generateKeyBetween(null, null);
  const t5 = defaultNode("text", { parentId: fr.id, index: k1, x: 10, y: 10, w: 200, h: 30, text: "Привет 500", style: { fontFamily: "DejaVu Sans", fontSize: 16, fontWeight: 500 } } as never);
  const t6 = defaultNode("text", { parentId: fr.id, index: generateKeyBetween(k1, null), x: 10, y: 50, w: 200, h: 30, text: "Привет 600", style: { fontFamily: "DejaVu Sans", fontSize: 16, fontWeight: 600 } } as never);
  insertNodes(doc, [t5, t6]);
  const all = [
    { family: "DejaVu Sans", data: new Uint8Array(readFileSync(FONT)) },
    { family: "DejaVu Sans", style: "bold" as const, data: new Uint8Array(readFileSync(path.join(process.cwd(), "src/fonts/DejaVuSans-Bold.ttf"))) },
  ];
  const warns: string[] = [];
  const pdf = await exportPdf(raw(doc), { fonts: all, onWarning: (w) => warns.push(w) });
  assert.ok(pdf.byteLength > 1000);
  assert.ok(!Buffer.from(pdf).toString("latin1").includes("/Times"), "без подстановки Times");
  assert.ok(warns.length >= 1, `warning о подмене веса: ${JSON.stringify(warns)}`);
});
