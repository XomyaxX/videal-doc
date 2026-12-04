import assert from "node:assert/strict";
import { test } from "node:test";
import { isOfficeWorkday, setHolidayCache } from "@/lib/holiday-days";
import { actorStub } from "@/lib/pipe-month";
import {
  conceptMonthPlan,
  canCloseRoleMonth,
  canConfirmRoleFact,
  canSubmitRoleFact,
  canUnlockRoleMonth,
  closeMonthError,
  DEFAULT_CONCEPT_PER_WORKDAY,
  DEFAULT_PROMPT_MINUTES_PER_MONTH,
  DEFAULT_ROLE_SETTINGS,
  directorPlanFromPromptFacts,
  mergeRoleSettings,
  readRoleSettings,
  fmtMinSec,
  nameSlotState,
  parseNameMap,
  ROLE_NAME_SLOTS,
  splitDirectorPool,
  fmtRoleQty,
  monthPct,
  normOn,
  officeWorkdaysInMonth,
  parseMinSec,
  parsePictures,
  personalWorkdays,
  promptMonthPlan,
  effectiveEndsOn,
  directorPoolShares,
  largestRemainder,
  ymdInAssignPeriod,
  roleTone,
  type RoleNorm,
} from "./pipe-roles";

const MONTH = "2026-12";

/** Календарь как в коде и в Holiday прода сейчас (без подстановок): 31.12.2026 там нет — 23 рабочих дня. */
function dec2026Workdays() {
  setHolidayCache([]);
  return officeWorkdaysInMonth(MONTH, isOfficeWorkday);
}
/** Тот же декабрь после строки Holiday 31.12.2026 (перенос выходного, постановление № 1466), которую добавляет пакет v3. */
function dec2026WithHolidayFix() {
  setHolidayCache([{ ymd: "2026-12-31", title: "Перенесённый выходной", kind: "transfer", dayOff: true, greet: false }]);
  const days = officeWorkdaysInMonth(MONTH, isOfficeWorkday);
  setHolidayCache([]);
  return days;
}

const DEFAULT_NORMS: RoleNorm[] = [
  { role: "prompt_director", amount: DEFAULT_PROMPT_MINUTES_PER_MONTH, period: "month", effectiveFrom: "2026-12-01" },
  { role: "concept_artist", amount: DEFAULT_CONCEPT_PER_WORKDAY, period: "workday", effectiveFrom: "2026-12-01" },
  { role: "director", amount: 0, period: "derived_prompt_fact", effectiveFrom: "2026-12-01" },
];

test("мин:сек: разбор и вывод", () => {
  assert.equal(fmtMinSec(1200), "20:00");
  assert.equal(fmtMinSec(45), "0:45");
  assert.equal(fmtMinSec(0), "0:00");
  assert.equal(fmtMinSec(null), "—");
  assert.equal(parseMinSec("20:00").ok && parseMinSec("20:00").ok && (parseMinSec("20:00") as { seconds: number }).seconds, 1200);
  assert.equal((parseMinSec("0:45") as { ok: true; seconds: number }).seconds, 45);
  assert.equal((parseMinSec("20") as { ok: true; seconds: number }).seconds, 1200);
  assert.equal((parseMinSec("20 мин") as { ok: true; seconds: number }).seconds, 1200);
  assert.equal((parseMinSec("") as { ok: true; seconds: null }).seconds, null);
  assert.equal(parseMinSec("20:60").ok, false);
  assert.equal(fmtRoleQty("concept_artist", 17), "17");
  assert.equal(fmtRoleQty("prompt_director", 1200), "20:00");
  assert.equal(parsePictures("0").ok, true);
  assert.equal((parsePictures("17") as { seconds: number }).seconds, 17);
  assert.equal(parsePictures("-1").ok, false);
});

