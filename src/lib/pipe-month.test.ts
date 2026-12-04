import assert from "node:assert/strict";
import { test } from "node:test";
import { holidayOn, isOfficeWorkday } from "@/lib/holiday-days";
import {
  allocateMonth,
  approvedVacationSpans,
  countedMonthPlanMin,
  dismissedFromYmd,
  isAutoDayPlan,
  monthEnd,
  monthOverrunHint,
  monthPlanError,
  projectCountedPlanMin,
  rebalanceShares,
  spreadMinutes,
  workdaysForUser,
  actorStub,
  monthOfYmd,
} from "@/lib/pipe-month";

const MONTH = "2026-11";
const USER = "u1";

test("ноябрь 2026: 4.11 — праздник, не рабочий день", () => {
  assert.equal(holidayOn("2026-11-04")?.dayOff, true);
  assert.equal(isOfficeWorkday("2026-11-04"), false);
  assert.equal(isOfficeWorkday("2026-11-03"), true);
  assert.equal(isOfficeWorkday("2026-11-07"), false);
  assert.equal(monthEnd(MONTH), "2026-11-30");
  assert.equal(monthOfYmd("2026-11-12"), MONTH);
});

test("раскладка с праздником 4.11 и отстранением", () => {
  const suspensions = [{ userId: USER, fromYmd: "2026-11-09", toYmd: "2026-11-10" }];
  const days = workdaysForUser(MONTH, "2026-11-01", { userId: USER, suspensions });
  assert.ok(!days.includes("2026-11-04"), "праздник 4.11 не входит");
  assert.ok(!days.includes("2026-11-09") && !days.includes("2026-11-10"), "отстранение 9–10.11 не входит");
  assert.ok(days.includes("2026-11-03") && days.includes("2026-11-05") && days.includes("2026-11-11"));
  // с 1 по 30 ноября без 4, 9, 10 и выходных — 18 рабочих (20 офисных минус 2 отстранения)
  assert.equal(days.length, 18);
  const spread = spreadMinutes(1800, days);
  assert.equal(0, [...spread.values()].reduce((s, n) => s + n, 0) - 1800);
  assert.equal(spread.get("2026-11-04"), undefined);
  assert.equal(spread.get("2026-11-09"), undefined);
});

test("остаток от округления — на первые дни и первых людей", () => {
  const days = spreadMinutes(100, ["d1", "d2", "d3"]);
  assert.deepEqual([days.get("d1"), days.get("d2"), days.get("d3")], [34, 33, 33]);
  const people = rebalanceShares(10, [], ["a", "b", "c"]);
  assert.deepEqual(
    people.shares.map((s) => s.minutes),
    [4, 3, 3],
  );
  assert.equal(people.leftover, 0);
});

test("пересчёт посреди месяца трогает только дни начиная с сегодня", () => {
  const today = "2026-11-12";
  const prevAllocs = [
    { userId: USER, ymd: "2026-11-05", minutes: 40 },
    { userId: USER, ymd: "2026-11-06", minutes: 40 },
    { userId: USER, ymd: "2026-11-11", minutes: 40 },
    { userId: USER, ymd: "2026-11-12", minutes: 40 },
    { userId: USER, ymd: "2026-11-13", minutes: 40 },
  ];
  const entries = prevAllocs.map((a) => ({ userId: a.userId, ymd: a.ymd, planMin: a.minutes, planAt: "2026-11-01" }));
  const result = allocateMonth({
    month: MONTH,
    today,
    shares: [{ userId: USER, minutes: 400 }],
    suspensions: [],
    entries,
    prevAllocs,
  });
  assert.deepEqual(
    result.frozen.map((f) => f.ymd).sort(),
    ["2026-11-05", "2026-11-06", "2026-11-11"],
  );
  assert.ok(result.allocs.every((a) => a.ymd >= today), "будущее с сегодня");
  assert.ok(!result.allocs.some((a) => a.ymd < today));
  assert.equal(
    result.frozen.reduce((s, a) => s + a.minutes, 0) + result.allocs.reduce((s, a) => s + a.minutes, 0) +
      // ручных будущих нет; прошлые без ведомости тоже в frozenPlan через entries
      0,
    400,
  );
  // прошлые 40*3=120 заморожены, остаток 280 на дни с 12
  assert.equal(result.allocs.reduce((s, a) => s + a.minutes, 0), 280);
  const on12 = result.allocs.find((a) => a.ymd === "2026-11-12");
  assert.ok(on12 && on12.minutes > 0);
});

