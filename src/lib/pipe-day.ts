/**
 * План дня пайплайна: план и факт в минутах на сотрудника за день (Asia/Omsk).
 * Чистые функции без БД — их используют сервер, клиент и тесты (pipe-day.test.ts).
 */

/** Верхний предел одной записи: 16 часов. Больше — почти наверняка опечатка. */
export const PIPE_DAY_MAX_MIN = 16 * 60;
/** Конец рабочего дня по умолчанию — 18:00 по Омску. */
export const PIPE_DAY_END_DEFAULT = 18 * 60;
export const PIPE_DAY_COMMENT_MAX = 500;
export const PIPE_DAY_PROJECT_NAME_MAX = 80;

export type ParseMinutes = { ok: true; minutes: number | null } | { ok: false; error: string };

/**
 * «1:30», «0:50», «90», «1ч 30м», «1,5ч», «45м», «» (пусто → null, т.е. «не внесено»).
 * Минуты в «Ч:ММ» — строго 00..59. Результат 0..PIPE_DAY_MAX_MIN.
 */
export function parseMinutes(raw: unknown, max = PIPE_DAY_MAX_MIN): ParseMinutes {
  if (raw === null || raw === undefined) return { ok: true, minutes: null };
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0) return { ok: false, error: "Время — целое число минут ≥ 0" };
    if (raw > max) return { ok: false, error: `Не больше ${fmtMinutes(max)}` };
    return { ok: true, minutes: raw };
  }
  if (typeof raw !== "string") return { ok: false, error: "Неверное время" };
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return { ok: true, minutes: null };
  let total: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2})[:.](\d{2})$/))) {
    const h = Number(m[1]);
    const mm = Number(m[2]);
    if (mm > 59) return { ok: false, error: "Минуты в Ч:ММ — от 00 до 59" };
    total = h * 60 + mm;
  } else if ((m = s.match(/^(\d{1,4})\s*(?:м|мин|m|min)?$/))) {
    total = Number(m[1]);
  } else if ((m = s.match(/^(\d{1,2})(?:[,.](\d))?\s*(?:ч|час|часа|часов|h)\s*(?:(\d{1,2})\s*(?:м|мин|m|min))?$/))) {
    const h = Number(m[1]);
    const frac = m[2] ? Number(m[2]) * 6 : 0;
    const mm = m[3] ? Number(m[3]) : 0;
    if (m[2] && m[3]) return { ok: false, error: "Неверное время" };
    if (mm > 59) return { ok: false, error: "Минуты — от 0 до 59" };
    total = h * 60 + frac + mm;
  } else {
    return { ok: false, error: "Формат Ч:ММ (например 1:30) или минуты (90)" };
  }
  if (total > max) return { ok: false, error: `Не больше ${fmtMinutes(max)}` };
  return { ok: true, minutes: total };
}

