import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, defaultNode, type NodeData } from "@/lib/canvas-ydoc";
import {
  DEFAULT_SECTION_COLOR,
  SECTION_COLORS,
  sectionColorOf,
  sectionCreateParent,
  sectionLabel,
  sectionNamePatch,
} from "./section-props";

function scene(): ReturnType<typeof buildIndex> {
  const page = defaultNode("page", { id: "page", index: "a0", w: 0, h: 0 });
  const other = defaultNode("page", { id: "other", index: "a1", w: 0, h: 0 });
  const outer = defaultNode("section", { id: "outer", parentId: "page", index: "a0", x: 0, y: 0, w: 400, h: 400, name: "Внешняя" });
  const inner = defaultNode("section", { id: "inner", parentId: "outer", index: "a0", x: 50, y: 50, w: 100, h: 100, name: "Внутренняя" });
  const frame = defaultNode("frame", { id: "frame", parentId: "inner", index: "a0", x: 10, y: 10, w: 40, h: 40, name: "Фрейм" });
  const top = defaultNode("frame", { id: "top", parentId: "page", index: "a1", x: 0, y: 0, w: 800, h: 600, name: "Верхний" });
  const hidden = defaultNode("section", { id: "hidden", parentId: "page", index: "a2", x: 500, y: 0, w: 80, h: 80, visible: false });
  const locked = defaultNode("section", { id: "locked", parentId: "page", index: "a3", x: 500, y: 100, w: 80, h: 80, locked: true });
  const foreign = defaultNode("section", { id: "foreign", parentId: "other", index: "a0", x: 0, y: 0, w: 900, h: 900 });
  const nodes: Record<string, NodeData> = { page, other, outer, inner, frame, top, hidden, locked, foreign };
  return buildIndex(nodes);
}

test("цвет метки из палитры, чужой и пустой — фиолетовый по умолчанию", () => {
  assert.equal(new Set(SECTION_COLORS.map((item) => item.color)).size, SECTION_COLORS.length);
  assert.equal(SECTION_COLORS.length, 8);
  assert.equal(DEFAULT_SECTION_COLOR, "#7C3AED");
  assert.equal(sectionColorOf(null), DEFAULT_SECTION_COLOR);
  assert.equal(sectionColorOf({}), DEFAULT_SECTION_COLOR);
  assert.equal(sectionColorOf({ sectionColor: "#112233" }), DEFAULT_SECTION_COLOR);
  assert.equal(sectionColorOf({ sectionColor: "#0d99ff" }), "#0D99FF");
});

test("имя секции обрезается, пустое не записывается", () => {
  assert.equal(sectionNamePatch("  Макеты  "), "Макеты");
  assert.equal(sectionNamePatch("   "), null);
  assert.equal(sectionNamePatch("я".repeat(250))?.length, 200);
  assert.equal(sectionLabel({ name: "  Обложка " }), "Обложка");
  assert.equal(sectionLabel({}), "Секция");
  assert.equal(sectionLabel({ name: "  " }), "Секция");
});

test("новый объект внутри секции становится её ребёнком, фрейм внутри секции важнее", () => {
  const ix = scene();
  assert.equal(sectionCreateParent(ix, "page", { x: 10, y: 10 }, "page"), "outer");
  assert.equal(sectionCreateParent(ix, "page", { x: 55, y: 55 }, "page"), "inner");
  assert.equal(sectionCreateParent(ix, "page", { x: 70, y: 70 }, "page"), "frame");
  assert.equal(sectionCreateParent(ix, "page", { x: 70, y: 70 }, "top"), "top");
  assert.equal(sectionCreateParent(ix, "page", { x: 450, y: 10 }, "page"), "page");
  assert.equal(sectionCreateParent(ix, "page", { x: 500, y: 10 }, "page"), "page");
  assert.equal(sectionCreateParent(ix, "page", { x: 510, y: 110 }, "page"), "page");
  assert.equal(sectionCreateParent(ix, "page", { x: 0, y: 0 }, "page"), "outer");
  assert.equal(sectionCreateParent(ix, "page", { x: 400, y: 400 }, "page"), "outer");
});
