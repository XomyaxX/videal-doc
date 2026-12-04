import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { iconBodyToModel, iconNodeToBody, searchIconNames } from "./icons";

test("иконка-заливка и иконка-обводка", () => {
  const fill = iconBodyToModel('<path fill="currentColor" d="M1 1h2v2H1z"/>');
  assert.equal(fill.mode, "fill");
  assert.equal(fill.fillRule, "nonzero");
  assert.equal(fill.d, "M1 1h2v2H1z");
  const stroke = iconBodyToModel('<path fill="none" stroke="currentColor" stroke-width="1.5" d="M2 12h20"/>');
  assert.equal(stroke.mode, "stroke");
  assert.equal(stroke.strokeWidth, 1.5);
  assert.equal(stroke.d, "M2 12h20");
});

test("круг, прямоугольник и evenodd собираются в один path", () => {
  const m = iconBodyToModel(
    '<circle cx="10" cy="10" r="4"/><rect x="0" y="0" width="8" height="4" rx="1"/><path fill="currentColor" fill-rule="evenodd" d="M0 0h1v1H0z"/>',
  );
  assert.equal(m.fillRule, "evenodd");
  assert.equal(m.mode, "fill");
  assert.match(m.d, /^M6 10A4 4 0 1 0 14 10A4 4 0 1 0 6 10Z /);
  assert.match(m.d, /A1 1 0 0 1/);
  assert.match(m.d, /M0 0h1v1H0z$/);
});

test("узел lucide: обводка, без key, линия", () => {
  const body = iconNodeToBody([
    ["path", { d: "M1 1h2", key: "a" }],
    ["line", { x1: "0", y1: "0", x2: "4", y2: "4", key: "b" }],
  ]);
  assert.equal(body.includes("key="), false);
  const m = iconBodyToModel(body);
  assert.equal(m.mode, "stroke");
  assert.equal(m.strokeWidth, 2);
  assert.match(m.d, /M1 1h2/);
  assert.match(m.d, /M0 0L4 4/);
});

test("каталог lucide: house, псевдоним home, контур обводки", () => {
  const file = join(dirname(fileURLToPath(import.meta.url)), "data/lucide.json");
  const data = JSON.parse(readFileSync(file, "utf8")) as {
    prefix: string;
    icons: Record<string, string>;
    aliases: Record<string, string>;
  };
  assert.equal(data.prefix, "lucide");
  assert.ok(Object.keys(data.icons).length > 1000);
  assert.equal(data.aliases.home, "house");
  const model = iconBodyToModel(data.icons.house);
  assert.equal(model.mode, "stroke");
  assert.match(model.d, /^M/);
  const circle = iconBodyToModel(data.icons.circle);
  assert.match(circle.d, /A10 10/);
});

test("поиск имён: слова, порядок, пустой запрос", () => {
  const names = ["arrow-right-circle", "arrow-left", "home", "arrow-right"];
  assert.equal(searchIconNames(names, "arrow right", 10)[0], "arrow-right");
  assert.ok(searchIconNames(names, "arrow", 10).includes("arrow-left"));
  assert.deepEqual(searchIconNames(names, "zzz", 10), []);
  assert.deepEqual(searchIconNames(names, "  ", 2), ["arrow-right-circle", "arrow-left"]);
});