test("добавление и удаление человека из команды: авто-доли поровну, ручные сохраняются", () => {
  const start = rebalanceShares(90, [], ["a", "b"]);
  assert.deepEqual(
    start.shares.map((s) => [s.userId, s.minutes, s.manual]),
    [
      ["a", 45, false],
      ["b", 45, false],
    ],
  );
  const withManual = rebalanceShares(
    90,
    [
      { userId: "a", minutes: 60, manual: true },
      { userId: "b", minutes: 30, manual: false },
    ],
    ["a", "b", "c"],
  );
  const a = withManual.shares.find((s) => s.userId === "a")!;
  assert.equal(a.minutes, 60);
  assert.equal(a.manual, true);
  const auto = withManual.shares.filter((s) => !s.manual);
  assert.deepEqual(
    auto.map((s) => [s.userId, s.minutes]),
    [
      ["b", 15],
      ["c", 15],
    ],
  );
  const removed = rebalanceShares(
    90,
    [
      { userId: "a", minutes: 60, manual: true },
      { userId: "b", minutes: 15, manual: false },
      { userId: "c", minutes: 15, manual: false },
    ],
    ["b", "c"],
  );
  const hanging = removed.shares.find((s) => s.userId === "a")!;
  assert.equal(hanging.manual, true);
  assert.equal(hanging.minutes, 60);
  assert.equal(removed.leftover, 60);
  assert.deepEqual(
    removed.shares.filter((s) => s.userId !== "a").map((s) => [s.userId, s.minutes]),
    [
      ["b", 15],
      ["c", 15],
    ],
  );
});

test("запись плана месяца: canPlan пишет, остальные получают отказ (как 403 в API)", () => {
  const employee = actorStub({ roleCode: "employee", pipeDepts: ["maksarg"] });
  assert.equal(monthPlanError(employee, "maksarg"), "Нет права планировать в этом отделе");
  // флаговый сотрудник (не планировщик) — тоже только чтение
  const flagged = actorStub({ roleCode: "employee", pipeDepts: ["maksarg"], plannerDepts: [] });
  assert.equal(monthPlanError(flagged, "maksarg"), "Нет права планировать в этом отделе");
  const planner = actorStub({ roleCode: "admin", plannerDepts: ["maksarg"] });
  assert.equal(monthPlanError(planner, "maksarg"), null);
  const su = actorStub({ roleCode: "superadmin" });
  assert.equal(monthPlanError(su, "maksarg"), null);
  const other = actorStub({ roleCode: "admin", plannerDepts: ["mult"] });
  assert.equal(monthPlanError(other, "maksarg"), "Нет права планировать в этом отделе");
});

test("deletedAt задаёт дату увольнения; без него человек активен до конца месяца", () => {
  const suspensions: { userId: string; fromYmd: string; toYmd: string }[] = [];
  assert.equal(dismissedFromYmd(null), null);
  assert.equal(dismissedFromYmd("2026-11-20T09:00:00+06:00"), "2026-11-20");
  const after = workdaysForUser(MONTH, "2026-11-01", {
    userId: USER,
    deletedAt: "2026-11-20T12:00:00+06:00",
    suspensions,
  });
  assert.ok(after.includes("2026-11-19"));
  assert.ok(!after.includes("2026-11-20") && !after.includes("2026-11-23"));
  const noDate = workdaysForUser(MONTH, "2026-11-01", { userId: USER, deletedAt: null, suspensions });
  assert.ok(noDate.includes("2026-11-30"), "без deletedAt — до конца месяца");
});

test("ручной дневной план не считается авто и не перезаписывается", () => {
  assert.equal(isAutoDayPlan(undefined, undefined), true);
  assert.equal(isAutoDayPlan({ userId: "u", ymd: "2026-11-16", planMin: 30, planAt: "x" }, { userId: "u", ymd: "2026-11-16", minutes: 30 }), true);
  assert.equal(isAutoDayPlan({ userId: "u", ymd: "2026-11-16", planMin: 90, planAt: "x" }, { userId: "u", ymd: "2026-11-16", minutes: 30 }), false);
  assert.equal(isAutoDayPlan({ userId: "u", ymd: "2026-11-16", planMin: 90, planAt: "x" }, undefined), false);
  const result = allocateMonth({
    month: MONTH,
    today: "2026-11-16",
    shares: [{ userId: USER, minutes: 100 }],
    suspensions: [],
    entries: [{ userId: USER, ymd: "2026-11-16", planMin: 40, planAt: "manual" }],
    prevAllocs: [],
  });
  assert.ok(!result.allocs.some((a) => a.ymd === "2026-11-16"), "ручной день 16.11 не перезаписан");
  assert.equal(result.allocs.reduce((s, a) => s + a.minutes, 0), 60);
});

test("одобренный отпуск вычитается из рабочих дней", () => {
  const vac = approvedVacationSpans([
    { userId: USER, type: "vacation", status: "accepted", payloadJson: JSON.stringify({ from: "2026-11-16", to: "2026-11-20" }) },
  ]);
  const days = workdaysForUser(MONTH, "2026-11-01", { userId: USER, suspensions: [], vacations: vac });
  assert.ok(!days.includes("2026-11-16") && !days.includes("2026-11-20"));
  assert.ok(days.includes("2026-11-13") && days.includes("2026-11-23"));
  // без одобрения — дни на месте
  const pending = approvedVacationSpans([
    { userId: USER, type: "vacation", status: "review", payloadJson: JSON.stringify({ from: "2026-11-16", to: "2026-11-20" }) },
  ]);
  assert.equal(pending.length, 0);
  const unpaid = approvedVacationSpans([
    { userId: USER, type: "unpaid_leave", status: "accepted", payloadJson: JSON.stringify({ from: "2026-11-23", to: "2026-11-23" }) },
  ]);
  const days2 = workdaysForUser(MONTH, "2026-11-01", { userId: USER, suspensions: [], vacations: unpaid });
  assert.ok(!days2.includes("2026-11-23"));
});

