import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pendingSummary } from "./pipe-roles";

const g = (role: "prompt_director" | "director" | "concept_artist", label: string, factPending?: number | null) => ({ role, label, factPending });

test("pendingSummary: пусто — «нет»", () => {
  const s = pendingSummary([g("prompt_director", "Промт-режиссёры", 0), g("director", "Режиссёры"), g("concept_artist", "Концепт-художники", null)]);
  assert.equal(s.empty, true);
  assert.deepEqual(s.items, []);
  assert.equal(s.text, "нет");
});

test("pendingSummary: единицы по ролям — мин:сек и штуки, без общей суммы", () => {
  const s = pendingSummary([g("prompt_director", "Промт-режиссёры", 30), g("director", "Режиссёры", 0), g("concept_artist", "Концепт-художники", 12)]);
  assert.equal(s.empty, false);
  assert.equal(s.items.length, 2);
  assert.equal(s.items[0].qtyLabel, "0:30");
  assert.equal(s.items[1].qtyLabel, "12");
  assert.equal(s.text, "Промт-режиссёры 0:30 · Концепт-художники 12");
});

test("шапка на подтверждении: показывается только при fullView === true, имён нет", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const src = readFileSync(path.join(root, "app/(office)/prod/pipeline/RolePlan.tsx"), "utf8");
  const fn = src.slice(src.indexOf("function PendingLine"), src.indexOf("function MonthRoles"));
  assert.match(fn, /data\.fullView !== true\) return null/);
  assert.match(fn, /pendingSummary\(data\.groups, scope\)/);
  assert.doesNotMatch(fn, /\.rows|userId|name/);
  assert.match(fn, />на подтверждении:</, "двоеточие: «на подтверждении: <роль> <итог>»");
  assert.equal((src.match(/<PendingLine data=\{data\} scope="month" \/>/g) || []).length, 1, "месяц — итог месяца");
  assert.equal((src.match(/<PendingLine data=\{data\} scope="day" \/>/g) || []).length, 1, "день — итог дня");
});

test("pendingSummary: scope=day берёт factPendingDay, month — factPending", () => {
  const gs = [{ role: "prompt_director" as const, label: "Промт-режиссёры", factPending: 105, factPendingDay: 75 }, { role: "concept_artist" as const, label: "Концепт-художники", factPending: 5, factPendingDay: 0 }];
  assert.equal(pendingSummary(gs).text, "Промт-режиссёры 1:45 · Концепт-художники 5");
  assert.equal(pendingSummary(gs, "month").text, "Промт-режиссёры 1:45 · Концепт-художники 5");
  assert.equal(pendingSummary(gs, "day").text, "Промт-режиссёры 1:15");
  assert.equal(pendingSummary([{ role: "prompt_director", label: "x", factPending: 9 }], "day").text, "нет", "нет данных за день — нет");
});