test("декабрь 2026 без подстановок: 23 рабочих дня (31.12 нет ни во встроенном календаре, ни в Holiday прода)", () => {
  const days = dec2026Workdays();
  assert.equal(days.length, 23);
  assert.ok(days.includes("2026-12-31"), "без строки Holiday 31.12 — рабочий день; исправление — данными пакета v3");
  const fixed = dec2026WithHolidayFix();
  assert.equal(fixed.length, 22, "после строки Holiday 31.12 (постановление № 1466) — 22");
  assert.ok(!fixed.includes("2026-12-31"));
  assert.ok(days.includes("2026-12-01"));
  assert.ok(days.includes("2026-12-30"));
  assert.ok(!days.includes("2026-12-05"));
  assert.ok(!days.includes("2026-12-26"));
});

test("промт-режиссёр: полный месяц = 20:00, раскладка по рабочим дням", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  const p = promptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-01",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
  });
  assert.equal(p.planSeconds, 20 * 60);
  assert.equal(Object.keys(p.perDay).length, 22);
  assert.equal(Object.values(p.perDay).reduce((s, n) => s + n, 0), 20 * 60);
  assert.ok(Object.values(p.perDay).every((n) => n === 54 || n === 55));
});

test("промт-режиссёр: увольнение в середине месяца режет план пропорционально", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  // Последний день работы — 15 декабря (вторник, рабочий).
  const p = promptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-01",
    endsOn: "2026-12-15",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
  });
  const personal = personalWorkdays({ month: MONTH, startsOn: "2026-12-01", endsOn: "2026-12-15", officeWorkdays: office });
  assert.equal(personal.length, 11); // 1–4, 7–11, 14–15
  assert.equal(p.planSeconds, Math.round((20 * 60 * 11) / 22));
  assert.ok(!("2026-12-16" in p.perDay));
});

test("промт-режиссёр: выход в середине месяца (как будущий Денис) — доля от даты выхода", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  const p = promptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-16",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
  });
  // 16 ср, 17 чт, 18 пт, 21–25, 28–30 = 3+5+3 = 11
  assert.equal(Object.keys(p.perDay).length, 11);
  assert.equal(p.planSeconds, Math.round((20 * 60 * 11) / 22));
});

test("больничный и праздник выпадают из личных рабочих дней и уменьшают план", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  const p = promptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-01",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
    awayYmds: ["2026-12-14", "2026-12-15", "2026-12-16"],
  });
  assert.equal(Object.keys(p.perDay).length, 19);
  assert.equal(p.planSeconds, Math.round((20 * 60 * 19) / 22));
  assert.ok(!("2026-12-14" in p.perDay));
  assert.ok(!("2026-12-31" in p.perDay));
});

test("концепт-художник: 17 картинок × рабочие дни, больничный обнуляет день", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  const full = conceptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-01",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
  });
  assert.equal(full.planPictures, 17 * 22);
  const sick = conceptMonthPlan({
    month: MONTH,
    startsOn: "2026-12-01",
    norms: DEFAULT_NORMS,
    officeWorkdays: office,
    awayYmds: ["2026-12-14", "2026-12-15", "2026-12-16"],
  });
  assert.equal(sick.planPictures, 17 * 19);
  assert.equal(sick.perDay["2026-12-01"], 17);
  assert.equal(sick.perDay["2026-12-14"], undefined);
});

test("смена нормы в середине месяца действует с даты и не переписывает прошлые дни", () => {
  const office = dec2026WithHolidayFix(); // арифметика на календаре после исправления Holiday (22 р.д.)
  const norms: RoleNorm[] = [
    { role: "prompt_director", amount: 20, period: "month", effectiveFrom: "2026-12-01" },
    { role: "prompt_director", amount: 30, period: "month", effectiveFrom: "2026-12-16" },
    { role: "concept_artist", amount: 17, period: "workday", effectiveFrom: "2026-12-01" },
    { role: "concept_artist", amount: 20, period: "workday", effectiveFrom: "2026-12-16" },
  ];
  assert.equal(normOn(norms, "prompt_director", "2026-12-15")?.amount, 20);
  assert.equal(normOn(norms, "prompt_director", "2026-12-16")?.amount, 30);
  const pr = promptMonthPlan({ month: MONTH, startsOn: "2026-12-01", norms, officeWorkdays: office });
  // 11 дней по 20 мин и 11 дней по 30 мин (16–30 без выходных: 16–18, 21–25, 28–30 = 11)
  const expected = Math.round((20 * 60 * 11) / 22) + Math.round((30 * 60 * 11) / 22);
  assert.equal(pr.planSeconds, expected);
  const concept = conceptMonthPlan({ month: MONTH, startsOn: "2026-12-01", norms, officeWorkdays: office });
  assert.equal(concept.planPictures, 17 * 11 + 20 * 11);
});

