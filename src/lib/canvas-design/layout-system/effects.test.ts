import { test } from "node:test";
import assert from "node:assert/strict";
import { appendEffect, defaultEffect, layerBlurRadius, plateView, readEffects, shadowView, visibleEffects } from "./effects";

test("чтение effects: битые записи отбрасываются, радиус тени — половина blur", () => {
  const list = readEffects([
    { type: "drop-shadow", x: 2, y: 4, blur: 10, spread: 2, color: "#112233", opacity: 0.5 },
    { type: "nope" },
    null,
    { type: "layer-blur", blur: 8 },
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[1].color, "#000000");
  const shadow = shadowView(list[0]);
  assert.equal(shadow.shadowBlur, 6);
  assert.equal(shadow.shadowOffsetX, 2);
  assert.equal(shadow.shadowOffsetY, 4);
  assert.equal(shadow.shadowOpacity, 0.5);
  assert.equal(shadow.shadowColor, "rgb(17,34,51)");
  assert.equal(layerBlurRadius(list[1]), 4);
});

test("скрытый эффект не рисуется, плашка фона берёт непрозрачность", () => {
  const raw = [
    { type: "drop-shadow", x: 0, y: 0, blur: 4, spread: 0, color: "#000000", visible: false },
    { type: "background-blur", x: 0, y: 0, blur: 12, spread: 0, color: "#FFFFFF", opacity: 0.3 },
  ];
  assert.equal(visibleEffects(raw).length, 1);
  assert.equal(visibleEffects(raw, "drop-shadow").length, 0);
  assert.deepEqual(plateView(visibleEffects(raw, "background-blur")[0]), { fill: "rgb(255,255,255)", opacity: 0.3 });
  assert.equal(readEffects(undefined).length, 0);
  assert.equal(defaultEffect("inner-shadow").type, "inner-shadow");
});

test("несколько теней остаются в данных, в Konva уходит первая видимая", () => {
  const raw = [
    { type: "drop-shadow", x: 1, y: 2, blur: 4, spread: 0, color: "#000000", opacity: 1, visible: false },
    { type: "drop-shadow", x: 3, y: 5, blur: 4, spread: 0, color: "#ff0000", opacity: 0.4 },
    { type: "drop-shadow", x: 9, y: 9, blur: 4, spread: 0, color: "#00ff00", opacity: 1 },
  ];
  assert.equal(readEffects(raw).length, 3);
  const vis = visibleEffects(raw, "drop-shadow");
  assert.equal(vis.length, 2);
  assert.equal(shadowView(vis[0]).shadowOffsetX, 3);
  assert.equal(shadowView(vis[0]).shadowColor, "rgb(255,0,0)");
});

test("плюс дописывает эффект и не теряет уже лежащие", () => {
  const next = appendEffect([{ type: "drop-shadow", x: 1, y: 2, blur: 4, spread: 0, color: "#000000" }, { type: "nope" }], "layer-blur");
  assert.equal(next.length, 2);
  assert.equal(next[0].x, 1);
  assert.equal(next[1].type, "layer-blur");
  assert.equal(appendEffect(undefined, "inner-shadow")[0].type, "inner-shadow");
});

test("QA P1-4: поля кэша вмещают тень и размытие (иначе обрезка по рамке объекта)", async () => {
  const { effectCachePad } = await import("./effects");
  assert.equal(effectCachePad([]), 0);
  assert.equal(effectCachePad([{ type: "inner-shadow", x: 5, y: 5, blur: 4, spread: 0, color: "#000000" }]), 0);
  // тень X=20, Y=20, blur 4: смещение 20 + 2·(4/2) = 24 → 26
  const shadow = effectCachePad([{ type: "drop-shadow", x: 20, y: 20, blur: 4, spread: 0, color: "#000000", opacity: 0.9 }]);
  assert.ok(shadow >= 24, `pad ${shadow}`);
  // размытие 10 → радиус 5 → 10 px с запасом
  assert.ok(effectCachePad([{ type: "layer-blur", blur: 10 }]) >= 10);
  // скрытый эффект не раздувает кэш
  assert.equal(effectCachePad([{ type: "drop-shadow", x: 50, y: 50, blur: 8, spread: 0, color: "#000000", visible: false }]), 0);
  assert.ok(effectCachePad([{ type: "drop-shadow", x: 1e6, y: 0, blur: 0, spread: 0, color: "#000000" }]) <= 2000);
});
