/**
 * План дня Максарга: переключатель «по ролям / по проектам» (B2).
 * Вид хранится в URL: view=day&mode=roles|projects (view=plan — прежняя ссылка, значит то же самое).
 * Переключатель показываем только тем, у кого есть и план по ролям, и проектный план дня, то есть те же права,
 * что и у /api/prod/pipeline/day (prod.view + canView отдела). Ничего нового этим не открываем.
 */
export type PlanMode = "roles" | "projects";

export function parsePlanMode(raw: string | null | undefined): PlanMode {
  return raw === "projects" ? "projects" : "roles";
}

export function maksargPlanSwitch(opts: { hasRoles: boolean; canViewProjects: boolean; mode: PlanMode }): { showSwitch: boolean; effective: PlanMode } {
  const showSwitch = opts.hasRoles && opts.canViewProjects;
  return { showSwitch, effective: showSwitch && opts.mode === "projects" ? "projects" : "roles" };
}

export function planModeHref(opts: { dept: string; mode: PlanMode; date?: string; span?: string }): string {
  const q = new URLSearchParams({ dept: opts.dept, view: "day", mode: opts.mode });
  if (opts.date) q.set("date", opts.date);
  if (opts.span === "week" || opts.span === "month") q.set("span", opts.span);
  return `/prod/pipeline?${q.toString()}`;
}