test("0 факта, процент и перевыполнение", () => {
  assert.equal(monthPct(1200, null), 0);
  assert.equal(monthPct(1200, 0), 0);
  assert.equal(monthPct(1200, 1200), 100);
  assert.equal(monthPct(1200, 1800), 150);
  assert.equal(monthPct(0, 0), null);
  assert.equal(roleTone(1200, null, false), "empty");
  assert.equal(roleTone(1200, 0, false), "progress");
  assert.equal(roleTone(1200, 0, true), "missed");
  assert.equal(roleTone(1200, 1200, false), "done");
  assert.equal(roleTone(1200, 1800, false), "over");
  assert.equal(roleTone(0, null, false), "noplan");
  assert.equal(roleTone(0, 10, false), "extra");
});

test("план режиссёра = сумма подтверждённого факта ПР, есть расшифровка", () => {
  const parts = [
    { assignId: "a", name: "Кромский А.", confirmedQty: 8 * 60, pendingQty: 0 },
    { assignId: "b", name: "Баженов М.", confirmedQty: 7 * 60 + 30, pendingQty: 40 },
  ];
  const shared = directorPlanFromPromptFacts({ mode: "shared", parts, monthTitle: "декабрь" });
  assert.equal(shared.planSeconds, 8 * 60 + 7 * 60 + 30);
  assert.match(shared.hint, /Кромский А\. 8:00/);
  assert.match(shared.hint, /Баженов М\. 7:30/);
  assert.match(shared.hint, /15:30/);
  assert.match(shared.hint, /Общий пул/);
  assert.match(shared.hint, /не подтверждено: 0:40/);
  const assigned = directorPlanFromPromptFacts({
    mode: "assigned",
    parts,
    linkedAssignIds: ["a"],
    monthTitle: "декабрь",
  });
  assert.equal(assigned.planSeconds, 8 * 60);
  assert.match(assigned.hint, /закреплённых/);
  assert.ok(!assigned.hint.includes("Баженов"));
});

test("права: факт себе, подтверждение лиду, закрытие, разблокировка только админу", () => {
  const today = "2026-12-02";
  const emp = actorStub({ id: "u-pr", roleCode: "employee", pipeDepts: ["maksarg"] });
  const lead = actorStub({ id: "u-lz", roleCode: "admin", plannerDepts: ["maksarg"] });
  const admin = actorStub({ id: "u-adm", roleCode: "admin", pipeDepts: ["maksarg"] });
  const other = actorStub({ id: "u-x", roleCode: "employee", pipeDepts: ["maksarg"] });

  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: "u-pr", confirmed: false, locked: false, ymd: today, today }), true);
  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: "u-x", confirmed: false, locked: false, ymd: today, today }), false, "чужой факт");
  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: "u-pr", confirmed: true, locked: false, ymd: today, today }), false, "уже подтверждён");
  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: "u-pr", confirmed: false, locked: true, ymd: today, today }), false, "месяц закрыт");
  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: "u-pr", confirmed: false, locked: false, ymd: "2026-12-03", today }), false, "будущий день");
  assert.equal(canSubmitRoleFact(emp, { dept: "maksarg", targetUserId: null, pendingCrm: true, confirmed: false, locked: false, ymd: today, today }), false, "заглушка");
  assert.equal(canSubmitRoleFact(lead, { dept: "maksarg", targetUserId: "u-pr", confirmed: false, locked: false, ymd: "2026-12-01", today }), true, "лид правит чужой неподтверждённый");

  assert.equal(canConfirmRoleFact(emp, { dept: "maksarg", locked: false }), false);
  assert.equal(canConfirmRoleFact(lead, { dept: "maksarg", locked: false }), true);
  assert.equal(canConfirmRoleFact(lead, { dept: "maksarg", locked: true }), false);

  assert.equal(canCloseRoleMonth(emp, { dept: "maksarg", locked: false }), false);
  assert.equal(canCloseRoleMonth(lead, { dept: "maksarg", locked: false }), true);
  assert.equal(canCloseRoleMonth(lead, { dept: "maksarg", locked: true }), false);

  assert.equal(canUnlockRoleMonth(lead, { locked: true }), true, "Залуцкая — admin");
  assert.equal(canUnlockRoleMonth(emp, { locked: true }), false);
  assert.equal(canUnlockRoleMonth(admin, { locked: false }), false);
  assert.equal(canUnlockRoleMonth(actorStub({ id: "s", roleCode: "superadmin" }), { locked: true }), true);
  assert.equal(canUnlockRoleMonth(actorStub({ id: "m", roleCode: "manager", plannerDepts: ["maksarg"] }), { locked: true }), false, "не админ");
});

