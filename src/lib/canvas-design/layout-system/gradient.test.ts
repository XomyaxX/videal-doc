import { test } from "node:test";
import assert from "node:assert/strict";
import { conicRadians, diamondT, gradientStops, radialCircle, stopColor, switchGradient } from "./gradient";
import type { Paint } from "@/lib/canvas-ydoc";

test("угол конуса: 90° смотрит вправо, 180° — вниз", () => {
  assert.equal(conicRadians(90), 0);
  assert.ok(Math.abs(conicRadians(180) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(conicRadians(undefined) - Math.PI / 2) < 1e-9);
});

test("радиальный круг: без полей — центр и охват как раньше, с полями — доли", () => {
  const def = radialCircle(100, 40);
  assert.equal(def.cx, 50);
  assert.equal(def.cy, 20);
  assert.equal(def.r, 50);
  const custom = radialCircle(100, 40, { x: 0, y: 1 }, { x: 0.25, y: 0.1 });
  assert.equal(custom.cx, 0);
  assert.equal(custom.cy, 40);
  assert.equal(custom.r, 25);
});

test("ромб: центр 0, середина стороны 1, угол не больше 1", () => {
  assert.equal(diamondT(50, 20, 100, 40), 0);
  assert.equal(diamondT(100, 20, 100, 40), 1);
  assert.equal(diamondT(75, 20, 100, 40), 0.5);
  assert.equal(diamondT(100, 40, 100, 40), 1);
  assert.equal(diamondT(50, 0, 100, 40, { x: 0, y: 0 }, { x: 1, y: 1 }), 0.5);
});

test("цвет между остановками и смена типа заливки", () => {
  const stops = gradientStops({ stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#FFFFFF" }], opacity: 0.5 });
  const mid = stopColor(stops, 0.5);
  assert.equal(mid.r, 128);
  assert.equal(mid.a, 0.5);
  const solid: Paint = { type: "solid", color: "#112233", opacity: 0.8 };
  const radial = switchGradient(solid, "radial");
  assert.equal(radial.type, "radial");
  if (radial.type === "radial") {
    assert.equal(radial.stops[0].color, "#112233");
    assert.equal(radial.angle, 180);
    assert.equal(radial.opacity, 0.8);
  }
  const angular = switchGradient(radial, "angular");
  assert.equal(angular.type, "angular");
  if (angular.type === "angular") assert.equal(angular.stops[1].color, "#FFFFFF");
  const back = switchGradient(angular, "solid");
  assert.equal(back.type, "solid");
  if (back.type === "solid") assert.equal(back.color, "#112233");
  assert.equal(switchGradient(solid, "image").type, "solid");
});
