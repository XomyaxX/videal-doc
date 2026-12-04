import { test } from "node:test";
import assert from "node:assert/strict";
import { headerJumps } from "./panel-icons";

test("у текста заголовок ведёт в стиль, варианты и компонент", () => {
  const jumps = headerJumps("text");
  assert.deepEqual(jumps.map((j) => j.label), ["Ссылка", "Варианты", "Компонент"]);
  assert.equal(jumps[0].id, "inspector-styles");
  assert.equal(jumps[1].id, "inspector-variants");
  assert.equal(jumps[1].fallback, "inspector-component");
  assert.equal(jumps[2].id, "inspector-component");
});

test("у прямоугольника остаются привязка, раскладка и компонент", () => {
  assert.deepEqual(headerJumps("rect").map((j) => j.id), ["inspector-constraints", "inspector-layout", "inspector-component"]);
  assert.deepEqual(headerJumps(undefined).map((j) => j.label), ["Привязка", "Авто-раскладка", "Компонент"]);
});
