import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Button, Card, Empty, PageHeader, Pill } from "@/components/ui";
import { canManageVacations, STATUS_LABEL } from "@/lib/vacation/access";
import { fmtRu } from "@/lib/vacation/dates";
import { listDeletedVacations, listVacations } from "@/lib/vacation/service";
import { DeletedSchedules, ScheduleRowActions } from "./ScheduleDialogs";
import { pluralRu } from "@/lib/plural-ru";

export default async function VacationListPage() {
  const user = await requireUser();
  const rows = await listVacations(user);
  const manage = canManageVacations(user);
  const deleted = manage ? await listDeletedVacations(user) : [];
  return (
    <div>
      <PageHeader
        title="График отпусков"
        subtitle="Сотрудники расставляют свои дни. Правила ТК РФ проверяет сервер: 28 дней, шесть месяцев, часть не короче 14, праздники и лимит команды."
        actions={manage ? <Button href="/documents/vacations/new">Создать график</Button> : null}
      />
      {rows.length === 0 ? (
        <Empty title="Графиков пока нет" text={manage ? "Создайте график на год и выберите сотрудников." : "Когда кадровик откроет график, он появится здесь."} />
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Card key={row.id} className="hover:border-gold">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <Link href={`/documents/vacations/${row.id}`} className="min-w-0 flex-1">
                  <div className="font-serif text-xl text-navy">{row.title}</div>
                  <div className="mt-1 text-sm text-muted">
                    {row.members} сотр. · {row.periods} {pluralRu(row.periods, ["часть", "части", "частей"])} · дедлайн {fmtRu(row.approvalDeadline)} · {row.concurrencyMode === "simultaneous" ? `до ${row.concurrencyLimit} одновременно` : `до ${row.concurrencyLimit} начал в месяце`}
                  </div>
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={row.status === "approved" ? "ok" : row.status === "review" ? "warn" : "wait"}>{STATUS_LABEL[row.status]}</Pill>
                  {manage ? <ScheduleRowActions schedule={row} /> : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {manage ? <DeletedSchedules rows={deleted} /> : null}
    </div>
  );
}