test("закрытие месяца с неподтверждёнными фактами требует явного подтверждения", () => {
  const pending = [
    { name: "Баженов М.", ymd: "2026-12-02", qtyLabel: "0:40", roleLabel: "Промт-режиссёр" },
    { name: "Урокпаев А.", ymd: "2026-12-02", qtyLabel: "10", roleLabel: "Концепт-художник" },
  ];
  const err = closeMonthError({ pending });
  assert.ok(err);
  assert.match(err!, /2/);
  assert.match(err!, /неподтверждённ/);
  assert.equal(closeMonthError({ pending, confirmPending: false }), err);
  assert.equal(closeMonthError({ pending, confirmPending: true }), null, "явное подтверждение разрешает закрытие");
  assert.equal(closeMonthError({ pending: [] }), null);
  assert.equal(closeMonthError({ pending: [], confirmPending: false }), null);
});


test("общий пул режиссёров: целиком каждому или делится поровну", () => {
  const parts = [
    { assignId: "a", name: "Кромский А.", confirmedQty: 55, pendingQty: 0 },
    { assignId: "b", name: "Баженов М.", confirmedQty: 30, pendingQty: 40 },
  ];
  const sharedA = directorPlanFromPromptFacts({ mode: "shared", pool: "shared", parts, directorCount: 2, directorIndex: 0, monthTitle: "декабрь" });
  const sharedB = directorPlanFromPromptFacts({ mode: "shared", pool: "shared", parts, directorCount: 2, directorIndex: 1, monthTitle: "декабрь" });
  assert.equal(sharedA.planSeconds, 85);
  assert.equal(sharedB.planSeconds, 85);
  assert.equal(sharedA.poolSeconds, 85);
  assert.match(sharedA.hint, /Общий пул/);
  assert.ok(!sharedA.hint.includes("делится"));

  const splitA = directorPlanFromPromptFacts({ mode: "shared", pool: "split", parts, directorCount: 2, directorIndex: 0, monthTitle: "декабрь" });
  const splitB = directorPlanFromPromptFacts({ mode: "shared", pool: "split", parts, directorCount: 2, directorIndex: 1, monthTitle: "декабрь" });
  assert.equal(splitA.planSeconds + splitB.planSeconds, 85, "сумма долей равна пулу");
  assert.equal(splitA.planSeconds, splitDirectorPool(85, 2, 0));
  assert.equal(splitB.planSeconds, splitDirectorPool(85, 2, 1));
  assert.notEqual(splitA.planSeconds, 85);
  assert.match(splitA.hint, /делится поровну между двумя/);
  assert.match(splitA.hint, /из 1:25/);
  // закрепление не делится по общему пулу
  const assigned = directorPlanFromPromptFacts({ mode: "assigned", pool: "split", parts, linkedAssignIds: ["a"], directorCount: 2, directorIndex: 0 });
  assert.equal(assigned.planSeconds, 55);
});

