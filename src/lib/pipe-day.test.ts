import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PIPE_DAY_MAX_MIN,
  canAddPipeDayMember,
  canClose,
  canFact,
  canManagePlanners,
  canPlan,
  canView,
  isPipeDayMemberDeptName,
  pipeDayMemberFilterApplies,
  dayFinal,
  entryStatus,
  fmtMinutes,
  parseHm,
  parseMinutes,
  totals,
  totalsTone,
  type PlanActor,
} from "./pipe-day";

const ok = (raw: unknown) => {
  const r = parseMinutes(raw);
  assert.ok(r.ok, `ожидали успех для ${JSON.stringify(raw)}: ${!r.ok ? r.error : ""}`);
  return r.minutes;
};
const fail = (raw: unknown) => assert.equal(parseMinutes(raw).ok, false, `ожидали ошибку для ${JSON.stringify(raw)}`);

test("парсинг Ч:ММ и минут", () => {
  assert.equal(ok("1:30"), 90);
  assert.equal(ok("0:50"), 50);
  assert.equal(ok(" 2:05 "), 125);
  assert.equal(ok("1.30"), 90);
  assert.equal(ok("0:00"), 0);
  assert.equal(ok("90"), 90);
  assert.equal(ok("45м"), 45);
  assert.equal(ok("45 мин"), 45);
  assert.equal(ok("1ч"), 60);
  assert.equal(ok("1ч 30м"), 90);
  assert.equal(ok("1,5ч"), 90);
  assert.equal(ok("16:00"), PIPE_DAY_MAX_MIN);
  assert.equal(ok(""), null);
  assert.equal(ok("   "), null);
  assert.equal(ok(null), null);
  assert.equal(ok(75), 75);
  fail("1:60");
  fail("1:5");
  fail("16:01");
  fail("961");
  fail("-5");
  fail(-5);
  fail(1.5);
  fail("abc");
  fail("1:30:00");
  fail({});
});

test("форматирование минут", () => {
  assert.equal(fmtMinutes(90), "1:30");
  assert.equal(fmtMinutes(50), "0:50");
  assert.equal(fmtMinutes(0), "0:00");
  assert.equal(fmtMinutes(605), "10:05");
  assert.equal(fmtMinutes(null), "—");
  assert.equal(parseHm("18:00"), 1080);
  assert.equal(parseHm("24:00"), null);
  assert.equal(parseHm("9:5"), null);
});

const T = "2026-11-11";
test("граница 18:00 по Омску и «Закрыть день»", () => {
  const base = { ymd: T, today: T, dayEndMin: 1080, closed: false };
  assert.equal(dayFinal({ ...base, nowMin: 1079 }), false, "17:59 — день ещё идёт");
  assert.equal(dayFinal({ ...base, nowMin: 1080 }), true, "18:00 — итог");
  assert.equal(dayFinal({ ...base, nowMin: 600, closed: true }), true, "закрыт вручную в 10:00");
  assert.equal(dayFinal({ ...base, ymd: "2026-11-10", nowMin: 0 }), true, "вчера — итог");
  assert.equal(dayFinal({ ...base, ymd: "2026-11-12", nowMin: 1300 }), false, "завтра — не итог");
  assert.equal(dayFinal({ ...base, dayEndMin: 1140, nowMin: 1100 }), false, "конец дня отдела 19:00");
});

test("статусы строки", () => {
  const s = (planMin: number, factMin: number | null, final: boolean, comment = "") => entryStatus({ planMin, factMin, comment, final });
  assert.equal(s(90, null, false), "empty", "серый: факт не внесён");
  assert.equal(s(90, 30, false), "progress", "день идёт — нейтральный");
  assert.equal(s(90, 90, false), "done", "зелёный сразу");
  assert.equal(s(50, 70, false), "over", "перелив сразу");
  assert.equal(s(90, 30, true), "missed", "красный после конца дня");
  assert.equal(s(90, 30, true, "  жду ревью  "), "excused", "жёлтый — есть комментарий");
  assert.equal(s(90, 30, true, "   "), "missed", "пробелы — не комментарий");
  assert.equal(s(90, null, true), "missed", "не внёс к концу дня — красный");
  assert.equal(s(90, null, true, "болел"), "excused");
  assert.equal(s(90, 90, true), "done");
  assert.equal(s(0, null, true), "noplan", "нулевой план");
  assert.equal(s(0, 40, false), "extra", "работа вне плана");
});

