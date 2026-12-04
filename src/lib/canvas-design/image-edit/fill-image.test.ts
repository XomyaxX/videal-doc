import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, updateNode } from "../../canvas-ydoc";
import {
  imageFillDrawPlan,
  nextFillRotation,
  orientedPixelSize,
  patchImageFill,
  quarterRotation,
  readImageFill,
} from "./fill-image";

test("чужая заливка не читается как картинка", () => {
  assert.equal(readImageFill(null), null);
  assert.equal(readImageFill({ type: "solid", color: "#fff" }), null);
});

test("заливка: режим, плитка, поворот на 90 и прозрачность", () => {
  const fill = readImageFill({
    type: "image",
    assetId: "a",
    fit: "tile",
    tileScale: 50,
    fillRotation: -90,
    opacity: 2,
    visible: false,
  });
  assert.ok(fill);
  assert.equal(fill.assetId, "a");
  assert.equal(fill.fit, "tile");
  assert.equal(fill.tileScale, 50);
  assert.equal(fill.rotation, 270);
  assert.equal(fill.opacity, 1);
  assert.equal(fill.visible, false);
});

test("поворот заливки встаёт на четверти", () => {
  assert.equal(quarterRotation(undefined), 0);
  assert.equal(quarterRotation("нет"), 0);
  assert.equal(quarterRotation(45), 90);
  assert.equal(quarterRotation(360), 0);
  assert.equal(quarterRotation(-90), 270);
  assert.equal(nextFillRotation(270, 90), 0);
  assert.deepEqual(orientedPixelSize(200, 100, 90), { w: 100, h: 200 });
  assert.deepEqual(orientedPixelSize(200, 100, 180), { w: 200, h: 100 });
});

test("после поворота на 90 широкий кадр вписывается вертикальной полосой", () => {
  const fill = readImageFill({ type: "image", assetId: "a", fit: "fit", fillRotation: 90 });
  assert.ok(fill);
  const plan = imageFillDrawPlan({ fill, imgW: 200, imgH: 100, nodeW: 100, nodeH: 100 });
  assert.deepEqual(plan, { kind: "contain", x: 25, y: 0, w: 50, h: 100 });
});

test("обрезка без своей укладки — заполнение повёрнутого кадра", () => {
  const fill = readImageFill({ type: "image", assetId: "a", fit: "crop", fillRotation: 90 });
  assert.ok(fill);
  const plan = imageFillDrawPlan({ fill, imgW: 200, imgH: 100, nodeW: 100, nodeH: 100 });
  assert.deepEqual(plan, { kind: "place", place: { ox: 0, oy: -0.5, sw: 1, sh: 2, rotation: 0 } });
});

test("плитка не теряет масштаб из-за поворота", () => {
  const fill = readImageFill({ type: "image", assetId: "a", fit: "tile", tileScale: "x", fillRotation: 90 });
  assert.ok(fill);
  assert.equal(fill.tileScale, 100);
  const plan = imageFillDrawPlan({ fill, imgW: 200, imgH: 100, nodeW: 100, nodeH: 100 });
  assert.deepEqual(plan, { kind: "tile", scale: 1 });
});

test("патч заливки не портит соседние и снимает нули", () => {
  const fills = [
    { type: "solid", color: "#fff" },
    { type: "image", assetId: "a", fit: "fill", adjustments: { exposure: 10 } },
  ];
  let next = patchImageFill(fills, 1, {
    fit: "tile",
    tileScale: 80,
    fillRotation: 90,
    adjustments: null,
    imageCrop: { ox: 0.1, oy: 0, sw: 1, sh: 1, rotation: 0 },
  });
  assert.ok(next);
  assert.equal(next.fills[0], fills[0]);
  assert.equal(fills[1].fit, "fill");
  const row = next.fills[1] as Record<string, unknown>;
  assert.equal(row.fit, "tile");
  assert.equal(row.tileScale, 80);
  assert.equal(row.fillRotation, 90);
  assert.equal(row.assetId, "a");
  assert.equal("adjustments" in row, false);
  assert.equal(patchImageFill(fills, 0, { fit: "fit" }), null);
  for (let i = 0; i < 3; i++) {
    const cur = (next.fills[1] as { fillRotation?: number }).fillRotation;
    const stepped = patchImageFill(next.fills, 1, { fillRotation: nextFillRotation(cur, 90) });
    assert.ok(stepped);
    next = stepped;
  }
  assert.equal("fillRotation" in (next.fills[1] as object), false);
  const hundred = patchImageFill(next.fills, 1, { tileScale: 100 });
  assert.ok(hundred);
  assert.equal("tileScale" in (hundred.fills[1] as object), false);
});

test("неизвестный режим заливки рисуется как заполнить", () => {
  const fill = readImageFill({ type: "image", assetId: "a", fit: "cover" });
  assert.equal(fill?.fit, "fill");
});

test("поля заливки-картинки доходят до снимка документа", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [defaultNode("rect", { id: "r", parentId: pageId })]);
  const patched = patchImageFill([{ type: "image", assetId: "a", fit: "fill" }], 0, {
    fit: "tile",
    tileScale: 40,
    fillRotation: 90,
    adjustments: { exposure: 10, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
  });
  assert.ok(patched);
  updateNode(doc, "r", { fills: patched.fills });
  const back = docToSnapshot(doc).nodes.r.fills[0] as Record<string, unknown>;
  assert.equal(back.type, "image");
  assert.equal(back.assetId, "a");
  assert.equal(back.fit, "tile");
  assert.equal(back.tileScale, 40);
  assert.equal(back.fillRotation, 90);
  assert.equal((back.adjustments as { exposure: number }).exposure, 10);
});
