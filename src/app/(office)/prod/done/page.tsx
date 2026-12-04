import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { Card, Empty, PageHeader } from "@/components/ui";
import { loadDoneProjects, type DoneProject } from "@/lib/pipe-server";
import { PIPE_DEPT_LABEL, isPipeDept } from "@/lib/pipe-board";
import { fmtDate } from "@/lib/dates";
import { ProjectDoneButton, ProjectReportButton } from "./ProjectDoneButton";

export default async function ProdDonePage() {
  const user = await requirePermission("prod.view");
  const { manager, done, active } = await loadDoneProjects(user);
  return (
    <div>
      <PageHeader
        title="Завершённые проекты"
        subtitle="Проекты Пайплайна, отмеченные завершёнными. Задачи сохраняются без изменений; в Пайплайне, на Доске и в «Моих задачах» не показываются."
      />
      {done.length === 0 ? (
        <Empty title="Пока нет завершённых проектов" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {done.map((p) => (
            <Row key={p.id} p={p} manager={manager} action="reopenProject" />
          ))}
        </div>
      )}
      {manager && active.length ? (
        <section className="mt-8">
          <h2 className="mb-3 font-serif text-xl text-navy">Активные проекты</h2>
          <p className="mb-3 text-sm text-muted">Завершить проект можно вручную (рекомендуется при 100% прогресса).</p>
          <div className="grid gap-3 md:grid-cols-2">
            {active.map((p) => (
              <Row key={p.id} p={p} manager={manager} action="completeProject" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Row({ p, manager, action }: { p: DoneProject; manager: boolean; action: "completeProject" | "reopenProject" }) {
  const dept = isPipeDept(p.dept) ? PIPE_DEPT_LABEL[p.dept] : p.dept;
  return (
    <Card>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{dept}</p>
          <p className="font-semibold text-navy">{p.name}</p>
          {p.episodeName ? <p className="text-xs text-muted">Эпизод: {p.episodeName}</p> : null}
          <p className="mt-1 text-sm text-muted">
            {p.taskCount} задач · {p.pct}%
            {p.completedAt ? ` · завершён ${fmtDate(p.completedAt)}` : ""}
            {p.completedBy ? ` · ${p.completedBy}` : ""}
          </p>
          {action === "completeProject" ? (
            <Link className="mt-1 inline-block text-sm text-navy underline" href={`/prod/pipeline?dept=${p.dept}`}>
              Открыть в Пайплайне
            </Link>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-2">
          <ProjectReportButton
            projectId={p.id}
            hasReport={p.hasReport}
            regenerate={manager && (action === "completeProject" || !p.hasReport)}
          />
          {manager ? <ProjectDoneButton projectId={p.id} action={action} /> : null}
        </div>
      </div>
    </Card>
  );
}