test("splitDirectorPool делит без остатка и с остатком", () => {
  assert.equal(splitDirectorPool(100, 2, 0) + splitDirectorPool(100, 2, 1), 100);
  assert.equal(splitDirectorPool(85, 2, 0) + splitDirectorPool(85, 2, 1), 85);
  assert.equal(splitDirectorPool(85, 1, 0), 85);
  assert.equal(splitDirectorPool(85, 2, 2), 0);
  assert.equal(splitDirectorPool(0, 2, 0), 0);
});

test("факт режиссёра выкл — нельзя внести; вкл — можно себе и лиду", () => {
  const today = "2026-12-02";
  const director = actorStub({ id: "u-dir", roleCode: "employee", pipeDepts: ["maksarg"] });
  const lead = actorStub({ id: "u-lz", roleCode: "admin", plannerDepts: ["maksarg"] });
  const base = { dept: "maksarg", targetUserId: "u-dir", role: "director" as const, confirmed: false, locked: false, ymd: today, today };
  assert.equal(canSubmitRoleFact(director, base), false, "по умолчанию выкл");
  assert.equal(canSubmitRoleFact(director, { ...base, directorFactEnabled: false }), false);
  assert.equal(canSubmitRoleFact(lead, { ...base, directorFactEnabled: false }), false, "лид тоже не вносит, пока выкл");
  assert.equal(canSubmitRoleFact(director, { ...base, directorFactEnabled: true }), true);
  assert.equal(canSubmitRoleFact(lead, { ...base, directorFactEnabled: true }), true, "лид может внести факт режиссёра, когда вкл");
  assert.equal(canSubmitRoleFact(director, { ...base, directorFactEnabled: true, targetUserId: "u-other" }), false, "чужой факт");
  // другие роли не зависят от флага
  const pr = actorStub({ id: "u-pr", roleCode: "employee", pipeDepts: ["maksarg"] });
  assert.equal(canSubmitRoleFact(pr, { dept: "maksarg", targetUserId: "u-pr", role: "prompt_director", directorFactEnabled: false, confirmed: false, locked: false, ymd: today, today }), true);
});

test("сопоставление имён: пусто — не назначено; задано данными — конкретный пользователь", () => {
  assert.deepEqual(ROLE_NAME_SLOTS.map((s) => s.label), ["Александр", "Михаил", "Кирилл", "Денис (ожидается)"]);
  assert.equal(nameSlotState(parseNameMap(null), "alexander").status, "unassigned");
  assert.equal(nameSlotState(parseNameMap(""), "mikhail").status, "unassigned");
  assert.equal(nameSlotState(parseNameMap("{}"), "kirill").status, "unassigned");
  assert.equal(nameSlotState(parseNameMap("not-json"), "alexander").status, "unassigned");
  assert.equal(nameSlotState(parseNameMap({ alexander: { userId: "" } }), "alexander").status, "unassigned");
  assert.equal(nameSlotState(parseNameMap({ alexander: { userId: "   " } }), "alexander").status, "unassigned");
  const mapped = parseNameMap({
    alexander: { userId: "user-1", startsOn: "2026-12-01" },
    mikhail: { userId: "user-2" },
    nobody: { userId: "hacked" },
    kromsky: { userId: "should-ignore" },
  });
  assert.deepEqual(Object.keys(mapped).sort(), ["alexander", "mikhail"]);
  const a = nameSlotState(mapped, "alexander");
  assert.equal(a.status, "assigned");
  if (a.status === "assigned") {
    assert.equal(a.userId, "user-1");
    assert.equal(a.startsOn, "2026-12-01");
  }
  assert.equal(nameSlotState(mapped, "mikhail").status, "assigned");
  assert.equal(nameSlotState(mapped, "kirill").status, "unassigned");
  const fromJson = parseNameMap('{"kirill":{"userId":"user-3"}}');
  assert.equal(nameSlotState(fromJson, "kirill").status, "assigned");
  assert.equal(nameSlotState(fromJson, "alexander").status, "unassigned");
});

