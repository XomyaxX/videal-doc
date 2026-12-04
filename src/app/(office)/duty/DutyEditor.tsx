"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";

type DutyPerson = { id: string; name: string; lastName: string; firstName: string; photoFileId: string };
type DutyOverrides = Record<string, { clean?: string[]; trash?: string }>;
type Pending = { startYmd: string; label: string; names: string[] } | null;

const WD = ["", "пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const MON = ["", "янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function dayParts(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
  return { wd: WD[dow], day: d, mon: MON[m] };
}

function PendingNote({ pending }: { pending: Pending }) {
  if (!pending) return null;
  const who = pending.names.length ? `в очередь встаёт ${pending.names.join(", ")}` : "очередь обновится без выбывших";
  return (
    <p className="mt-2 rounded-lg border border-line bg-[var(--gold-bg)] px-3 py-2 text-xs text-ink">
      Состав изменился: с {pending.label} {who}. Ближайшие 14 дней график не меняется.
    </p>
  );
}

function PersonPick({
  value,
  people,
  disabled,
  onChange,
  wide,
}: {
  value: string;
  people: DutyPerson[];
  disabled?: boolean;
  onChange: (id: string) => void;
  wide?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`${wide ? "w-full " : ""}max-w-full rounded-lg border border-line bg-card px-2 py-1 text-sm text-navy outline-none focus:border-gold disabled:bg-transparent disabled:px-0 disabled:py-0 disabled:border-0`}
    >
      <option value="">—</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

export function DutyEditor({
  canEdit,
  today,
  men,
  women,
  overrides,
  trashDays,
  cleanDays,
  pending,
}: {
  canEdit: boolean;
  today: string;
  men: DutyPerson[];
  women: DutyPerson[];
  overrides: DutyOverrides;
  trashDays: { ymd: string; label: string; person: DutyPerson | null }[];
  cleanDays: { ymd: string; label: string; people: DutyPerson[] }[];
  pending?: { trash: Pending; clean: Pending };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function save(ymd: string, kind: "trash" | "clean", ids: string[]) {
    const key = `${kind}:${ymd}`;
    setBusy(key);
    setError("");
    const res = await fetch("/api/duty/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ymd, kind, ids }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(data.error || "Не удалось сохранить");
      return;
    }
    router.refresh();
  }

  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      {error ? <p className="md:col-span-2 text-sm text-bad">{error}</p> : null}
      <section className="scroll-mt-6 rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl text-navy">Вынос мусора · 20 рабочих дней</h2>
          <Button href="/api/duty/pdf?kind=trash" variant="ghost">
            PDF
          </Button>
        </div>
        {canEdit ? <p className="mt-1 text-xs text-muted">Выберите фамилию — подмена только на этот день.</p> : null}
        <PendingNote pending={pending?.trash ?? null} />
        <table className="mt-3 w-full text-sm">
          <tbody>
            {trashDays.map((d) => {
              const over = Boolean(overrides[d.ymd]?.trash);
              return (
                <tr key={d.ymd} className={d.ymd === today ? "font-semibold text-navy" : ""}>
                  <td className="py-1.5 whitespace-nowrap pr-3">{d.label}</td>
                  <td>
                    {canEdit ? (
                      <PersonPick
                        value={d.person?.id || ""}
                        people={men}
                        disabled={busy === `trash:${d.ymd}`}
                        onChange={(id) => void save(d.ymd, "trash", id ? [id] : [])}
                      />
                    ) : (
                      d.person?.name || "—"
                    )}
                    {over ? <span className="ml-2 text-[11px] font-semibold text-gold">подмена</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="scroll-mt-6 rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl text-navy">Уборка · вт и пт</h2>
          <Button href="/api/duty/pdf?kind=clean" variant="ghost">
            PDF
          </Button>
        </div>
        {canEdit ? <p className="mt-1 text-xs text-muted">Двое на день. Пустой слот — убрать из пары.</p> : null}
        <PendingNote pending={pending?.clean ?? null} />
        <ul className="mt-3 space-y-2.5" data-testid="clean-days">
          {cleanDays.map((d, i) => {
            const over = Boolean(overrides[d.ymd]?.clean?.length);
            const a = d.people[0]?.id || "";
            const b = d.people[1]?.id || "";
            const isToday = d.ymd === today;
            const { wd, day, mon } = dayParts(d.ymd);
            const rowClass = isToday
              ? "border-2 border-gold bg-[var(--gold-bg)]"
              : i % 2 === 0
                ? "border border-line bg-card"
                : "border border-line bg-paper";
            return (
              <li key={d.ymd} className={`flex items-stretch gap-3 rounded-xl px-3 py-2.5 ${rowClass}`}>
                <div className="flex w-14 shrink-0 flex-col items-center justify-center border-r border-line pr-3 text-center">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted">{wd}</span>
                  <span className="font-serif text-2xl leading-none text-navy">{day}</span>
                  <span className="text-xs text-muted">{mon}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
                  {isToday || over ? (
                    <span className="flex flex-wrap gap-1.5 text-xs font-semibold">
                      {isToday ? <span className="rounded-md bg-navy px-1.5 py-0.5 text-white">сегодня</span> : null}
                      {over ? <span className="rounded-md border border-gold bg-card px-1.5 py-0.5 text-ink">подмена</span> : null}
                    </span>
                  ) : null}
                  {canEdit ? (
                    <>
                      <PersonPick
                        wide
                        value={a}
                        people={women}
                        disabled={busy === `clean:${d.ymd}`}
                        onChange={(id) => void save(d.ymd, "clean", [id, b].filter(Boolean))}
                      />
                      <PersonPick
                        wide
                        value={b}
                        people={women}
                        disabled={busy === `clean:${d.ymd}`}
                        onChange={(id) => void save(d.ymd, "clean", [a, id].filter(Boolean))}
                      />
                    </>
                  ) : d.people.length ? (
                    d.people.map((p) => (
                      <span key={p.id} className="text-sm text-navy">
                        {p.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-muted">—</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
