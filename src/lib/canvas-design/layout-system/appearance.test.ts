import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode } from "../../canvas-ydoc";
import { appearancePatches, nextVisible, readBlend } from "./appearance";

function rect(id: string, partial: Record<string, unknown> = {}) {
  return defaultNode("rect", { id, parentId: "page", ...partial });
}

test("режим наложения: известные читаются, чужой становится обычным и не пишется", () => {
  assert.equal(readBlend("multiply"), "multiply");
  assert.equal(readBlend("pass-through"), "normal");
  assert.equal(readBlend(undefined), "normal");
  const n = rect("a");
  assert.deepEqual(appearancePatches([n], "blend", "screen").a, { blendMode: "screen" });
  assert.deepEqual(appearancePatches([n], "blend", "неизвестно"), {});
  const locked = rect("b", { locked: true });
  assert.deepEqual(appearancePatches([locked], "blend", "overlay"), {});
});

test("видимость: смешанное выделение следующим шагом показывается", () => {
  const shown = rect("a");
  const hidden = rect("b", { visible: false });
  assert.equal(nextVisible([shown, hidden]), true);
  assert.equal(nextVisible([shown]), false);
  const patches = appearancePatches([shown, hidden], "visible", false);
  assert.equal(patches.a.visible, false);
  assert.equal(patches.b.visible, false);
  assert.equal(appearancePatches([defaultNode("page", { id: "p" })], "visible", false).p, undefined);
});
