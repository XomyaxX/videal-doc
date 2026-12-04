import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { sceneToSvg } from "@videal-doc/canvas-export-import";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, updateNode } from "@/lib/canvas-ydoc";
import {
  copyTarget,
  defaultExportSetting,
  exportFileName,
  exportPreview,
  isValidSvg,
  suggestedSuffix,
  outputSize,
  planExport,
  readExportSettings,
  svgSized,
  type ExportNodeInfo,
  type ExportSetting,
} from "./export-spec";

function node(partial: Partial<ExportNodeInfo> & Pick<ExportNodeInfo, "id" | "type">): ExportNodeInfo {
  return {
    name: partial.name ?? partial.id,
    parentId: partial.parentId ?? null,
    index: partial.index ?? "a0",
    w: partial.w ?? 100,
    h: partial.h ?? 50,
    visible: partial.visible,
    exportSettings: partial.exportSettings,
    ...partial,
  };
}

function setting(partial: Partial<ExportSetting> & Pick<ExportSetting, "format">): ExportSetting {
  return { ...defaultExportSetting(partial.id ?? "s"), ...partial };
}

test("размер: масштаб 2× и ширина", () => {
  assert.deepEqual(outputSize(100, 50, { constraint: "scale", scale: 2, width: 1 }), { width: 200, height: 100, scale: 2 });
  assert.deepEqual(outputSize(100, 40, { constraint: "width", scale: 1, width: 50 }), { width: 50, height: 20, scale: 0.5 });
  assert.deepEqual(outputSize(0, 0, { constraint: "scale", scale: 0.5, width: 1 }), { width: 1, height: 1, scale: 0.5 });
  assert.equal(outputSize(10, 10, { constraint: "scale", scale: 3, width: 1 }).width, 30);
  assert.equal(outputSize(10, 10, { constraint: "scale", scale: 4, width: 1 }).width, 40);
});

test("превью строки: имя, пиксели и подсказка суффикса", () => {
  const png = setting({ format: "png", scale: 2, suffix: "" });
  assert.deepEqual(exportPreview("Обложка", 100, 40, png), { fileName: "Обложка@2x.png", width: 200, height: 80 });
  assert.equal(suggestedSuffix(png), "@2x");
  assert.equal(suggestedSuffix(setting({ format: "png", scale: 1, suffix: "@x" })), "");
  assert.equal(suggestedSuffix(setting({ format: "jpg", constraint: "width", width: 320, suffix: "" })), "@w320");
  assert.equal(exportPreview("A/B", 10, 10, setting({ format: "svg", suffix: "-icon" })).fileName, "A_B-icon.svg");
});

test("имя файла: суффикс, авто @2x, ширина, запрещённые символы, коллизии", () => {
  const used = new Set<string>();
  assert.equal(exportFileName("Обложка", setting({ format: "png", scale: 1, suffix: "" }), used), "Обложка.png");
  assert.equal(exportFileName("Обложка", setting({ format: "png", scale: 2, suffix: "" }), used), "Обложка@2x.png");
  assert.equal(exportFileName("Обложка", setting({ format: "png", scale: 2, suffix: "@2x" }), used), "Обложка@2x-2.png");
  assert.equal(exportFileName("A/B:C", setting({ format: "jpg", constraint: "width", width: 320, suffix: "" }), used), "A_B_C@w320.jpg");
  assert.equal(exportFileName("Иконка", setting({ format: "svg", suffix: "-icon" }), used), "Иконка-icon.svg");
  assert.equal(exportFileName("Кадр", setting({ format: "pdf", scale: 0.5, suffix: "" }), used), "Кадр@0.5x.pdf");
});

test("чтение настроек отбрасывает мусор, масштаб притягивается к ряду Figma", () => {
  const rows = readExportSettings([
    { id: "ok", constraint: "scale", scale: 2.2, width: 10, format: "svg", suffix: "a/b" },
    { format: "gif" },
    null,
    { format: "png", constraint: "width", width: 80, suffix: "@retina" },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].scale, 2);
  assert.equal(rows[0].suffix, "ab");
  assert.equal(rows[1].constraint, "width");
  assert.equal(rows[1].width, 80);
  assert.deepEqual(readExportSettings(undefined), []);
});

test("план: выделение, вложенный ребёнок не дублируется, несколько фреймов — несколько файлов", () => {
  const page = node({ id: "page", type: "page", parentId: null, w: 0, h: 0 });
  const frame = node({ id: "f", type: "frame", name: "Макет", parentId: "page", index: "a0", w: 200, h: 100 });
  const rect = node({ id: "r", type: "rect", name: "Кнопка", parentId: "f", index: "a0", w: 80, h: 40 });
  const frame2 = node({
    id: "f2",
    type: "frame",
    name: "Второй",
    parentId: "page",
    index: "a1",
    w: 10,
    h: 20,
    exportSettings: [setting({ id: "a", format: "png", scale: 2, suffix: "" }), setting({ id: "b", format: "svg", suffix: "-mini" })],
  });
  const nodes = [page, frame, rect, frame2];
  const both = planExport({ nodes, selectedIds: ["f", "r", "f2"], pageId: "page", title: "Файл/1" });
  assert.deepEqual(both.files.map((f) => f.nodeId), ["f", "f2", "f2"]);
  assert.equal(both.files[0].fileName, "Макет.png");
  assert.equal(both.files[0].width, 200);
  assert.equal(both.files[1].fileName, "Второй@2x.png");
  assert.equal(both.files[1].width, 20);
  assert.equal(both.files[1].height, 40);
  assert.equal(both.files[2].fileName, "Второй-mini.svg");
  assert.equal(both.zipName, "Файл_1-export.zip");
  const none = planExport({ nodes, selectedIds: [], pageId: "page", title: "Файл" });
  assert.deepEqual(none.files.map((f) => f.fileName), ["Второй@2x.png", "Второй-mini.svg"]);
  const bare = planExport({
    nodes: [page, frame, node({ id: "f2b", type: "frame", name: "Второй", parentId: "page", index: "a1" })],
    selectedIds: [],
    pageId: "page",
    title: "Файл",
  });
  assert.deepEqual(bare.files.map((f) => f.fileName), ["Макет.png", "Второй.png"]);
  assert.deepEqual(copyTarget(nodes, ["f"], "page"), { rootId: "f" });
  assert.deepEqual(copyTarget(nodes, ["r"], "page"), { nodeIds: ["r"] });
  assert.deepEqual(copyTarget(nodes, [], "page"), { rootId: "page" });
});

