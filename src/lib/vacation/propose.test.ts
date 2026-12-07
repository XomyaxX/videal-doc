import assert from "node:assert/strict";
import test from "node:test";
import { proposeSchedule } from "./propose";
import { measurePeriod, vacationDaysOf, validatePeriods } from "./rules";
import type { PersonCtx } from "./types";

test("предложение: 14+14, не раньше шести месяцев, не больше двоих в день, закрытый январь пустой", () => {
  const people: PersonCtx[] = ["Аня", "Боря", "Вера", "Глеб"].map((name, i) => ({
    userId: `u${i}`,
    name,
    hireYmd: "2026-01-15",
    allowance: 28,
  }));
  const { periods, notes } = proposeSchedule({
    year: 2027,
    people,
    holidays: [{ ymd: "2027-02-23", dayOff: true, title: "23 февраля" }],
    blackouts: [{ title: "Сдача", reason: "монтаж", startYmd: "2027-01-01", endYmd: "2027-01-31" }],
    existing: [],
    limit: 2,
    mode: "simultaneous",
  });
  assert.equal(notes.length, 0);
  for (const person of people) {
    const mine = periods.filter((p) => p.userId === person.userId);
    assert.equal(vacationDaysOf(mine, person.userId, [{ ymd: "2027-02-23", dayOff: true }]).vacationDays, 28);
    assert.ok(mine.some((p) => measurePeriod(p.startYmd, p.endYmd, [{ ymd: "2027-02-23", dayOff: true }]).vacationDays >= 14));
    assert.ok(mine.every((p) => p.startYmd >= "2027-02-01"));
    const problems = validatePeriods(
      { year: 2027, holidays: [{ ymd: "2027-02-23", dayOff: true }], blackouts: [{ title: "Сдача", reason: "монтаж", startYmd: "2027-01-01", endYmd: "2027-01-31" }], limit: 2, mode: "simultaneous", people, periods },
      person.userId,
    );
    assert.deepEqual(problems.filter((v) => v.severity === "hard"), []);
  }
  const late = proposeSchedule({
    year: 2027,
    people: [{ userId: "new", name: "Новый", hireYmd: "2027-09-01", allowance: 28 }],
    holidays: [],
    blackouts: [],
    existing: [{ userId: "keep", startYmd: "2027-06-01", endYmd: "2027-06-14", source: "manual" }],
    limit: 2,
    mode: "simultaneous",
  });
  assert.equal(late.periods.some((p) => p.userId === "new"), false);
  assert.match(late.notes[0].text, /без соглашения/);
  assert.equal(late.periods.some((p) => p.userId === "keep" && p.source === "manual"), true);
});