test("проценты: сумма факта / сумма плана, нулевой план и отстранённые без плана не считаются", () => {
  const rows = [
    { planMin: 90, factMin: 90 }, // Александр — выполнил
    { planMin: 50, factMin: 70 }, // Максим — перевыполнил
    { planMin: 60, factMin: 30 }, // недовыполнил
    { planMin: 0, factMin: null }, // отстранённый без плана
    { planMin: 0, factMin: 120 }, // выходной, но поработал вне плана
  ];
  const t = totals(rows);
  assert.equal(t.planMin, 200);
  assert.equal(t.factMin, 190);
  assert.equal(t.pct, 95);
  assert.equal(t.cappedMin, 170, "перевыполнение Максима не закрывает недовыполнение");
  assert.equal(t.coverPct, 85);
  assert.equal(t.rows, 3);
  assert.equal(t.doneRows, 2);
  assert.equal(totalsTone(t, false), "progress");
  assert.equal(totalsTone(t, true), "missed");
  const over = totals([{ planMin: 50, factMin: 56 }]);
  assert.equal(over.pct, 112);
  assert.equal(totalsTone(over, false), "over");
  const empty = totals([{ planMin: 0, factMin: null }]);
  assert.equal(empty.pct, null, "нет плана — процента нет (не 0 и не деление на ноль)");
  assert.equal(totalsTone(empty, true), "none");
  // 100% ровно, но один перевыполнил, другой нет — не «зелёный»
  const mix = totals([{ planMin: 60, factMin: 90 }, { planMin: 60, factMin: 30 }]);
  assert.equal(mix.pct, 100);
  assert.equal(totalsTone(mix, false), "progress");
  assert.equal(totalsTone(totals([{ planMin: 60, factMin: 60 }]), false), "done");
});

const actor = (over: Partial<PlanActor> = {}): PlanActor => ({
  id: "u-emp",
  roleCode: "employee",
  permissions: ["prod.view", "prod.work"],
  pipeDepts: ["mult", "maksarg", "smm", "events"],
  plannerDepts: [],
  ...over,
});

test("права: планировщик / суперадмин / pipeline.plan / чужой отдел", () => {
  const planner = actor({ id: "u-lz", roleCode: "admin", plannerDepts: ["maksarg"] });
  assert.equal(canPlan(planner, "maksarg"), true);
  assert.equal(canPlan(planner, "mult"), false, "назначен только на maksarg");
  assert.equal(canPlan(actor({ roleCode: "superadmin" }), "mult"), true);
  assert.equal(canPlan(actor(), "maksarg"), false, "сотрудник не планирует");
  assert.equal(canPlan(actor({ roleCode: "admin", permissions: ["users.manage"] }), "maksarg"), false, "роль admin без права — нет");
  const role = actor({ permissions: ["pipeline.plan"], pipeDepts: ["smm", "events"] });
  assert.equal(canPlan(role, "smm"), true, "право роли — в доступных отделах");
  assert.equal(canPlan(role, "maksarg"), false, "право роли — не в чужом отделе");
  assert.equal(canPlan({ ...planner, readOnly: true }, "maksarg"), false, "отстранён read-only — нельзя");
  assert.equal(canView(actor({ pipeDepts: ["smm"] }), "maksarg"), false);
  assert.equal(canView(actor({ pipeDepts: ["smm"], plannerDepts: ["maksarg"] }), "maksarg"), true);
  assert.equal(canManagePlanners(actor({ roleCode: "superadmin" })), true);
  assert.equal(canManagePlanners(actor({ permissions: ["roles.manage"] })), true);
  assert.equal(canManagePlanners(planner), false);
});

