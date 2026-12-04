import { test } from "node:test";
import assert from "node:assert/strict";
import { dayplanOnlyDecision, dayplanOnlyRelevant, dayplanUrl, effectiveDayplanOnly } from "./dayplan-only";
import { canManageDayplanOnly, canManagePlanners, canPlan, canView, type PlanActor } from "./pipe-day";

const sp = (q = "") => new URLSearchParams(q);
const D = "maksarg";
const PLAN = "/prod/pipeline?dept=maksarg&view=plan";

test("effectiveDayplanOnly: суперадмин игнорирует флаг, остальные — по строке", () => {
  assert.equal(effectiveDayplanOnly("superadmin", D), null);
  assert.equal(effectiveDayplanOnly("admin", D), D);
  assert.equal(effectiveDayplanOnly("employee", D), D);
  assert.equal(effectiveDayplanOnly("employee", null), null);
  assert.equal(effectiveDayplanOnly("employee", ""), null);
});

test("dayplanUrl", () => {
  assert.equal(dayplanUrl(D), PLAN);
  assert.equal(dayplanUrl(D, { date: "2026-11-10", span: "week" }), PLAN + "&date=2026-11-10&span=week");
  assert.equal(dayplanUrl(D, { date: "2026-11-10", span: "month" }), PLAN + "&date=2026-11-10&span=month");
  assert.equal(dayplanUrl(D, { span: "month" }), PLAN + "&span=month");
  assert.equal(dayplanUrl(D, { date: "bad", span: "x" }), PLAN);
});

test("без флага — всё как раньше", () => {
  for (const p of ["/prod", "/prod/board", "/prod/pipeline", "/api/prod/tasks", "/api/prod/pipeline"]) {
    assert.deepEqual(dayplanOnlyDecision(p, sp(), null), { kind: "pass" });
  }
});

test("страницы /prod/* с флагом → редирект на План дня", () => {
  for (const p of ["/prod", "/prod/", "/prod/done", "/prod/board", "/prod/trash", "/prod/scores", "/prod/new", "/prod/jobs", "/prod/jobs/x", "/prod/jobs/new", "/prod/tasks/abc", "/prod/pipeline/series"]) {
    assert.deepEqual(dayplanOnlyDecision(p, sp(), D), { kind: "redirect", to: PLAN }, p);
  }
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg"), D), { kind: "redirect", to: PLAN });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=mult&view=plan&date=2026-11-10"), D), { kind: "redirect", to: PLAN + "&date=2026-11-10" });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp(""), D), { kind: "redirect", to: PLAN });
});

test("План дня своего отдела — пропускается (дата, неделя, месяц)", () => {
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg&view=plan"), D), { kind: "pass" });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg&view=plan&date=2026-11-09&span=week"), D), { kind: "pass" });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg&view=plan&span=month"), D), { kind: "pass" });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg&view=plan&date=2026-11-09&span=month"), D), { kind: "pass" });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("view=plan&dept=maksarg&_rsc=1"), D), { kind: "pass" });
});

test("вид «Месяц» остаётся на view=plan; другой view и чужой отдел — редирект, span=month сохраняется", () => {
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=maksarg&view=month"), D), { kind: "redirect", to: PLAN });
  assert.deepEqual(dayplanOnlyDecision("/prod/pipeline", sp("dept=mult&view=plan&span=month&date=2026-11-10"), D), { kind: "redirect", to: PLAN + "&date=2026-11-10&span=month" });
  assert.deepEqual(dayplanOnlyDecision("/prod/board", sp(), D), { kind: "redirect", to: PLAN });
  assert.deepEqual(dayplanOnlyDecision("/prod/done", sp(), D), { kind: "redirect", to: PLAN });
});

test("API: /api/prod/* → 403, кроме API Плана дня", () => {
  for (const p of ["/api/prod/tasks", "/api/prod/tasks/1/files/chunk", "/api/prod/pipeline", "/api/prod/pipeline/report", "/api/prod/jobs", "/api/prod/scores", "/api/prod/breakdown", "/api/prod/calendar", "/api/prod/episode", "/api/prod/files/x", "/api/prod/pipeline/dayx"]) {
    assert.deepEqual(dayplanOnlyDecision(p, sp(), D), { kind: "deny" }, p);
  }
  assert.deepEqual(dayplanOnlyDecision("/api/prod/pipeline/day", sp("dept=maksarg"), D), { kind: "pass" });
  assert.deepEqual(dayplanOnlyDecision("/api/peer-tasks", sp(), D), { kind: "deny" });
  assert.deepEqual(dayplanOnlyDecision("/api/peer-tasks/abc", sp(), D), { kind: "deny" });
  assert.deepEqual(dayplanOnlyDecision("/api/peer-tasksx", sp(), D), { kind: "pass" });
});

test("dayplanOnlyRelevant: только производство", () => {
  for (const p of ["/prod", "/prod/board", "/api/prod/tasks", "/api/prod", "/api/peer-tasks", "/api/peer-tasks/1"]) assert.equal(dayplanOnlyRelevant(p), true, p);
  for (const p of ["/", "/production", "/api/production", "/control", "/api/support", "/api/auth/dayplan-only"]) assert.equal(dayplanOnlyRelevant(p), false, p);
});

test("прочие модули CRM не затрагиваются", () => {
  for (const p of ["/", "/control", "/support", "/inventory", "/data", "/chat", "/api/support", "/api/inventory/rounds", "/production", "/api/production"]) {
    assert.deepEqual(dayplanOnlyDecision(p, sp(), D), { kind: "pass" }, p);
  }
});

test("права: флаг включает только суперадмин; планирование — через PipeDayPlanner в отделе флага", () => {
  const sa = { roleCode: "superadmin", permissions: [] as string[] };
  const adm = { roleCode: "admin", permissions: ["roles.manage"] };
  assert.equal(canManageDayplanOnly(sa), true);
  assert.equal(canManageDayplanOnly({ ...sa, readOnly: true }), false);
  assert.equal(canManageDayplanOnly(adm), false);
  assert.equal(canManagePlanners(adm), true);
  // Людмила с флагом: planActor сужает отделы до флага
  const lud: PlanActor = { id: "l", roleCode: "admin", permissions: ["roles.manage"], pipeDepts: [D], plannerDepts: [D], readOnly: false };
  assert.equal(canPlan(lud, D), true);
  assert.equal(canPlan(lud, "mult"), false);
  assert.equal(canView(lud, "mult"), false);
  // сотрудник с флагом: видит, но не планирует
  const emp: PlanActor = { id: "e", roleCode: "employee", permissions: [], pipeDepts: [D], plannerDepts: [], readOnly: false };
  assert.equal(canView(emp, D), true);
  assert.equal(canPlan(emp, D), false);
  assert.equal(canView(emp, "smm"), false);
});
