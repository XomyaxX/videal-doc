import Link from "next/link";
import { redirect } from "next/navigation";
import { dayplanUrl } from "@/lib/dayplan-only";
import { requirePermission } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { loadPipeDesk } from "@/lib/pipe-server";
import { isPipeDept, PIPE_DEPT_LABEL } from "@/lib/pipe-board";
import { loadPipeDay, loadPipeWeek, planActor } from "@/lib/pipe-day-server";
import { canView } from "@/lib/pipe-day";
import { PipelineDesk } from "./PipelineDesk";
import { DayPlan } from "./DayPlan";
import { RolePlan } from "./RolePlan";
import { loadPipeRoles, resolveRolePlanDept, rolePlanViewDepts } from "@/lib/pipe-roles-server";
import { maksargPlanSwitch, parsePlanMode, planModeHref, type PlanMode } from "@/lib/pipe-plan-mode";
import "./day-plan.css";

function ViewSwitch({ dept, view }: { dept: string; view: "board" | "plan" }) {
  return (
    <nav className="pd-switch" aria-label="Вид пайплайна">
      <Link
        href={`/prod/pipeline?dept=${dept}`}
        className={view === "board" ? "is-on" : ""}
        aria-current={view === "board" ? "page" : undefined}
        data-testid="view-board"
      >
        Пайплайн
      </Link>
      <Link
        href={`/prod/pipeline?dept=${dept}&view=plan`}
        className={view === "plan" ? "is-on" : ""}
        aria-current={view === "plan" ? "page" : undefined}
        data-testid="view-plan"
      >
        План дня
      </Link>
    </nav>
  );
}

function PlanModeSwitch({ mode, date, span }: { mode: PlanMode; date?: string; span?: string }) {
  return (
    <nav className="pd-switch is-sub" aria-label="План дня Максарга" data-testid="plan-mode-switch">
      <Link href={planModeHref({ dept: "maksarg", mode: "roles", date, span })} className={mode === "roles" ? "is-on" : ""} aria-current={mode === "roles" ? "page" : undefined} data-testid="mode-roles">
        По ролям
      </Link>
      <Link href={planModeHref({ dept: "maksarg", mode: "projects", date, span })} className={mode === "projects" ? "is-on" : ""} aria-current={mode === "projects" ? "page" : undefined} data-testid="mode-projects">
        По проектам
      </Link>
    </nav>
  );
}

export default async function ProdPipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string; view?: string; date?: string; span?: string; mode?: string }>;
}) {
  const user = await requirePermission("prod.view");
  const { dept: rawDept, view: rawView, date, span, mode: rawMode } = await searchParams;
  // view=day — ссылка переключателя «план дня Максарга»; для остальных это тот же «план».
  const view = rawView === "day" ? "plan" : rawView;
  const wantMode = parsePlanMode(rawMode);
  let switchShown = false;
  const only = user.dayplanOnly || null;
  if (only && (view !== "plan" || rawDept !== only)) redirect(dayplanUrl(only, view === "plan" ? { date, span } : undefined));
  if (view === "plan") {
    const actor = await planActor(user);
    const want = rawDept && isPipeDept(rawDept) ? rawDept : null;
    const roleDept = await resolveRolePlanDept(user, actor, want, date);
    // План по ролям Максарга: не идём через loadPipeDay/resolveDept — иначе maksarg молча станет mult (N-01).
    if (want === "maksarg" || (!want && roleDept === "maksarg")) {
      const roles = roleDept === "maksarg" ? await loadPipeRoles(user, "maksarg", date) : null;
      const sw = maksargPlanSwitch({ hasRoles: Boolean(roles), canViewProjects: canView(actor, "maksarg"), mode: wantMode });
      switchShown = sw.showSwitch;
      if (roles && sw.effective === "roles") {
        const period = span === "week" ? "week" : span === "month" ? "month" : "day";
        const subtitle =
          period === "month"
            ? `Отдел «${roles.deptLabel}»: план месяца по ролям (план, факт, %).`
            : `Отдел «${roles.deptLabel}»: план дня по ролям.`;
        return (
          <div>
            <PageHeader title="Пайплайн" subtitle={subtitle} />
            <div className="pd-viewbar">
            {only ? null : <ViewSwitch dept={roles.dept} view="plan" />}
            {sw.showSwitch && !only ? <PlanModeSwitch mode="roles" date={date} span={span} /> : null}
            </div>
            <RolePlan initial={roles} span={period === "week" ? "day" : period} />
          </div>
        );
      }
      // Нет плана по ролям, но отдел виден по плану дня (как раньше) — остаётся план дня Максарга без изменений.
      if (want === "maksarg" && !canView(actor, "maksarg")) {
        return (
          <div>
            <PageHeader title="Пайплайн" subtitle="Нет доступа к плану по ролям этого отдела." />
            {only ? null : <ViewSwitch dept="maksarg" view="plan" />}
          </div>
        );
      }
    }
    // Вид «по проектам» из переключателя: проектный план Максарга (те же права, что у /api/prod/pipeline/day).
    const day = await loadPipeDay(user, switchShown && wantMode === "projects" ? "maksarg" : rawDept, date);
    if (day) {
      const period = span === "week" ? "week" : span === "month" ? "month" : "day";
      const week = period === "week" ? await loadPipeWeek(user, day.dept, day.ymd) : null;
      const extras = await rolePlanViewDepts(user, actor, day.ymd);
      const seen = new Set(day.depts.map((d) => d.code));
      const depts = [...day.depts, ...extras.filter((d) => !seen.has(d.code))];
      const subtitle =
        period === "month"
          ? `Отдел «${day.deptLabel}»: план на месяц по проектам.`
          : `Отдел «${day.deptLabel}»: план и факт в минутах на день.`;
      return (
        <div>
          <PageHeader title="Пайплайн" subtitle={subtitle} />
          <div className="pd-viewbar">
          {only ? null : <ViewSwitch dept={day.dept} view="plan" />}
          {switchShown && !only && day.dept === "maksarg" ? <PlanModeSwitch mode="projects" date={date} span={span} /> : null}
          </div>
          <DayPlan initial={{ ...day, depts }} initialWeek={week} span={period} keepMaksargMode={switchShown && !only} />
        </div>
      );
    }
  }
  const desk = await loadPipeDesk(user, rawDept);
  return (
    <div>
      <PageHeader
        title="Пайплайн"
        subtitle={`Отдел «${PIPE_DEPT_LABEL[desk.dept]}»: этапы, задачи и сетка.`}
      />
      <ViewSwitch dept={desk.dept} view="board" />
      <PipelineDesk
        initialDept={desk.dept}
        depts={desk.depts}
        manager={desk.manager}
        me={desk.me}
        people={desk.people}
        projects={desk.projects}
      />
    </div>
  );
}
