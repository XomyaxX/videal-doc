import assert from "node:assert/strict";
import test from "node:test";
import { addMonths, approvalDeadline } from "./dates";
import { statuteHolidays } from "./fixture";
import { monthStartOverflow, ownerPeople, simultaneousPeaks } from "./owner-findings";
import {
  allowanceFromPrior,
  counterText,
  endForVacationDays,
  measurePeriod,
  priorUsedInWorkingYear,
  rightStartsOn,
  validatePeriods,
} from "./rules";
import type { HolidayMark, PeriodDraft, PersonCtx } from "./types";

const feb23: HolidayMark = { ymd: "2027-02-23", title: "День защитника Отечества", dayOff: true };
const mar8: HolidayMark = { ymd: "2027-03-08", title: "Международный женский день", dayOff: true };
const shortDay: HolidayMark = { ymd: "2027-02-22", title: "Сокращённый", dayOff: false };

test("ст. 120: 23.02 и 08.03 внутри отпуска продлевают его и не входят в  дни", () => {
  const holidays = [feb23, mar8];
  const end = endForVacationDays("2027-02-20", 16, holidays);
  assert.equal(end, "2027-03-09");
  const measured = measurePeriod("2027-02-20", end, holidays);
  assert.equal(measured.vacationDays, 16);
  assert.equal(measured.holidayDays, 2);
  assert.ok(measured.calendarDays > measured.vacationDays);
  const inside = measurePeriod("2027-02-22", "2027-02-27", [feb23]);
  assert.equal(inside.vacationDays, 5);
  assert.equal(inside.holidayDays, 1);
  assert.equal(endForVacationDays("2027-02-22", 5, [feb23]), "2027-02-27");
});

test("сокращённый день на длину отпуска не влияет", () => {
  const plain = measurePeriod("2027-02-22", "2027-02-26", []);
  const shortened = measurePeriod("2027-02-22", "2027-02-26", [shortDay]);
  assert.equal(shortened.vacationDays, plain.vacationDays);
  assert.equal(shortened.holidayDays, 0);
  assert.equal(endForVacationDays("2027-02-22", 5, [shortDay]), "2027-02-26");
});

test("ст. 122: шесть месяцев, 31 августа даёт 28 февраля", () => {
  assert.equal(rightStartsOn("2026-10-06"), "2027-04-06");
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28");
  const person: PersonCtx = { userId: "u", name: "Бабкина", hireYmd: "2026-10-06", allowance: 28 };
  const early = validatePeriods(
    { year: 2027, holidays: [], blackouts: [], limit: 2, mode: "simultaneous", people: [person], periods: [span("u", "2027-04-01", "2027-04-14")] },
    "u",
  );
  assert.equal(early.some((v) => v.code === "too_early" && v.severity === "soft"), true);
  assert.match(early.find((v) => v.code === "too_early")!.message, /06\.04\.2027/);
  const agreed = validatePeriods(
    {
      year: 2027,
      holidays: [],
      blackouts: [],
      limit: 2,
      mode: "simultaneous",
      people: [person],
      periods: [{ ...span("u", "2027-04-01", "2027-04-20"), agreedEarly: true }],
    },
    "u",
  );
  assert.equal(agreed.some((v) => v.code === "too_early"), false);
  const onTheDay = validatePeriods(
    { year: 2027, holidays: [], blackouts: [], limit: 2, mode: "simultaneous", people: [person], periods: [span("u", "2027-04-06", "2027-04-19")] },
    "u",
  );
  assert.equal(onTheDay.some((v) => v.code === "too_early" || v.severity === "hard"), false);
});

test("ст. 125: нет части в 14 дней — жёсткий отказ, 14+7 проходит", () => {
  const person: PersonCtx = { userId: "u", name: "Хозяинов", hireYmd: "2026-01-01", allowance: 28 };
  const short = validatePeriods(
    {
      year: 2027,
      holidays: [],
      blackouts: [],
      limit: 2,
      mode: "simultaneous",
      people: [person],
      periods: [span("u", "2027-02-15", "2027-02-21"), span("u", "2027-06-14", "2027-06-20"), span("u", "2027-10-18", "2027-10-24")],
    },
    "u",
  );
  assert.equal(short.some((v) => v.code === "no_14" && v.severity === "hard"), true);
  const ok = validatePeriods(
    {
      year: 2027,
      holidays: [],
      blackouts: [],
      limit: 2,
      mode: "simultaneous",
      people: [person],
      periods: [span("u", "2027-02-01", "2027-02-14"), span("u", "2027-06-14", "2027-06-20")],
    },
    "u",
  );
  assert.equal(ok.some((v) => v.severity === "hard"), false);
});

test("лимит: третий человек в тот же день и третий старт в месяце", () => {
  const people: PersonCtx[] = [
    { userId: "a", name: "Аня", hireYmd: "2026-01-01", allowance: 28 },
    { userId: "b", name: "Боря", hireYmd: "2026-01-01", allowance: 28 },
    { userId: "c", name: "Вера", hireYmd: "2026-01-01", allowance: 28 },
  ];
  const periods = [span("a", "2027-04-01", "2027-04-14"), span("b", "2027-04-05", "2027-04-18"), span("c", "2027-04-10", "2027-04-23")];
  const simultaneous = validatePeriods({ year: 2027, holidays: [], blackouts: [], limit: 2, mode: "simultaneous", people, periods }, "c");
  const limit = simultaneous.find((v) => v.code === "concurrency");
  assert.ok(limit);
  assert.match(limit.message, /Аня/);
  assert.match(limit.message, /Боря/);
  const month = validatePeriods(
    {
      year: 2027,
      holidays: [],
      blackouts: [],
      limit: 2,
      mode: "month_start",
      people,
      periods: [span("a", "2027-04-01", "2027-04-14"), span("b", "2027-04-20", "2027-05-03"), span("c", "2027-04-28", "2027-05-11")],
    },
    "c",
  );
  assert.match(month.find((v) => v.code === "concurrency")!.message, /апреле/);
});

