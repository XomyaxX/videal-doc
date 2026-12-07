import assert from "node:assert/strict";
import test from "node:test";
import { scheduleDeleteCheck } from "./access";
import { proposeSchedule } from "./propose";
import { allowanceFromPrior, countsForYearLimit, isPureRemoval, priorUsedInWorkingYear, validatePeriods } from "./rules";
import type { PeriodDraft } from "./types";

type Row = { scheduleId: string; status: string; deletedAt: Date | null; startYmd: string; endYmd: string };

/** Как loadView: части других графиков → норма текущего графика. */
function allowanceFor(currentId: string, rows: Row[], hireYmd: string | null, year = 2027) {
  const counted = rows.filter((r) => countsForYearLimit({ id: r.scheduleId, status: r.status, deletedAt: r.deletedAt }, currentId));
  const prior = priorUsedInWorkingYear({
    hireYmd,
    scheduleYear: year,
    holidays: [],
    otherPeriods: counted.map((r) => ({ userId: "u", startYmd: r.startYmd, endYmd: r.endYmd })),
  });
  return allowanceFromPrior(prior);
}

test("норма года: два черновика на 2027 + дата приёма не вычитают дни друг у друга (28 не обнуляется)", () => {
  const rows: Row[] = [
    { scheduleId: "A", status: "draft", deletedAt: null, startYmd: "2027-03-01", endYmd: "2027-03-14" },
    { scheduleId: "A", status: "draft", deletedAt: null, startYmd: "2027-07-01", endYmd: "2027-07-14" },
    { scheduleId: "B", status: "draft", deletedAt: null, startYmd: "2027-05-01", endYmd: "2027-05-28" },
    { scheduleId: "C", status: "collecting", deletedAt: null, startYmd: "2027-08-01", endYmd: "2027-08-28" },
    { scheduleId: "D", status: "review", deletedAt: null, startYmd: "2027-09-01", endYmd: "2027-09-28" },
  ];
  assert.equal(allowanceFor("A", rows, "2020-02-10"), 28);
  assert.equal(allowanceFor("B", rows, "2020-02-10"), 28);
  // Белов: приём 28.09.2026 — стаж < 6 мес на 01.01.2027 норму не обнуляет.
  assert.equal(allowanceFor("A", rows, "2026-09-28"), 28);
  assert.equal(allowanceFor("B", rows, "2026-09-28"), 28);
});

test("норма года: чужой утверждённый того же рабочего года вычитается, удалённый — нет", () => {
  const approved: Row = { scheduleId: "OLD", status: "approved", deletedAt: null, startYmd: "2027-02-01", endYmd: "2027-02-14" };
  const draft: Row = { scheduleId: "B", status: "draft", deletedAt: null, startYmd: "2027-05-01", endYmd: "2027-05-28" };
  assert.equal(allowanceFor("A", [approved, draft], "2020-01-01"), 14);
  assert.equal(allowanceFor("A", [{ ...approved, deletedAt: new Date() }, draft], "2020-01-01"), 28);
  // свой график не вычитается, даже утверждённый
  assert.equal(allowanceFor("OLD", [approved], "2020-01-01"), 28);
  // утверждённый вне рабочего года не мешает
  assert.equal(allowanceFor("A", [{ ...approved, startYmd: "2025-02-01", endYmd: "2025-02-14" }], "2020-01-01"), 28);
});

test("countsForYearLimit: только approved, не удалённый, не текущий", () => {
  assert.equal(countsForYearLimit({ id: "x", status: "approved", deletedAt: null }, "y"), true);
  assert.equal(countsForYearLimit({ id: "x", status: "approved", deletedAt: null }, "x"), false);
  assert.equal(countsForYearLimit({ id: "x", status: "approved", deletedAt: new Date() }, "y"), false);
  for (const status of ["draft", "collecting", "review", "anything"]) assert.equal(countsForYearLimit({ id: "x", status, deletedAt: null }, "y"), false);
});

test("стаж < 6 мес: с нормой 28 предложение ставит дни после права, отпуск раньше — только мягкое предупреждение", () => {
  const people = [{ userId: "b", name: "Белов", hireYmd: "2026-09-28", allowance: 28 }];
  const { periods, notes } = proposeSchedule({ year: 2027, people, holidays: [], blackouts: [], existing: [], limit: 4, mode: "simultaneous" });
  assert.ok(!notes.some((n) => /больше нормы/.test(n.text)), JSON.stringify(notes));
  assert.ok(periods.filter((p) => p.userId === "b").every((p) => p.startYmd >= "2027-03-28"));
  const v = validatePeriods(
    { year: 2027, holidays: [], blackouts: [], limit: 4, mode: "simultaneous", people, periods: [{ userId: "b", startYmd: "2027-02-01", endYmd: "2027-02-28" }] },
    "b",
  );
  assert.deepEqual(v.filter((x) => x.severity === "hard"), []);
  assert.ok(v.some((x) => x.code === "too_early" && x.severity === "soft"));
});

test("isPureRemoval: удаление частей — да; сдвиг, добавление, замена — нет", () => {
  const before: PeriodDraft[] = [
    { userId: "u", startYmd: "2027-03-01", endYmd: "2027-03-07" },
    { userId: "u", startYmd: "2027-05-01", endYmd: "2027-05-07" },
    { userId: "u", startYmd: "2027-07-01", endYmd: "2027-07-14" },
  ];
  assert.equal(isPureRemoval(before, before.slice(0, 2)), true);
  assert.equal(isPureRemoval(before, []), true);
  assert.equal(isPureRemoval(before, before), false);
  assert.equal(isPureRemoval(before, [before[0], { userId: "u", startYmd: "2027-05-02", endYmd: "2027-05-08" }]), false);
  assert.equal(isPureRemoval(before, [...before, { userId: "u", startYmd: "2027-09-01", endYmd: "2027-09-02" }]), false);
  assert.equal(isPureRemoval([before[0]], [before[0], before[0]]), false);
});

test("scheduleDeleteCheck: черновик/сбор/согласование — сразу; утверждённый — только с точным названием", () => {
  const t = "График отпусков на 2027 год";
  for (const s of ["draft", "collecting", "review"] as const) assert.deepEqual(scheduleDeleteCheck(s, t, undefined), { ok: true });
  const no = scheduleDeleteCheck("approved", t, undefined);
  assert.equal(no.ok, false);
  assert.equal(scheduleDeleteCheck("approved", t, "").ok, false);
  assert.equal(scheduleDeleteCheck("approved", t, "График отпусков на 2026 год").ok, false);
  assert.equal(scheduleDeleteCheck("approved", t, `  ${t} `).ok, true);
});
