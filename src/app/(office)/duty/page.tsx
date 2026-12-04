import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Button, Card, PageHeader } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { suspendedOn, suspensionsInRange } from "@/lib/suspension";
import { holidayOn, isOfficeWorkday } from "@/lib/holiday-days";
import { refreshHolidays } from "@/lib/holidays";
import { canEditDuty, dutyForWeek, upcomingCleanDays, upcomingWorkdays, weekdayIso, type DutyPerson } from "@/lib/duty";
import { DutyEditor } from "./DutyEditor";
import { officeYmd } from "@/lib/dates";

function DutyNow({
  title,
  people,
  empty,
  pdf,
  period,
  meId,
}: {
  title: string;
  people: DutyPerson[];
  empty: string;
  pdf: string;
  period: string;
  meId: string;
}) {
  const mine = people.some((p) => p.id === meId);
  return (
    <Card className={mine ? "ring-2 ring-gold" : ""}>
      <h2 className="font-serif text-xl text-navy">{title}</h2>
      <p className="text-sm text-muted">{period}</p>
      {people.length ? (
        <ul className="mt-3 space-y-3">
          {people.map((person) => (
            <li key={person.id} className="flex items-center gap-3">
              <Avatar photoFileId={person.photoFileId} lastName={person.lastName} firstName={person.firstName} size={48} />
              <div>
                <p className="font-semibold text-navy">{person.name}</p>
                {person.id === meId ? <p className="text-sm text-gold">это вы</p> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">{empty}</p>
      )}
      <div className="mt-4">
        <Button href={pdf} variant="secondary">
          Распечатать табличку
        </Button>
      </div>
    </Card>
  );
}

export default async function DutyPage() {
  const user = await requireUser();
  if (user.roleCode === "remote") redirect("/forbidden");
  await refreshHolidays();
  const now = officeYmd();
  const cur = await dutyForWeek(now);
  const trashRaw = upcomingWorkdays(cur.men, now, 20, cur.overrides, cur.epochs?.trash);
  const cleanRaw = upcomingCleanDays(cur.women, now, 16, cur.overrides, cur.epochs?.clean);
  const susps = await suspensionsInRange(trashRaw[0]?.ymd || now, "9999-12-31");
  // Отстранённые: слот пуст, авто-переназначения нет.
  const trashDays = trashRaw.map((r) => (r.person && suspendedOn(susps, r.person.id, r.ymd) ? { ...r, person: null } : r));
  const cleanDays = cleanRaw.map((r) => ({ ...r, people: r.people.filter((p) => !suspendedOn(susps, p.id, r.ymd)) }));
  const holiday = holidayOn(now);
  const weekend = weekdayIso(now) > 5 || !isOfficeWorkday(now);
  const weekendText = holiday?.dayOff ? `Сегодня праздник: ${holiday.title}` : "Сегодня выходной";

  return (
    <div>
      <PageHeader
        title="Графики студии"
        subtitle="Вынос мусора — мужчины, каждый рабочий день. Уборка — женщины, вторник и пятница, двое. Субруководители в графиках и в журнале. Без руководства, АХО и кадров."
        actions={
          <Button href="/api/duty/pdf?kind=journal" variant="secondary">
            Журнал прихода/ухода
          </Button>
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <DutyNow
          title="Вынос мусора"
          people={cur.trash ? [cur.trash] : []}
          empty={weekend ? weekendText : "Нет мужчин в ротации"}
          pdf="/api/duty/pdf?kind=trash"
          period={cur.todayLabel}
          meId={user.id}
        />
        <DutyNow
          title="Уборка"
          people={cur.clean}
          empty={
            weekend
              ? weekendText
              : cur.women.length
                ? "Уборка по вторникам и пятницам"
                : "Нет женщин в ротации"
          }
          pdf="/api/duty/pdf?kind=clean"
          period={`${cur.todayLabel} · вт и пт, двое`}
          meId={user.id}
        />
      </div>
      <DutyEditor
        canEdit={canEditDuty(user)}
        today={cur.today}
        men={cur.men}
        women={cur.women}
        overrides={cur.overrides}
        trashDays={trashDays}
        cleanDays={cleanDays}
        pending={cur.pending}
      />
    </div>
  );
}
