/**
 * Флаг пользователя «prod.dayplan_only»: в «Производстве» человеку доступен только «План дня» своего отдела пайплайна.
 * Хранится строкой ProdDayplanOnly(userId, dept) — назначение на человека, не на роль. Суперадмин флаг игнорирует.
 * Модуль без зависимостей от prisma/next — используется и в middleware, и на сервере, и в тестах.
 */
export const DAYPLAN_ONLY_FLAG = "prod.dayplan_only";

export function dayplanUrl(dept: string, extra?: { date?: string | null; span?: string | null }) {
  const q = new URLSearchParams({ dept, view: "plan" });
  if (extra?.date && /^\d{4}-\d{2}-\d{2}$/.test(extra.date)) q.set("date", extra.date);
  if (extra?.span === "week" || extra?.span === "month") q.set("span", extra.span);
  return `/prod/pipeline?${q.toString()}`;
}

/** Действующий отдел флага: null — флага нет или пользователь суперадмин. */
export function effectiveDayplanOnly(roleCode: string, dept: string | null | undefined): string | null {
  if (roleCode === "superadmin") return null;
  return dept ? dept : null;
}

/** API «Плана дня» (и всё, что нужно ему для работы) — остаются доступны. */
const API_ALLOW = ["/api/prod/pipeline/day"];
/** Серверные API производства: /api/prod/* и /api/peer-tasks (взаимная приёмка задач из «Моих задач»). */
const API_PROD = ["/api/prod", "/api/peer-tasks"];

/** Нужна ли проверка флага для пути (для middleware: не дёргать БД на остальных путях). */
export function dayplanOnlyRelevant(pathname: string) {
  const p = pathname.replace(/\/+$/, "") || "/";
  return p === "/prod" || p.startsWith("/prod/") || API_PROD.some((a) => p === a || p.startsWith(a + "/"));
}

export type DayplanDecision = { kind: "pass" } | { kind: "redirect"; to: string } | { kind: "deny" };

/**
 * Решение для запроса пользователя с флагом (dept — отдел флага).
 * Страницы /prod и /prod/* → редирект на «План дня»; /prod/pipeline разрешён только как ?view=plan своего отдела.
 * /api/prod/* → 403, кроме API «Плана дня». Остальные пути CRM не трогаются.
 */
export function dayplanOnlyDecision(pathname: string, search: URLSearchParams, dept: string | null): DayplanDecision {
  if (!dept) return { kind: "pass" };
  const p = pathname.replace(/\/+$/, "") || "/";
  if (API_PROD.some((a) => p === a || p.startsWith(a + "/"))) {
    return API_ALLOW.some((a) => p === a || p.startsWith(a + "/")) ? { kind: "pass" } : { kind: "deny" };
  }
  if (p === "/prod" || p.startsWith("/prod/")) {
    if (p === "/prod/pipeline" && search.get("view") === "plan" && search.get("dept") === dept) return { kind: "pass" };
    const keep = p === "/prod/pipeline" && search.get("view") === "plan";
    return { kind: "redirect", to: dayplanUrl(dept, keep ? { date: search.get("date"), span: search.get("span") } : undefined) };
  }
  return { kind: "pass" };
}
