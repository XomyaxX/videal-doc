import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  BUILTIN_HOLIDAYS,
  earlyOutCutoff,
  isOfficeWorkday,
  officeDayEndMinutes,
  officeMonthNorm,
  officeShortMinutes,
  officeWorkMinutes,
  setHolidayCache,
  type HolidayInfo,
} from "@/lib/holiday-days";
import { parseHolidayBody, HOLIDAY_KINDS, SHORT_DAY_MINUTES_ERROR, shortDayMinutesError } from "@/lib/holiday-input";

const OUT_EARLY_BEFORE = 17 * 60 + 45; // как в src/lib/presence.ts

const fed = (ymd: string, title = "праздник"): HolidayInfo => ({ ymd, title, kind: "federal", dayOff: true, greet: true });
const tr = (ymd: string): HolidayInfo => ({ ymd, title: "перенос", kind: "transfer", dayOff: true, greet: false });

/** Пакет праздников 2027 (21 строка, как /srv/grok-work/holidays-2027-20261203). */
const ROWS_2027: HolidayInfo[] = [
  ...["01", "02", "03", "04", "05", "06", "07", "08"].map((d) => fed(`2027-01-${d}`)),
  { ymd: "2027-02-20", title: "Рабочая суббота", kind: "workday_override", dayOff: false, greet: false },
  tr("2027-02-22"),
  fed("2027-02-23"),
  fed("2027-03-08"),
  fed("2027-05-01"),
  tr("2027-05-03"),
  fed("2027-05-09"),
  tr("2027-05-10"),
  fed("2027-06-12"),
  tr("2027-06-14"),
  fed("2027-11-04"),
  tr("2027-11-05"),
  tr("2027-12-31"),
];
/** Данные сокращённых дней 2027: 20.02 — та же строка workday_override + 60, остальные — short_day. */
function withShort(rows: HolidayInfo[]): HolidayInfo[] {
  const out = rows.map((r) => (r.ymd === "2027-02-20" ? { ...r, shortMinutes: 60 } : r));
  for (const ymd of ["2027-04-30", "2027-06-11", "2027-11-03"]) {
    out.push({ ymd, title: "Предпраздничный день", kind: "short_day", dayOff: false, greet: false, shortMinutes: 60 });
  }
  return out;
}
const OFFICIAL_2027_HOURS = [120, 151, 176, 175, 152, 167, 176, 176, 176, 168, 159, 176];
const OFFICIAL_2027_DAYS = [15, 19, 22, 22, 19, 21, 22, 22, 22, 21, 20, 22];
const months2027 = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`);

afterEach(() => setHolidayCache([], []));

test("нет данных о сокращении — старое поведение (8 ч, 18:00, порог 17:45)", () => {
  setHolidayCache(ROWS_2027, []);
  for (const ymd of ["2027-04-30", "2027-02-20", "2027-03-01"]) {
    assert.equal(officeShortMinutes(ymd), 0);
    assert.equal(officeWorkMinutes(ymd), 480);
    assert.equal(officeDayEndMinutes(ymd), 18 * 60);
    assert.equal(earlyOutCutoff(ymd, OUT_EARLY_BEFORE), OUT_EARLY_BEFORE);
  }
  assert.equal(officeWorkMinutes("2027-01-04"), 0, "праздник — норма 0");
  assert.equal(officeWorkMinutes("2027-02-21"), 0, "воскресенье — норма 0");
  const total = months2027.reduce((s, m) => s + officeMonthNorm(m).minutes, 0);
  assert.equal(total / 60, 1976, "без сокращений: 247 × 8");
});

test("кэш без поля shortMinutes (старые строки / BUILTIN) — 0", () => {
  setHolidayCache([], []);
  assert.ok(BUILTIN_HOLIDAYS.every((h) => h.shortMinutes === undefined));
  assert.equal(officeShortMinutes("2026-04-30"), 0);
  assert.equal(officeWorkMinutes("2026-04-30"), 480);
});

test("норма дня: сокращённый день −1 ч", () => {
  setHolidayCache(withShort(ROWS_2027), []);
  assert.equal(officeShortMinutes("2027-04-30"), 60);
  assert.equal(officeWorkMinutes("2027-04-30"), 420);
  assert.equal(officeWorkMinutes("2027-04-29"), 480);
  assert.ok(isOfficeWorkday("2027-04-30"), "short_day остаётся рабочим днём");
});

test("рабочая суббота + сокращённый день в одной строке (20.02.2027)", () => {
  setHolidayCache(withShort(ROWS_2027), []);
  assert.ok(isOfficeWorkday("2027-02-20"));
  assert.equal(officeShortMinutes("2027-02-20"), 60);
  assert.equal(officeWorkMinutes("2027-02-20"), 420);
  assert.equal(officeDayEndMinutes("2027-02-20"), 17 * 60);
  assert.equal(officeWorkMinutes("2027-02-22"), 0, "перенесённый выходной");
});

test("порог «ушёл раньше»: 17:45 → 16:45, конец дня 18:00 → 17:00", () => {
  setHolidayCache(withShort(ROWS_2027), []);
  assert.equal(earlyOutCutoff("2027-11-03", OUT_EARLY_BEFORE), 16 * 60 + 45);
  assert.equal(officeDayEndMinutes("2027-11-03"), 17 * 60);
  const early = (ymd: string, hm: number) => hm < earlyOutCutoff(ymd, OUT_EARLY_BEFORE);
  assert.equal(early("2027-11-03", 17 * 60), false, "17:00 в сокращённый день — не раньше");
  assert.equal(early("2027-11-03", 16 * 60 + 30), true);
  assert.equal(officeDayEndMinutes("2027-11-03") - (16 * 60 + 30), 30, "минуты флага от 17:00");
  assert.equal(early("2027-11-02", 17 * 60), true, "обычный день — порог 17:45");
});

test("сокращение в нерабочий день игнорируется; потолок 120 мин", () => {
  setHolidayCache([{ ...fed("2027-03-08"), shortMinutes: 60 }, { ymd: "2027-03-09", title: "x", kind: "short_day", dayOff: false, greet: false, shortMinutes: 999 }], []);
  assert.equal(officeShortMinutes("2027-03-08"), 0);
  assert.equal(officeWorkMinutes("2027-03-08"), 0);
  assert.equal(officeShortMinutes("2027-03-09"), 120);
});

test("норма месяцев 2027 = производственный календарь (1972 ч, 247 дн)", () => {
  setHolidayCache(withShort(ROWS_2027), []);
  const norms = months2027.map((m) => officeMonthNorm(m));
  assert.deepEqual(norms.map((n) => n.workdays), OFFICIAL_2027_DAYS);
  assert.deepEqual(norms.map((n) => n.minutes / 60), OFFICIAL_2027_HOURS);
  assert.equal(norms.reduce((s, n) => s + n.minutes, 0) / 60, 1972);
  assert.deepEqual(norms.flatMap((n) => n.shortDays), ["2027-02-20", "2027-04-30", "2027-06-11", "2027-11-03"]);
});

test("удалённая строка сокращения (deletedAt) — снова полный день", () => {
  setHolidayCache(withShort(ROWS_2027).filter((r) => r.ymd !== "2027-04-30"), ["2027-04-30"]);
  assert.equal(officeWorkMinutes("2027-04-30"), 480);
});

test("ввод: short_day в списке видов, shortMinutes 0..479", () => {
  assert.ok(HOLIDAY_KINDS.includes("short_day"));
  assert.equal(parseHolidayBody({ shortMinutes: 60 }).shortMinutes, 60);
  assert.equal(parseHolidayBody({ shortMinutes: -5 }).shortMinutes, 0);
  assert.equal(parseHolidayBody({ shortMinutes: "abc" }).shortMinutes, 0);
  assert.equal(parseHolidayBody({ shortMinutes: 500 }).shortMinutes, 479);
  assert.equal("shortMinutes" in parseHolidayBody({ title: "x" }), false, "без поля — не трогаем");
  assert.equal(parseHolidayBody({ kind: "short_day" }).kind, "short_day");
});

test("short_day: минуты только 1–479, иначе ошибка (API → 400)", () => {
  for (const bad of [0, 480, -1, -60, 60.5, "0", "", "abc", null, undefined, Number.NaN]) {
    assert.equal(shortDayMinutesError("short_day", bad), SHORT_DAY_MINUTES_ERROR, `short_day ${String(bad)} → ошибка`);
  }
  for (const ok of [1, 479, 60, "60", " 120 "]) {
    assert.equal(shortDayMinutesError("short_day", ok), null, `short_day ${String(ok)} → ok`);
  }
  assert.match(SHORT_DAY_MINUTES_ERROR, /от 1 до 479/);
  // другие виды не ограничиваются этой проверкой (0 = полный день, рабочая суббота может быть сокращённой)
  for (const kind of ["federal", "transfer", "workday_override", "corporate", undefined]) {
    assert.equal(shortDayMinutesError(kind, 0), null, `${String(kind)} 0 → ok`);
  }
  // граница 479 не режется parseHolidayBody
  assert.equal(parseHolidayBody({ kind: "short_day", shortMinutes: 479 }).shortMinutes, 479);
  assert.equal(parseHolidayBody({ kind: "short_day", shortMinutes: 1 }).shortMinutes, 1);
});
