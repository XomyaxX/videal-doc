import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPicker, GROUP_TITLES } from "./groups";

test("группы Недавние / Организации / Встроенные и поиск", () => {
  const groups = buildPicker({
    recent: ["Manrope", "Нет такого"],
    org: [{ family: "Фирменный", category: "sans" }],
    builtin: [{ family: "Manrope", category: "sans" }, { family: "Roboto", category: "sans" }],
    bundled: [{ family: "Roboto", category: "sans" }, { family: "DejaVu Sans", category: "sans" }],
    query: "",
  });
  assert.deepEqual(groups.map((g) => g.title), [GROUP_TITLES.recent, GROUP_TITLES.org, GROUP_TITLES.builtin]);
  assert.deepEqual(groups[0].items.map((i) => i.family), ["Manrope"]);
  assert.equal(groups[2].items.some((i) => i.family === "Фирменный"), false);
  assert.equal(groups[2].items.filter((i) => i.family === "Roboto").length, 1);
  const found = buildPicker({
    recent: [],
    org: [{ family: "Фирменный", category: "sans" }],
    builtin: [{ family: "Manrope", category: "sans" }],
    bundled: [],
    query: "фир",
  });
  assert.deepEqual(found.map((g) => g.id), ["org"]);
  assert.equal(buildPicker({ recent: [], org: [], builtin: [], bundled: [], query: "zzz" }).length, 0);
});
