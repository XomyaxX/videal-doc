import assert from "node:assert/strict";
import { test } from "node:test";
import { parseZoomPercent, zoomLabel } from "./zoom-menu";

test("подпись масштаба округляет процент", () => {
  assert.equal(zoomLabel(1), "100%");
  assert.equal(zoomLabel(0.5), "50%");
  assert.equal(zoomLabel(1.234), "123%");
  assert.equal(zoomLabel(0.001), "2%");
  assert.equal(zoomLabel(1000), "25600%");
});

test("поле процента: запятая, знак процента, пустое и пределы", () => {
  assert.equal(parseZoomPercent("100"), 1);
  assert.equal(parseZoomPercent(" 50% "), 0.5);
  assert.equal(parseZoomPercent("50,5"), 0.505);
  assert.equal(parseZoomPercent(""), null);
  assert.equal(parseZoomPercent("0"), null);
  assert.equal(parseZoomPercent("-10"), null);
  assert.equal(parseZoomPercent("нет"), null);
  assert.equal(parseZoomPercent("0,5"), 0.02);
  assert.equal(parseZoomPercent("1000000"), 256);
});