test("права на факт: себе сегодня — да; другому, задним числом, в будущее — 403", () => {
  const emp = actor();
  const f = (o: Partial<Parameters<typeof canFact>[1]>, a = emp) => canFact(a, { dept: "maksarg", targetUserId: emp.id, ymd: T, today: T, member: true, ...o });
  assert.equal(f({}), true, "себе за сегодня");
  assert.equal(f({ targetUserId: "u-other" }), false, "другому — нельзя");
  assert.equal(f({ ymd: "2026-11-10" }), false, "задним числом — нельзя");
  assert.equal(f({ ymd: "2026-11-12" }), false, "в будущее — нельзя");
  assert.equal(f({ member: false }), false, "не в проекте — нельзя");
  assert.equal(f({}, actor({ pipeDepts: ["smm"] })), false, "чужой отдел — нельзя");
  const planner = actor({ id: "u-lz", plannerDepts: ["maksarg"] });
  assert.equal(f({ targetUserId: "u-other", ymd: "2026-11-05" }, planner), true, "планировщик задним числом");
  assert.equal(f({ ymd: "2026-11-12" }, planner), false, "даже планировщик — не в будущее");
  assert.equal(f({ targetUserId: "u-other", ymd: "2026-11-05" }, actor({ roleCode: "superadmin" })), true);
  assert.equal(f({ dept: "mult", targetUserId: "u-other" }, planner), false, "планировщик чужого отдела");
});

test("«Закрыть день»: себе сегодня; чужой/прошлый — только планировщик", () => {
  const emp = actor();
  const c = (o: Partial<Parameters<typeof canClose>[1]>, a = emp) => canClose(a, { dept: "maksarg", targetUserId: emp.id, ymd: T, today: T, ...o });
  assert.equal(c({}), true);
  assert.equal(c({ targetUserId: "x" }), false);
  assert.equal(c({ ymd: "2026-11-10" }), false);
  assert.equal(c({ ymd: "2026-11-10", targetUserId: "x" }, actor({ plannerDepts: ["maksarg"] })), true);
});

test("имя кадрового отдела «Программирование» распознаётся, но больше не ограничивает команду", () => {
  assert.equal(isPipeDayMemberDeptName("Программирование"), true);
  assert.equal(isPipeDayMemberDeptName(" Программирование "), true);
  assert.equal(isPipeDayMemberDeptName("Администрация"), false);
  assert.equal(isPipeDayMemberDeptName("Анимация"), false);
  assert.equal(isPipeDayMemberDeptName(""), false);
  assert.equal(isPipeDayMemberDeptName(null), false);
});

test("в команду maksarg можно добавить активного из любого кадрового отдела, уволенных нельзя", () => {
  const prog = { pipeDept: "maksarg", status: "active", departmentName: "Программирование" };
  assert.equal(canAddPipeDayMember(prog), true);
  assert.equal(canAddPipeDayMember({ ...prog, departmentName: "Администрация" }), true, "не программист — можно");
  assert.equal(canAddPipeDayMember({ ...prog, departmentName: "Анимация" }), true);
  assert.equal(canAddPipeDayMember({ ...prog, departmentName: "" }), true, "без кадрового отдела — можно, отдел в карточке не меняем");
  assert.equal(canAddPipeDayMember({ ...prog, status: "dismissed" }), false, "уволенный — нельзя");
  assert.equal(canAddPipeDayMember({ ...prog, status: "active", deletedAt: "2026-11-01" }), false, "удалённый — нельзя");
  assert.equal(
    canAddPipeDayMember({ pipeDept: "mult", status: "active", departmentName: "Анимация" }),
    true,
  );
  assert.equal(
    canAddPipeDayMember({ pipeDept: "maksarg", status: "dismissed", departmentName: "Анимация" }),
    false,
    "уволенного из другого кадрового отдела тоже нельзя",
  );
});
