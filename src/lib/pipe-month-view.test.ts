import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocateMonth,
  countedMonthPlanMin,
  isMonthOverrun,
  monthOverrunHint,
  monthShareViews,
  projectCountedPlanMin,
} from "@/lib/pipe-month";

const person = (over: Partial<Parameters<typeof monthShareViews>[0][number]> = {}) => ({
  userId: "u1",
  name: "Тестов Тест",
  minutes: 0,
  manual: false,
  inTeam: true,
  factMin: null as number | null,
  manualMin: 0,
  autoMin: 0,
  ...over,
});

test("пустая доля: план строки = сумма ручных дневных планов, перебора нет", () => {
  const v = monthShareViews([person({ manualMin: 240, factMin: 152 })], false, 0);
  const r = v.shares[0];
  assert.equal(r.planMin, 240);
  assert.equal(r.overrun, false);
  assert.equal(r.overrunHint, null);
  assert.equal(r.factMin, 152);
  assert.equal(r.pct, 63); // 152 / 240
  assert.equal(r.tone, "progress");
  assert.equal(countedMonthPlanMin(0, 240, 0), 240);
  assert.equal(isMonthOverrun(240, 0), false);
  assert.equal(monthOverrunHint(240, 0), null);
});

test("пустая доля без дневных планов: план 0, факт виден как «вне плана»", () => {
  const v = monthShareViews([person({ factMin: 152 })], false, 0);
  const r = v.shares[0];
  assert.equal(r.planMin, 0);
  assert.equal(r.pct, null);
  assert.equal(r.extra, true);
  assert.equal(r.overrun, false);
  assert.equal(v.totals.factMin, 152);
  assert.equal(v.totals.planMin, 0);
  assert.equal(v.totals.pct, null);
});

test("доля задана и ручные планы её превышают: перебор, план строки = доле", () => {
  const v = monthShareViews([person({ minutes: 120, manualMin: 240, factMin: 60 })], false, 120);
  const r = v.shares[0];
  assert.equal(r.overrun, true);
  assert.equal(r.planMin, 120);
  assert.equal(r.overrunHint, "Ручные дневные планы 4:00 больше доли 2:00 на 2:00");
  assert.equal(isMonthOverrun(120, 120), false); // ровно доля — не перебор
  assert.equal(isMonthOverrun(121, 120), true);
});

test("доля задана, ручные меньше: план = ручные + авто, не больше доли", () => {
  assert.equal(countedMonthPlanMin(600, 240, 360), 600);
  assert.equal(countedMonthPlanMin(600, 240, 500), 600);
  assert.equal(countedMonthPlanMin(600, 240, 0), 240);
});

test("итог проекта: сумма плана и факта по строкам, объём не задан — без потолка", () => {
  const v = monthShareViews(
    [
      person({ userId: "a", manualMin: 240, factMin: 152 }),
      person({ userId: "b", manualMin: 120, factMin: 120 }),
      person({ userId: "c", factMin: 30 }),
    ],
    false,
    0,
  );
  assert.equal(v.totals.planMin, 360);
  assert.equal(v.totals.factMin, 302);
  assert.equal(v.totals.pct, Math.round((302 / 360) * 100));
  assert.equal(projectCountedPlanMin(0, [{ shareMin: 0, manualMin: 240, autoMin: 0 }]), 240);
});

test("итог проекта: заданный объём остаётся потолком плана", () => {
  const v = monthShareViews(
    [person({ userId: "a", minutes: 600, manualMin: 0, autoMin: 600 }), person({ userId: "b", minutes: 600, autoMin: 600 })],
    false,
    900,
  );
  assert.equal(v.totals.planMin, 900);
});

test("проценты и тон: 100% зелёный, больше 100% перелив, закрытый месяц с недобором — красный", () => {
  const done = monthShareViews([person({ manualMin: 240, factMin: 240 })], false, 0).shares[0];
  assert.equal(done.pct, 100);
  assert.equal(done.tone, "done");
  const over = monthShareViews([person({ manualMin: 240, factMin: 300 })], false, 0).shares[0];
  assert.equal(over.pct, 125);
  assert.equal(over.tone, "over");
  const missed = monthShareViews([person({ manualMin: 240, factMin: 100 })], true, 0).shares[0];
  assert.equal(missed.tone, "missed");
  const none = monthShareViews([person({})], false, 0);
  assert.equal(none.shares[0].tone, "none");
  assert.equal(none.totals.pct, null);
});

test("раскладка: пустая доля с ручными днями — не перебор и ничего не добавляет", () => {
  const r = allocateMonth({
    month: "2026-11",
    today: "2026-11-01",
    shares: [{ userId: "u1", minutes: 0 }],
    suspensions: [],
    entries: [{ userId: "u1", ymd: "2026-11-10", planMin: 240, planAt: new Date("2026-11-02T03:00:00Z") }],
    prevAllocs: [],
  });
  assert.equal(r.stats[0].manualMin, 240);
  assert.equal(r.stats[0].overrun, false);
  assert.equal(r.stats[0].overrunBy, 0);
  assert.equal(r.allocs.length, 0);
  assert.equal(r.leftover, 0);
});

test("раскладка: доля 2:00 при ручных 4:00 — перебор, авто не добавляется (без изменений)", () => {
  const r = allocateMonth({
    month: "2026-11",
    today: "2026-11-01",
    shares: [{ userId: "u1", minutes: 120 }],
    suspensions: [],
    entries: [{ userId: "u1", ymd: "2026-11-10", planMin: 240, planAt: new Date("2026-11-02T03:00:00Z") }],
    prevAllocs: [],
  });
  assert.equal(r.stats[0].overrun, true);
  assert.equal(r.stats[0].overrunBy, 120);
  assert.equal(r.allocs.length, 0);
});
