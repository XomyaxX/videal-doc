import { test } from "node:test";
import assert from "node:assert/strict";
import { containBox, coverSource, cropSource, imageDrawPlan, tilePatternScale, tileScaleOf } from "./fit-mode";

test("заполнить: широкий кадр 200×100 в квадрате 100 обрезает бока", () => {
  assert.deepEqual(coverSource(200, 100, 100, 100), { x: 50, y: 0, w: 100, h: 100 });
});

test("вписать: 200×100 в квадрате 100 лежит полосой по центру", () => {
  assert.deepEqual(containBox(200, 100, 100, 100), { x: 0, y: 25, w: 100, h: 50 });
});

test("обрезка без нормы совпадает с заполнением", () => {
  const cover = coverSource(200, 100, 100, 100);
  assert.deepEqual(cropSource(200, 100, 100, 100, null), cover);
  const plan = imageDrawPlan({ fit: "crop", imgW: 200, imgH: 100, nodeW: 100, nodeH: 100 });
  assert.deepEqual(plan, { kind: "place", place: { ox: -0.5, oy: 0, sw: 2, sh: 1, rotation: 0 } });
});

test("обрезка по норме и зажим окна внутрь файла", () => {
  assert.deepEqual(cropSource(200, 100, 100, 100, { x: 0, y: 0, w: 0.5, h: 1 }), { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual(cropSource(200, 100, 100, 100, { x: 0.9, y: -1, w: 0.5, h: 2 }), { x: 100, y: 0, w: 100, h: 100 });
});

test("заполнить не смотрит на норму обрезки", () => {
  const plan = imageDrawPlan({
    fit: "fill",
    imgW: 200,
    imgH: 100,
    nodeW: 100,
    nodeH: 100,
    crop: { x: 0, y: 0, w: 0.5, h: 1 },
  });
  assert.deepEqual(plan, { kind: "frame", crop: { x: 50, y: 0, width: 100, height: 100 } });
});

test("плитка: 100% = 1, 50% = 0.5, мусор и края зажимаются", () => {
  assert.equal(tileScaleOf(undefined), 100);
  assert.equal(tileScaleOf("нет"), 100);
  assert.equal(tilePatternScale(50), 0.5);
  assert.equal(tilePatternScale(0), 0.01);
  assert.equal(tilePatternScale(9999), 4);
  const plan = imageDrawPlan({ fit: "tile", imgW: 200, imgH: 100, nodeW: 100, nodeH: 100, tileScale: 50 });
  assert.deepEqual(plan, { kind: "tile", scale: 0.5 });
});

test("неизвестный режим рисуется как заполнить", () => {
  const plan = imageDrawPlan({ fit: "cover", imgW: 20, imgH: 20, nodeW: 20, nodeH: 20 });
  assert.equal(plan.kind, "frame");
});