test("срез страницы попадает в экспорт, скрытый и чужой — нет", () => {
  const page = node({ id: "page", type: "page", parentId: null, w: 0, h: 0 });
  const other = node({ id: "other", type: "page", parentId: null, index: "a1", w: 0, h: 0 });
  const frame = node({ id: "f", type: "frame", name: "Макет", parentId: "page", index: "a0", w: 200, h: 100 });
  const bare = node({ id: "bare", type: "frame", name: "Пустой", parentId: "page", index: "a2", w: 10, h: 10 });
  const slice = node({
    id: "s",
    type: "rect",
    name: "Иконка",
    parentId: "f",
    index: "a1",
    w: 40,
    h: 30,
    slice: true,
    exportSettings: [setting({ id: "a", format: "png", scale: 2, suffix: "" })],
  });
  const hidden = node({ id: "h", type: "rect", name: "Скрыт", parentId: "page", index: "a3", w: 8, h: 8, slice: true, visible: false });
  const foreign = node({ id: "fs", type: "rect", name: "Чужой", parentId: "other", index: "a0", w: 12, h: 12, slice: true });
  const custom = node({
    id: "c",
    type: "frame",
    name: "Свой",
    parentId: "page",
    index: "a4",
    w: 16,
    h: 16,
    exportSettings: [setting({ id: "b", format: "svg", suffix: "" })],
  });
  const nodes = [page, other, frame, bare, slice, hidden, foreign, custom];
  const none = planExport({ nodes, selectedIds: [], pageId: "page", title: "Файл" });
  assert.deepEqual(none.files.map((f) => f.fileName), ["Свой.svg", "Иконка@2x.png"]);
  assert.equal(none.files[1].width, 80);
  assert.equal(none.files[1].height, 60);
  const picked = planExport({ nodes, selectedIds: ["s"], pageId: "page", title: "Файл" });
  assert.deepEqual(picked.files.map((f) => f.nodeId), ["s"]);
  const plain = planExport({
    nodes: [page, frame, node({ id: "s2", type: "rect", name: "Метка", parentId: "page", index: "a5", w: 20, h: 10, slice: true })],
    selectedIds: [],
    pageId: "page",
    title: "Файл",
  });
  assert.deepEqual(plain.files.map((f) => f.fileName), ["Макет.png", "Метка.png"]);
});

test("пустая страница без фреймов — нечего экспортировать", () => {
  const plan = planExport({
    nodes: [node({ id: "page", type: "page", parentId: null })],
    selectedIds: [],
    pageId: "page",
    title: "",
  });
  assert.equal(plan.files.length, 0);
  assert.equal(plan.zipName, "design-export.zip");
});

test("SVG экспорта валиден, svgSized меняет только размер", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("frame", { id: "f", parentId: pageId, name: "Макет", x: 0, y: 0, w: 200, h: 100 }),
    defaultNode("rect", { id: "r", parentId: "f", x: 10, y: 10, w: 80, h: 40, fills: [{ type: "solid", color: "#3366CC" }] }),
  ]);
  const nodes: Record<string, unknown> = {};
  for (const [id, n] of Object.entries(docToSnapshot(doc).nodes)) nodes[id] = n;
  const svg = sceneToSvg({ nodes } as never, { rootId: "f", xmlDeclaration: true });
  assert.equal(isValidSvg(svg), true);
  assert.doesNotMatch(svg, /<script/i);
  const sized = svgSized(svg, 400, 200);
  assert.equal(isValidSvg(sized), true);
  assert.match(sized, /<svg\b[^>]*\bwidth="400"/);
  assert.match(sized, /\bheight="200"/);
  assert.equal(isValidSvg("<svg></svg>"), false);
  assert.equal(isValidSvg('<svg width="1" height="1"><script></script></svg>'), false);
});

test("настройки экспорта пишутся в узел и не требуются старому документу", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("rect", { id: "r", parentId: pageId, index: "a0", name: "Кнопка", w: 80, h: 40 })]);
  assert.deepEqual(readExportSettings(docToSnapshot(doc).nodes.r.exportSettings), []);
  updateNode(doc, "r", {
    exportSettings: [setting({ id: "e1", format: "png", scale: 3, suffix: "@3x" })],
  });
  const back = readExportSettings(docToSnapshot(doc).nodes.r.exportSettings);
  assert.equal(back.length, 1);
  assert.equal(back[0].scale, 3);
  assert.equal(back[0].suffix, "@3x");
  assert.equal(back[0].format, "png");
});
