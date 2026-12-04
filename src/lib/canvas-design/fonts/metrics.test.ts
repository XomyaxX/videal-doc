import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TEXT_STYLE, type TextStyle } from "@/lib/canvas-ydoc";
import {
  expandNodeMetrics,
  expandStyle,
  letterPercentToPx,
  letterPxToPercent,
  lineHeightRatio,
  setLineHeightMode,
} from "./metrics";

const base = (): TextStyle => ({ ...DEFAULT_TEXT_STYLE, fontSize: 20, lineHeight: "auto" });

test("интерлиньяж: auto, пиксели и проценты", () => {
  assert.equal(lineHeightRatio(base()), 1.2);
  assert.equal(lineHeightRatio({ ...base(), lineHeight: 30 }), 1.5);
  assert.equal(lineHeightRatio({ ...base(), lineHeight: 150, lineHeightUnit: "percent" }), 1.5);
  assert.equal(lineHeightRatio({ ...base(), lineHeight: 30, lineHeightUnit: "px" }), 1.5);
});

test("трекинг: проценты на экране, в документе пиксели", () => {
  assert.equal(letterPxToPercent(2, 20), 10);
  assert.equal(letterPercentToPx(10, 20), 2);
});

test("смена единицы интерлиньяжа не сдвигает auto-документы в пиксели без запроса", () => {
  const px = setLineHeightMode({ ...base(), lineHeight: 30 }, "percent");
  assert.equal(px.lineHeight, 150);
  assert.equal(px.lineHeightUnit, "percent");
  const back = setLineHeightMode({ ...base(), ...px }, "px");
  assert.equal(back.lineHeight, 30);
  assert.equal(back.lineHeightUnit, "px");
  const auto = setLineHeightMode(base(), "auto");
  assert.equal(auto.lineHeight, "auto");
});

test("экспорт: проценты становятся пикселями на копии, старый документ не трогаем", () => {
  const node = {
    id: "t",
    style: { ...base(), lineHeight: 150, lineHeightUnit: "percent" as const },
    runs: [
      { start: 0, end: 2, style: { fontSize: 40 } },
      { start: 2, end: 4, style: { lineHeight: 200, lineHeightUnit: "percent" as const, fontSize: 10 } },
    ],
  };
  const out = expandNodeMetrics(node);
  assert.equal(node.style.lineHeight, 150);
  assert.equal(out.style?.lineHeight, 30);
  assert.equal(out.style?.lineHeightUnit, undefined);
  assert.equal(out.runs?.[0].style.lineHeight, 60);
  assert.equal(out.runs?.[1].style.lineHeight, 20);
  assert.equal(out.runs?.[1].style.lineHeightUnit, undefined);
  const old = expandNodeMetrics({ style: { ...base(), lineHeight: 30 } });
  assert.equal(old.style?.lineHeight, 30);
  assert.equal(expandStyle({ ...base(), lineHeight: "auto" }).lineHeight, "auto");
});