test("настройки по умолчанию = текущее поведение; пустая строка БД читается как умолчания", () => {
  assert.deepEqual(DEFAULT_ROLE_SETTINGS, { directorMode: "shared", directorPool: "shared", directorFactEnabled: false, nameMap: {} });
  assert.deepEqual(readRoleSettings(null), DEFAULT_ROLE_SETTINGS);
  assert.deepEqual(readRoleSettings({ directorMode: "weird", directorPool: "weird", directorFactEnabled: null, nameMapJson: "garbage" }), DEFAULT_ROLE_SETTINGS);
  assert.deepEqual(readRoleSettings({ directorMode: "assigned", directorPool: "split", directorFactEnabled: true, nameMapJson: '{"kirill":{"userId":"u3"}}' }), {
    directorMode: "assigned", directorPool: "split", directorFactEnabled: true, nameMap: { kirill: { userId: "u3" } },
  });
});

test("mergeRoleSettings: неуказанное не меняется, неверное отвергается, имена заменяются целиком", () => {
  const was = readRoleSettings({ directorMode: "shared", directorPool: "shared", directorFactEnabled: false, nameMapJson: '{"alexander":{"userId":"u1"}}' });
  const same = mergeRoleSettings(was, {});
  assert.ok(same.ok && JSON.stringify(same.settings) === JSON.stringify(was));
  const split = mergeRoleSettings(was, { directorPool: "split" });
  assert.ok(split.ok && split.settings.directorPool === "split" && split.settings.directorFactEnabled === false && split.settings.nameMap.alexander?.userId === "u1");
  const on = mergeRoleSettings(was, { directorFactEnabled: true });
  assert.ok(on.ok && on.settings.directorFactEnabled === true && on.settings.directorPool === "shared");
  assert.equal(mergeRoleSettings(was, { directorPool: "thirds" }).ok, false);
  assert.equal(mergeRoleSettings(was, { directorMode: "x" }).ok, false);
  assert.equal(mergeRoleSettings(was, { directorFactEnabled: "yes" }).ok, false, "булево — только boolean");
  const replaced = mergeRoleSettings(was, { nameMap: { mikhail: { userId: "u2" }, unknown: { userId: "z" } } });
  assert.ok(replaced.ok && !replaced.settings.nameMap.alexander && replaced.settings.nameMap.mikhail?.userId === "u2" && !("unknown" in replaced.settings.nameMap));
  const cleared = mergeRoleSettings(was, { nameMap: {} });
  assert.ok(cleared.ok && Object.keys(cleared.settings.nameMap).length === 0, "пустая карта снимает назначения → «не назначено»");
});

test("части месяца в сумме дают ровно норму: любые разбиения на 2–3 человека, разные нормы и длины месяца", () => {
  for (const amount of [20, 25, 7.5, 33]) {
    for (let n = 15; n <= 23; n++) {
      const office = Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
      const norms = [{ role: "prompt_director" as const, amount, period: "month" as const, effectiveFrom: "2026-01-01" }];
      const plan = (a: number, b: number) =>
        promptMonthPlan({ month: "2026-11", startsOn: office[a], endsOn: office[b], norms, officeWorkdays: office }).planSeconds;
      const total = Math.round(amount * 60);
      assert.equal(plan(0, n - 1), total, `полный месяц: ${amount} мин, ${n} дн.`);
      for (let a = 1; a < n; a++) {
        assert.equal(plan(0, a - 1) + plan(a, n - 1), total, `2 части: ${amount} мин, ${n} дн., split ${a}`);
        for (let b = a + 1; b < n; b++) {
          assert.equal(plan(0, a - 1) + plan(a, b - 1) + plan(b, n - 1), total, `3 части: ${amount} мин, ${n} дн., ${a}/${b}`);
        }
      }
    }
  }
});