/** 90 → «1:30», 0 → «0:00», null → «—». */
export function fmtMinutes(min: number | null | undefined) {
  if (min === null || min === undefined) return "—";
  const sign = min < 0 ? "−" : "";
  const a = Math.abs(Math.round(min));
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

/** «18:00» → 1080; null при ошибке. */
export function parseHm(raw: string): number | null {
  const m = String(raw || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

export type DayStatus =
  | "noplan" // плана нет и факта нет — серый, в процент не входит
  | "extra" // плана нет, но факт есть — «вне плана», в процент не входит
  | "empty" // план есть, факт не внесён, день идёт — серый
  | "progress" // факт < плана, день идёт — нейтральный
  | "done" // факт = плану — зелёный (сразу)
  | "over" // факт > плана — перелив (сразу)
  | "missed" // день закрыт, факт < плана, без комментария — красный
  | "excused"; // день закрыт, факт < плана, есть комментарий — жёлтый

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  noplan: "Без плана",
  extra: "Вне плана",
  empty: "Не внесено",
  progress: "В процессе",
  done: "Выполнено",
  over: "Перевыполнено",
  missed: "Не выполнено",
  excused: "Не выполнено, есть причина",
};

/** Нужен ли статус «итоговый» (красный/жёлтый): после конца рабочего дня, на прошлых днях или после «Закрыть день». */
export function dayFinal(opts: { ymd: string; today: string; nowMin: number; dayEndMin: number; closed: boolean }) {
  if (opts.closed) return true;
  if (opts.ymd < opts.today) return true;
  if (opts.ymd > opts.today) return false;
  return opts.nowMin >= opts.dayEndMin;
}

export function entryStatus(e: { planMin: number; factMin: number | null; comment?: string | null; final: boolean }): DayStatus {
  const plan = Math.max(0, e.planMin || 0);
  const fact = e.factMin;
  if (plan === 0) return fact && fact > 0 ? "extra" : "noplan";
  if (fact !== null && fact !== undefined && fact > plan) return "over";
  if (fact !== null && fact !== undefined && fact === plan) return "done";
  if (!e.final) return fact === null || fact === undefined ? "empty" : "progress";
  // День закрыт: недовнесённый факт считается как 0.
  return (e.comment || "").trim() ? "excused" : "missed";
}

/** Входит ли строка в процент: только при плане > 0. Отстранённые/выходные без плана отсекаются тем же правилом. */
export function counts(e: { planMin: number }) {
  return (e.planMin || 0) > 0;
}

export type DayTotals = {
  planMin: number;
  factMin: number;
  /** факт, обрезанный по плану каждой строки: перевыполнение одного не закрывает недовыполнение другого */
  cappedMin: number;
  /** сумма факта / сумма плана, без ограничения сверху (может быть > 100) */
  pct: number | null;
  /** cappedMin / planMin, 0..100 */
  coverPct: number | null;
  rows: number;
  doneRows: number;
};

export function totals(rows: { planMin: number; factMin: number | null }[]): DayTotals {
  let planMin = 0;
  let factMin = 0;
  let cappedMin = 0;
  let n = 0;
  let doneRows = 0;
  for (const r of rows) {
    if (!counts(r)) continue;
    const f = Math.max(0, r.factMin || 0);
    planMin += r.planMin;
    factMin += f;
    cappedMin += Math.min(f, r.planMin);
    n += 1;
    if (f >= r.planMin) doneRows += 1;
  }
  return {
    planMin,
    factMin,
    cappedMin,
    pct: planMin > 0 ? Math.round((factMin / planMin) * 100) : null,
    coverPct: planMin > 0 ? Math.round((cappedMin / planMin) * 100) : null,
    rows: n,
    doneRows,
  };
}

/** Тон шкалы итога: перелив > 100%, зелёный = 100%, иначе нейтральный (или красный, если день закрыт). */
export function totalsTone(t: DayTotals, final: boolean): "none" | "progress" | "done" | "over" | "missed" {
  if (t.pct === null) return "none";
  if (t.pct > 100) return "over";
  if (t.cappedMin >= t.planMin) return "done";
  return final ? "missed" : "progress";
}

/** Причина, по которой человек сегодня «не на работе» (для бейджа и исключения строк без плана). */
export type AwayKind = "suspended" | "leave" | "holiday" | "weekend" | null;

export const AWAY_LABEL: Record<Exclude<AwayKind, null>, string> = {
  suspended: "отстранён",
  leave: "отпуск/отгул",
  holiday: "праздник",
  weekend: "выходной",
};

// ---------- права (чистые проверки; сервер подставляет данные из БД) ----------

export type PlanActor = {
  id: string;
  roleCode: string;
  permissions: string[];
  /** отделы пайплайна, которые пользователь вообще может открыть */
  pipeDepts: string[];
  /** отделы, где пользователь назначен планировщиком (таблица PipeDayPlanner) */
  plannerDepts: string[];
  readOnly?: boolean;
};

export function isSuperadmin(a: { roleCode: string }) {
  return a.roleCode === "superadmin";
}

/**
 * План ставят: суперадмин; назначенный планировщик отдела (PipeDayPlanner);
 * владелец права pipeline.plan в роли — в отделах, которые ему доступны.
 */
export function canPlan(a: PlanActor, dept: string) {
  if (a.readOnly) return false;
  if (isSuperadmin(a)) return true;
  if (a.plannerDepts.includes(dept)) return true;
  return a.permissions.includes("pipeline.plan") && a.pipeDepts.includes(dept);
}

/**
 * Правки и админ-действия плана по ролям (assignRole, нормы, настройки, закрепления, подтверждение/закрытие, чужой факт,
 * выгрузка зарплат, полный вид): суперадмин и назначенный планировщик отдела (PipeDayPlanner). Право pipeline.plan сюда
 * НЕ входит — оно в плане по ролям даёт только просмотр (canAccessRolePlan: свои строки и общие итоги). План дня по проектам
 * по-прежнему ставится через canPlan.
 */
export function canPlanRoles(a: PlanActor, dept: string) {
  if (a.readOnly) return false;
  if (isSuperadmin(a)) return true;
  return a.plannerDepts.includes(dept);
}

export function canView(a: PlanActor, dept: string) {
  return isSuperadmin(a) || a.pipeDepts.includes(dept) || a.plannerDepts.includes(dept);
}

/** Факт и комментарий: себе за сегодня — если состоишь в проекте; остальное — только планировщик/суперадмин. Будущие дни — никто. */
export function canFact(a: PlanActor, opts: { dept: string; targetUserId: string; ymd: string; today: string; member: boolean }) {
  if (a.readOnly) return false;
  if (opts.ymd > opts.today) return false;
  if (canPlan(a, opts.dept)) return true;
  if (opts.targetUserId !== a.id) return false;
  if (opts.ymd !== opts.today) return false;
  return opts.member && canView(a, opts.dept);
}

/** «Закрыть день»: сотрудник — свой сегодняшний; планировщик — любой прошлый/сегодняшний. */
export function canClose(a: PlanActor, opts: { dept: string; targetUserId: string; ymd: string; today: string }) {
  if (a.readOnly) return false;
  if (opts.ymd > opts.today) return false;
  if (canPlan(a, opts.dept)) return true;
  return opts.targetUserId === a.id && opts.ymd === opts.today && canView(a, opts.dept);
}

/** Назначать планировщиков отдела: суперадмин или «Роли и уровни доступа». */
export function canManagePlanners(a: { roleCode: string; permissions: string[]; readOnly?: boolean }) {
  if (a.readOnly) return false;
  return isSuperadmin(a) || a.permissions.includes("roles.manage");
}

/** Включать/выключать флаг prod.dayplan_only: только суперадмин (флаг ограничивает и админов, поэтому roles.manage не достаточно). */
export function canManageDayplanOnly(a: { roleCode: string; readOnly?: boolean }) {
  if (a.readOnly) return false;
  return isSuperadmin(a);
}

export function isYmd(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const RU_DOW = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const RU_MON = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export function ruDayLabel(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${RU_DOW[dow]}, ${d} ${RU_MON[m - 1]}`;
}

export function ruDow(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return RU_DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Кадровый отдел (Department.name через User.departmentId), из которого можно добавлять людей в «План дня» Максарга. Не ФИО. */
export const PIPE_DAY_MEMBER_DEPT_NAME = "Программирование";
/** Пайплайн-отдел (PipeDayProject.dept), на который действует фильтр. Другие отделы пайплайна не ограничиваем. */
export const PIPE_DAY_MEMBER_FILTER_DEPT = "maksarg";

export function isPipeDayMemberDeptName(name: string | null | undefined) {
  return (name || "").trim() === PIPE_DAY_MEMBER_DEPT_NAME;
}

export function pipeDayMemberFilterApplies(pipeDept: string) {
  return pipeDept === PIPE_DAY_MEMBER_FILTER_DEPT;
}

/**
 * Можно ли добавить человека в команду проекта «Плана дня».
 * Активный сотрудник любого кадрового отдела — да; уволенный или удалённый — нет.
 * Кадровую должность и отдел в карточке это не меняет. Уже состоящих в команде здесь не проверяют.
 */
export function canAddPipeDayMember(opts: {
  pipeDept: string;
  status?: string | null;
  deletedAt?: Date | string | null;
  departmentName?: string | null;
}) {
  void opts.pipeDept;
  void opts.departmentName;
  if (opts.deletedAt) return false;
  return (opts.status || "") === "active";
}
