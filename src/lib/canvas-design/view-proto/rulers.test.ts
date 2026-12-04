import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTick, rulerHighlight, rulerStep, rulerTicks } from "./rulers";

test("шаг линейки держит крупные деления в читаемом экранном интервале", () => {
  for (const scale of [0.25, 0.5, 1, 2, 4, 10]) {
    const { major } = rulerStep(scale);
    const px = major * scale;
    assert.ok(px >= 40 && px <= 160, `scale ${scale}: ${px}px`);
  }
});

test("деления совпадают с миром, подписи только на крупных, нуль на месте", () => {
  const ticks = rulerTicks(80, 1, 500, 20);
  assert.ok(ticks.length > 4);
  const zero = ticks.find((t) => t.world === 0);
  assert.ok(zero);
  assert.equal(zero.screen, 80);
  assert.equal(zero.label, "0");
  const majors = ticks.filter((t) => t.major);
  assert.ok(majors.every((t) => t.label !== null));
  assert.ok(ticks.filter((t) => !t.major).every((t) => t.label === null));
  const { major } = rulerStep(1);
  for (let i = 1; i < majors.length; i++) {
    assert.ok(Math.abs(majors[i].screen - majors[i - 1].screen - major) < 0.01);
    assert.ok(Math.abs(majors[i].world / major - Math.round(majors[i].world / major)) < 1e-6);
  }
  assert.ok(ticks.every((t) => Math.abs(t.screen - (t.world * 1 + 80)) < 1e-6));
  assert.ok(ticks.every((t) => t.screen >= 20 - 0.5));
});

test("при крупном масштабе деления не пропадают и не уезжают", () => {
  const ticks = rulerTicks(40, 2, 800, 20);
  assert.ok(ticks.some((t) => t.major && t.label));
  assert.equal(formatTick(0.5), "0.5");
  assert.equal(formatTick(-0), "0");
});

test("подсветка выделения на линейке и обрезка краями", () => {
  assert.deepEqual(rulerHighlight(10, 110, 80, 1, 400, 20), { x: 90, w: 100 });
  assert.deepEqual(rulerHighlight(110, 10, 80, 1, 400, 20), { x: 90, w: 100 });
  assert.equal(rulerHighlight(-500, -400, 0, 1, 300, 20), null);
  assert.deepEqual(rulerHighlight(-10, 30, 0, 1, 200, 20), { x: 20, w: 10 });
  const zoom = rulerHighlight(0, 40, 10, 2, 300, 20);
  assert.deepEqual(zoom, { x: 20, w: 70 });
});

test("на отрицательной оси крупные деления тоже кратны шагу", () => {
  const ticks = rulerTicks(200, 1, 220, 20);
  const majors = ticks.filter((t) => t.major && t.world < 0);
  assert.ok(majors.length > 0);
  const { major } = rulerStep(1);
  assert.ok(majors.every((t) => t.label !== null));
  assert.ok(majors.every((t) => Math.abs(t.world / major - Math.round(t.world / major)) < 1e-6));
});

test("пустая линейка при нулевом масштабе", () => {
  assert.deepEqual(rulerTicks(0, 0, 400, 20), []);
  assert.equal(rulerHighlight(0, 10, 0, 0, 100, 20), null);
});