test("закрытый период называет причину, норма 28 и остаток", () => {
  const person: PersonCtx = { userId: "u", name: "Пулин", hireYmd: "2026-01-01", allowance: 18, priorUsed: 10 };
  const blocked = validatePeriods(
    {
      year: 2027,
      holidays: [],
      blackouts: [{ title: "Сдача сезона", reason: "финальный монтаж", startYmd: "2027-12-01", endYmd: "2027-12-20" }],
      limit: 2,
      mode: "simultaneous",
      people: [person],
      periods: [span("u", "2027-12-01", "2027-12-14")],
    },
    "u",
  );
  const blackout = blocked.find((v) => v.code === "blackout");
  assert.match(blackout!.message, /Сдача сезона/);
  assert.match(blackout!.message, /финальный монтаж/);
  assert.equal(allowanceFromPrior(10), 18);
  assert.equal(allowanceFromPrior(0), 28);
  assert.equal(
    priorUsedInWorkingYear({
      hireYmd: "2026-06-09",
      scheduleYear: 2027,
      holidays: [],
      otherPeriods: [span("u", "2026-11-02", "2026-11-15")],
    }),
    14,
  );
  const over = validatePeriods(
    { year: 2027, holidays: [], blackouts: [], limit: 2, mode: "simultaneous", people: [{ ...person, allowance: 28, priorUsed: 0 }], periods: [span("u", "2027-01-01", "2027-01-20"), span("u", "2027-03-01", "2027-03-14")] },
    "u",
  );
  assert.equal(over.some((v) => v.code === "over_quota"), true);
  assert.match(counterText({ vacationDays: 14, holidayDays: 2, calendarDays: 16 }), /использовано 14 из 28, праздники \+2/);
});

test("переход через новый год 25.12–07.01: январские праздники не считаются днями отпуска", () => {
  const holidays: HolidayMark[] = ["01", "02", "03", "04", "05", "06", "07"].map((d) => ({ ymd: `2028-01-${d}`, dayOff: true, title: "каникулы" }));
  const measured = measurePeriod("2027-12-25", "2028-01-07", holidays);
  assert.equal(measured.calendarDays, 14);
  assert.equal(measured.holidayDays, 7);
  assert.equal(measured.vacationDays, 7);
  assert.equal(approvalDeadline(2027), "2026-12-17");
});

test("таблица владельца: стаж, 14 дней, сумма и помесячный лимит", () => {
  const people = ownerPeople(2027);
  assert.equal(people.length, 19);
  const by = new Map(people.map((p) => [p.name, p]));
  assert.equal(by.get("Бабкина Р.В.")?.early, true);
  assert.equal(by.get("Четверякова К.А.")?.early, true);
  assert.equal(by.get("Бояренок Е.А.")?.early, false);
  assert.equal(by.get("Рулько В.С.")?.has14, false);
  assert.equal(by.get("Рулько В.С.")?.calendarSum, 8);
  assert.equal(by.get("Урукпаев А.С.")?.has14, false);
  assert.equal(by.get("Урукпаев А.С.")?.calendarSum, 21);
  assert.equal(by.get("Хозяинов М.А.")?.has14, false);
  assert.equal(by.get("Хозяинов М.А.")?.calendarSum, 21);
  assert.equal(by.get("Залуцкая Л.И.")?.calendarSum, 22);
  assert.equal(by.get("Залуцкая Л.И.")?.has14, true);
  assert.equal(by.get("Кромский А.В.")?.calendarSum, 29);
  assert.equal(by.get("Митрофанов Т.Н.")?.calendarSum, 14);
  assert.equal(by.get("Пропастина П.С.")?.calendarSum, 21);
  assert.equal(by.get("Пулин В.Н.")?.calendarSum, 14);
  assert.equal(by.get("Радле-Десятник М.К.")?.calendarSum, 21);
  assert.equal(by.get("Четверякова К.А.")?.calendarSum, 35);
  assert.equal(by.get("Бабкина Р.В.")?.calendarSum, 28);
  const months = monthStartOverflow(2027, 2);
  assert.equal(months.some((m) => m.month === "2027-01"), false);
  assert.ok(months.some((m) => m.month === "2027-02" && m.names.length >= 4));
  assert.ok(months.some((m) => m.month === "2027-03" && m.names.length >= 5));
  const peaks = simultaneousPeaks(2027);
  assert.ok(peaks.some((p) => p.names.length >= 3));
  const withHolidays = ownerPeople(2027, statuteHolidays(2027));
  const krom = withHolidays.find((p) => p.name === "Кромский А.В.");
  assert.equal(krom?.vacationSum, 28);
  assert.ok((krom?.holidayDays ?? 0) >= 1);
});

function span(userId: string, startYmd: string, endYmd: string): PeriodDraft {
  return { userId, startYmd, endYmd };
}