test("после отмены или отклонения отпуска дни возвращаются и заполняются с сегодня", () => {
  const payload = JSON.stringify({ from: "2026-11-16", to: "2026-11-18" });
  const accepted = approvedVacationSpans([{ userId: USER, type: "vacation", status: "accepted", payloadJson: payload }]);
  const rejected = approvedVacationSpans([{ userId: USER, type: "vacation", status: "rejected", payloadJson: payload }]);
  const rework = approvedVacationSpans([{ userId: USER, type: "vacation", status: "rework", payloadJson: payload }]);
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 0);
  assert.equal(rework.length, 0);
  const today = "2026-11-12";
  const withVac = allocateMonth({
    month: MONTH,
    today,
    shares: [{ userId: USER, minutes: 100 }],
    suspensions: [],
    vacations: accepted,
    entries: [],
    prevAllocs: [],
  });
  assert.ok(!withVac.allocs.some((a) => a.ymd >= "2026-11-16" && a.ymd <= "2026-11-18"));
  assert.equal(withVac.allocs.reduce((s, a) => s + a.minutes, 0), 100);
  const cancelled = allocateMonth({
    month: MONTH,
    today,
    shares: [{ userId: USER, minutes: 100 }],
    suspensions: [],
    vacations: rejected,
    entries: withVac.allocs.map((a) => ({ userId: a.userId, ymd: a.ymd, planMin: a.minutes, planAt: "auto" })),
    prevAllocs: withVac.allocs,
  });
  // дни 16–18 снова рабочие; прошедшие до today заморожены; раскладка с сегодня может занять 16–18
  assert.ok(cancelled.allocs.some((a) => a.ymd >= "2026-11-16" && a.ymd <= "2026-11-18"), "после отмены дни 16–18 снова заполняются");
  assert.ok(cancelled.allocs.every((a) => a.ymd >= today));
  assert.ok(!cancelled.frozen.some((f) => f.ymd >= today));
});

test("ручные дневные записи засчитываются в долю, авто — только остаток", () => {
  const today = "2026-11-16";
  const result = allocateMonth({
    month: MONTH,
    today,
    shares: [{ userId: USER, minutes: 100 }],
    suspensions: [],
    vacations: [],
    entries: [
      { userId: USER, ymd: "2026-11-16", planMin: 40, planAt: "manual" },
      { userId: USER, ymd: "2026-11-11", planMin: 10, planAt: "manual" },
    ],
    prevAllocs: [],
  });
  const stat = result.stats.find((s) => s.userId === USER)!;
  assert.equal(stat.manualMin, 50);
  assert.equal(stat.overrun, false);
  assert.equal(result.allocs.reduce((s, a) => s + a.minutes, 0), 50);
  assert.ok(!result.allocs.some((a) => a.ymd === "2026-11-16"));
  assert.equal(countedMonthPlanMin(100, 50, 50), 100);
});

test("перебор: авто = 0 и стоит флаг перебора", () => {
  const result = allocateMonth({
    month: MONTH,
    today: "2026-11-16",
    shares: [{ userId: USER, minutes: 450 }],
    suspensions: [],
    vacations: [],
    entries: [
      { userId: USER, ymd: "2026-11-02", planMin: 400, planAt: "manual" },
      { userId: USER, ymd: "2026-11-16", planMin: 350, planAt: "manual" },
    ],
    prevAllocs: [],
  });
  const stat = result.stats[0];
  assert.equal(stat.manualMin, 750);
  assert.equal(stat.overrun, true);
  assert.equal(stat.overrunBy, 300);
  assert.equal(result.allocs.length, 0);
  assert.equal(countedMonthPlanMin(450, 750, 0), 450);
  assert.equal(
    monthOverrunHint(750, 450),
    "Ручные дневные планы 12:30 больше доли 7:30 на 5:00",
  );
});

test("сумма плана проекта не больше заданного объёма", () => {
  const people = [
    { shareMin: 450, manualMin: 1260, autoMin: 0 }, // перебор
    { shareMin: 450, manualMin: 100, autoMin: 350 },
    { shareMin: 450, manualMin: 0, autoMin: 450 },
    { shareMin: 450, manualMin: 0, autoMin: 200 },
  ];
  const plan = projectCountedPlanMin(1800, people);
  assert.ok(plan <= 1800);
  assert.equal(plan, 450 + 450 + 450 + 200);
  assert.equal(projectCountedPlanMin(1800, people.map((p) => ({ ...p, autoMin: 450, manualMin: 0 }))), 1800);
});
