import assert from "node:assert/strict";
import test from "node:test";
import { OWNER_SCHEDULE_2027 } from "./fixture";
import { matchEmployeeName } from "./match";
import { parsePeriodToken, parseScheduleText } from "./parse";

test("кривые периоды разбираются", () => {
  const a = parsePeriodToken("0.3.05-16.05", 2027);
  assert.equal(a.ok && a.period.startYmd, "2027-05-03");
  assert.equal(a.ok && a.period.endYmd, "2027-05-16");
  const b = parsePeriodToken("15.02.--28.02", 2027);
  assert.equal(b.ok && b.period.startYmd, "2027-02-15");
  assert.equal(b.ok && b.period.endYmd, "2027-02-28");
  const c = parsePeriodToken("01.11-14.11-14", 2027);
  assert.equal(c.ok && c.period.startYmd, "2027-11-01");
  assert.equal(c.ok && c.period.endYmd, "2027-11-14");
  assert.equal(c.ok && c.period.hintDays, 14);
  const d = parsePeriodToken("25.12-07.01", 2027);
  assert.equal(d.ok && d.period.startYmd, "2027-12-25");
  assert.equal(d.ok && d.period.endYmd, "2028-01-07");
  const hint = parsePeriodToken("09.03-12.03 (4 дн)", 2027);
  assert.equal(hint.ok && hint.period.hintDays, 4);
  assert.equal(hint.ok && hint.period.startYmd, "2027-03-09");
});

test("таблица владельца: 19 строк, переход года у Четверяковой", () => {
  const rows = parseScheduleText(OWNER_SCHEDULE_2027, 2027);
  assert.equal(rows.length, 19);
  assert.equal(rows.every((r) => r.errors.length === 0), true);
  const chet = rows.find((r) => r.rawName.startsWith("Четверякова"));
  assert.equal(chet?.periods.at(-1)?.startYmd, "2027-12-25");
  assert.equal(chet?.periods.at(-1)?.endYmd, "2028-01-07");
  assert.equal(chet?.periods.at(-1)?.hintDays, 7);
  const csv = parseScheduleText("ФИО;Должность;Дата приёма;Периоды\nБабкина Р.В.;3Д-художник;06.10.2026;01.04-14.04, 01.10-14.10\n", 2027);
  assert.equal(csv.length, 1);
  assert.equal(csv[0].periods.length, 2);
});

test("Урукпаев не подменяется на Урокпаева", () => {
  const people = [
    { id: "bab", lastName: "Бабкина", firstName: "Раиса", middleName: "Викторовна" },
    { id: "urok", lastName: "Урокпаев", firstName: "Айбек", middleName: "Сабирович" },
  ];
  const bab = matchEmployeeName("Бабкина Р.В.", people);
  assert.equal(bab.status, "matched");
  if (bab.status === "matched") assert.equal(bab.userId, "bab");
  const uru = matchEmployeeName("Урукпаев А.С.", people);
  assert.equal(uru.status, "unmatched");
  assert.equal(uru.suggestions.some((s) => s.userId === "urok"), true);
  assert.equal("userId" in uru && uru.userId === "urok", false);
});
