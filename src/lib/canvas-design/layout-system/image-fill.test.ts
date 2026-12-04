import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEXT_STYLE, defaultNode, type Paint } from "@/lib/canvas-ydoc";
import { switchGradient } from "./gradient";
import { switchFill } from "./image-fill";
import { paintColor, textFillPatch } from "./text-paint";

test("тип картинка хранит пустой файл и fill, повтор сохраняет файл", () => {
  const solid: Paint = { type: "solid", color: "#112233", opacity: 0.4, visible: false };
  const image = switchFill(solid, "image");
  assert.equal(image.type, "image");
  if (image.type !== "image") return;
  assert.equal(image.assetId, "");
  assert.equal(image.fit, "fill");
  assert.equal(image.opacity, 0.4);
  assert.equal(image.visible, false);

  const kept = switchFill({ type: "image", assetId: "a1", fit: "crop", opacity: 0.2 }, "image");
  assert.equal(kept.type, "image");
  if (kept.type !== "image") return;
  assert.equal(kept.assetId, "a1");
  assert.equal(kept.fit, "crop");
  assert.equal(kept.opacity, 0.2);

  const back = switchFill(kept, "solid");
  assert.equal(back.type, "solid");
  if (back.type === "solid") {
    assert.equal(back.color, "#D9D9D9");
    assert.equal(back.opacity, 0.2);
  }
  assert.deepEqual(switchFill(solid, "radial"), switchGradient(solid, "radial"));
  assert.equal(switchGradient(solid, "image").type, "solid");
  assert.equal(switchFill(solid, "nope"), solid);
});

test("картинка на тексте не пишет цвет и не затирает style.color", () => {
  const n = defaultNode("text", { id: "t", style: { ...DEFAULT_TEXT_STYLE, color: "#111111" } });
  const image = switchFill({ type: "solid", color: "#111111" }, "image");
  assert.equal(paintColor([image]), null);
  const patch = textFillPatch(n, [image]);
  assert.equal(patch.style?.color, "#111111");
  assert.equal(patch.fills?.[0]?.type, "image");
});