test("смена нормы в середине месяца: части месяца всё равно дают сумму серий", () => {
  const office = Array.from({ length: 20 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const norms = [
    { role: "prompt_director" as const, amount: 20, period: "month" as const, effectiveFrom: "2026-01-01" },
    { role: "prompt_director" as const, amount: 40, period: "month" as const, effectiveFrom: "2026-11-11" },
  ];
  const whole = promptMonthPlan({ month: "2026-11", startsOn: "2026-11-01", norms, officeWorkdays: office }).planSeconds;
  assert.equal(whole, 600 + 1200, "10 дней по 20 мин/20 + 10 дней по 40 мин/20");
  const l = promptMonthPlan({ month: "2026-11", startsOn: "2026-11-01", endsOn: "2026-11-07", norms, officeWorkdays: office }).planSeconds;
  const r = promptMonthPlan({ month: "2026-11", startsOn: "2026-11-08", norms, officeWorkdays: office }).planSeconds;
  assert.equal(l + r, whole);
});

test("splitDirectorPool: сумма долей = целому, доли различаются не больше чем на 1, для любых пулов и числа режиссёров", () => {
  for (let total = 0; total <= 400; total++) {
    for (let n = 1; n <= 7; n++) {
      const parts = Array.from({ length: n }, (_, i) => splitDirectorPool(total, n, i));
      assert.equal(parts.reduce((x, y) => x + y, 0), total, `пул ${total}/${n}`);
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 1);
    }
  }
  assert.equal(splitDirectorPool(85, 2, 0) + splitDirectorPool(85, 2, 1), 85, "0:42 + 0:43 = 1:25, минута не теряется");
  assert.equal(splitDirectorPool(0, 3, 1), 0);
  assert.equal(splitDirectorPool(10, 0, 0), 0, "нет режиссёров — нет деления на ноль");
});

test("нулевой факт: процент плана не делится на ноль", () => {
  assert.equal(monthPct(0, 0), null);
  assert.equal(monthPct(0, 50), null);
  assert.equal(monthPct(100, 0), 0);
  assert.equal(monthPct(100, null), 0);
  const zero = directorPlanFromPromptFacts({ mode: "shared", pool: "split", directorCount: 3, directorIndex: 1, parts: [{ assignId: "a", name: "А", confirmedQty: 0, pendingQty: 0 }] });
  assert.equal(zero.planSeconds, 0);
  assert.equal(zero.poolSeconds, 0);
});

test("увольнение и период назначения: effectiveEndsOn, ymdInAssignPeriod", () => {
  assert.equal(effectiveEndsOn(null, null), null);
  assert.equal(effectiveEndsOn("2026-11-20", null), "2026-11-20");
  assert.equal(effectiveEndsOn(null, "2026-11-17"), "2026-11-16", "день увольнения уже не считается");
  assert.equal(effectiveEndsOn("2026-11-10", "2026-11-17"), "2026-11-10", "раньше закончилась роль — берём её дату");
  assert.equal(effectiveEndsOn("2026-11-30", "2026-11-17"), "2026-11-16");
  assert.equal(ymdInAssignPeriod("2026-11-16", null, "2026-11-15"), false);
  assert.equal(ymdInAssignPeriod("2026-11-16", null, "2026-11-16"), true);
  assert.equal(ymdInAssignPeriod("2026-11-01", "2026-11-15", "2026-11-15"), true);
  assert.equal(ymdInAssignPeriod("2026-11-01", "2026-11-15", "2026-11-16"), false);
});

test("слот «Денис (ожидается)» есть в списке слотов и по умолчанию не назначен", () => {
  const denis = ROLE_NAME_SLOTS.find((x) => x.key === "denis");
  assert.ok(denis);
  assert.equal(nameSlotState({}, "denis").status, "unassigned");
  assert.deepEqual(parseNameMap({ denis: { userId: "u1", startsOn: "2026-11-16" } }), { denis: { userId: "u1", startsOn: "2026-11-16" } });
});

test("пул режиссёров по датам: split при любых сменах состава — сумма долей = пулу дней с режиссёрами, у каждого не больше полной доли", () => {
  const office = Array.from({ length: 22 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 400; k++) {
    const nDir = 1 + rnd(4);
    const directors = Array.from({ length: nDir }, (_, i) => {
      const a = rnd(22), b = a + rnd(22 - a);
      return { id: `d${i}`, startsOn: office[a], endsOn: rnd(3) ? office[b] : null };
    });
    const parts = Array.from({ length: 1 + rnd(3) }, (_, i) => ({ assignId: `p${i}`, confirmedQty: rnd(3000), startsOn: office[0], endsOn: null }));
    const r = directorPoolShares({ mode: "shared", pool: "split", officeWorkdays: office, directors, parts });
    const sum = Object.values(r.shares).reduce((x, y) => x + y, 0);
    assert.equal(sum, r.distributed);
    const covered = office.filter((y) => directors.some((d) => d.startsOn <= y && (!d.endsOn || y <= d.endsOn))).length;
    assert.equal(r.distributed, Math.round((r.poolSeconds * covered) / 22), `пул × покрытые дни / 22 (k=${k})`);
    const full = directorPoolShares({ mode: "shared", pool: "shared", officeWorkdays: office, directors, parts });
    for (const d of directors) assert.ok(r.shares[d.id] <= full.shares[d.id] + 1, "доля split не больше доли общего пула");
  }
});

test("пул режиссёров по датам: смена в середине месяца — пропорция по рабочим дням; общий пул при полном составе = весь пул", () => {
  const office = Array.from({ length: 22 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const parts = [{ assignId: "a", confirmedQty: 85, startsOn: office[0], endsOn: null }];
  const both = directorPoolShares({ mode: "shared", pool: "split", officeWorkdays: office, directors: [{ id: "x", startsOn: office[0], endsOn: null }, { id: "y", startsOn: office[0], endsOn: null }], parts });
  assert.deepEqual(Object.values(both.shares).sort(), [42, 43], "0:42 + 0:43 = 1:25");
  const swap = directorPoolShares({
    mode: "shared", pool: "shared", officeWorkdays: office,
    directors: [{ id: "old", startsOn: office[0], endsOn: office[10] }, { id: "new", startsOn: office[11], endsOn: null }],
    parts: [{ assignId: "a", confirmedQty: 2200, startsOn: office[0], endsOn: null }],
  });
  assert.deepEqual(swap.shares, { old: 1100, new: 1100 }, "11 + 11 дней из 22");
  assert.equal(swap.distributed, 2200);
  const none = directorPoolShares({ mode: "shared", pool: "split", officeWorkdays: office, directors: [], parts });
  assert.deepEqual(none.shares, {});
  assert.equal(none.distributed, 0, "режиссёров нет — деления на ноль нет");
});

test("закрепление (assigned) действует только со своей даты", () => {
  const office = Array.from({ length: 20 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const directors = [{ id: "d", startsOn: "2026-01-01", endsOn: null }];
  const parts = [{ assignId: "p", confirmedQty: 2000, startsOn: "2026-11-01", endsOn: null }];
  const future = directorPoolShares({ mode: "assigned", pool: "shared", officeWorkdays: office, directors, parts, links: [{ directorId: "d", promptId: "p", startsOn: "2026-12-01", endsOn: null }] });
  assert.equal(future.shares.d, 0, "закрепление с декабря в ноябре не считается");
  const half = directorPoolShares({ mode: "assigned", pool: "shared", officeWorkdays: office, directors, parts, links: [{ directorId: "d", promptId: "p", startsOn: office[10], endsOn: null }] });
  assert.equal(half.shares.d, 1000, "с 11-го рабочего дня — половина факта ПР");
});

test("largestRemainder: сумма = цели", () => {
  assert.deepEqual(largestRemainder([1 / 3, 1 / 3, 1 / 3], 1), [1, 0, 0]);
  assert.deepEqual(largestRemainder([179.99999999, 86.0869, 93.913], 360), [180, 86, 94]);
});
