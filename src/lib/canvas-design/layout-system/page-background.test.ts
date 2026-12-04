import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode } from "../../canvas-ydoc";
import { pageBackgroundClear, pageBackgroundColor, pageBackgroundPatch } from "./page-background";

test("новая страница без заливки остаётся на цвете темы", () => {
  const page = defaultNode("page", { id: "p" });
  assert.equal(pageBackgroundColor(page), null);
  assert.deepEqual(page.fills, []);
  assert.equal(pageBackgroundColor(defaultNode("rect", { id: "r" })), null);
  assert.equal(pageBackgroundColor(null), null);
});

test("сплошная заливка страницы читается и пишется одним цветом", () => {
  const hidden = defaultNode("page", {
    id: "p",
    fills: [
      { type: "solid", color: "#ff0000", visible: false },
      { type: "linear", angle: 90, stops: [{ offset: 0, color: "#111111" }, { offset: 1, color: "#FFFFFF" }] },
      { type: "solid", color: "#00aa00" },
    ],
  });
  assert.equal(pageBackgroundColor(hidden), "#00AA00");
  assert.equal(pageBackgroundColor(defaultNode("page", { id: "p", fills: [{ type: "solid", color: "#abc" }] })), null);
  const page = defaultNode("page", { id: "p", fills: [{ type: "solid", color: "#aabbcc" }] });
  assert.equal(pageBackgroundColor(page), "#AABBCC");
  assert.deepEqual(pageBackgroundPatch("  #00ff11 "), { fills: [{ type: "solid", color: "#00FF11" }] });
  assert.equal(pageBackgroundPatch("красный"), null);
  assert.deepEqual(pageBackgroundClear(), { fills: [] });
  assert.equal(pageBackgroundColor({ ...page, ...pageBackgroundClear() }), null);
});
