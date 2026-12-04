import assert from "node:assert/strict";
import { test } from "node:test";
import { readExportSettings } from "./export-spec";
import { isSliceNode, regionNode } from "./region-tool";

test("секция получает следующий номер и тип section", () => {
  const drawn = regionNode("section", [{ type: "section" }, { type: "frame" }, { type: "section" }]);
  assert.equal(drawn.type, "section");
  assert.equal(drawn.extra.name, "Секция 3");
  assert.equal(drawn.extra.sectionColor, "#7C3AED");
  assert.equal(drawn.extra.slice, undefined);
});

test("срез — прямоугольник с полем slice, обычный прямоугольник не считается", () => {
  const nodes = [{ type: "rect" }, { type: "rect", slice: true }, { type: "frame" }];
  const drawn = regionNode("slice", nodes);
  assert.equal(drawn.type, "rect");
  assert.equal(drawn.extra.name, "Срез 2");
  assert.equal(drawn.extra.slice, true);
  assert.deepEqual(drawn.extra.fills, []);
  const stroke = drawn.extra.strokes?.[0];
  assert.equal(stroke?.color, "#0D99FF");
  assert.deepEqual(stroke?.dash, [4, 3]);
  assert.equal(isSliceNode(drawn.extra), true);
  const rows = readExportSettings(drawn.extra.exportSettings);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].format, "png");
  assert.equal(rows[0].scale, 1);
  assert.equal(rows[0].constraint, "scale");
  assert.equal(isSliceNode({ slice: false }), false);
  assert.equal(isSliceNode(null), false);
});
