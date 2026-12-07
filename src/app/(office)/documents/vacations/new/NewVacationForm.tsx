"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { approvalDeadline, fmtRu } from "@/lib/vacation/dates";
import type { Candidate } from "@/lib/vacation/types";

export function NewVacationForm({ initialYear, people }: { initialYear: number; people: Candidate[] }) {
  const router = useRouter();
  const [year, setYear] = useState(initialYear);
  const [picked, setPicked] = useState<string[]>(() => people.filter((p) => p.preselect).map((p) => p.userId));
  const [mode, setMode] = useState<"simultaneous" | "month_start">("simultaneous");
  const [limit, setLimit] = useState(2);
  const [deadline, setDeadline] = useState(approvalDeadline(initialYear));
  const [query, setQuery] = useState("");
  const [blackouts, setBlackouts] = useState<{ title: string; reason: string; startYmd: string; endYmd: string }[]>([]);
  const [draft, setDraft] = useState({ title: "", reason: "", startYmd: `${initialYear}-01-01`, endYmd: `${initialYear}-01-10` });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => `${p.name} ${p.position} ${p.department}`.toLowerCase().includes(q));
  }, [people, query]);

  async function changeYear(next: number) {
    setYear(next);
    setDeadline(approvalDeadline(next));
    setDraft((d) => ({ ...d, startYmd: `${next}-01-01`, endYmd: `${next}-01-10` }));
    const res = await fetch(`/api/vacations?candidates=${next}`);
    const json = await res.json();
    if (res.ok && Array.isArray(json.people)) {
      setPicked(json.people.filter((p: Candidate) => p.preselect).map((p: Candidate) => p.userId));
    }
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/vacations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, userIds: picked, concurrencyMode: mode, concurrencyLimit: limit, approvalDeadline: deadline, blackouts }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось создать");
        return;
      }
      router.push(`/documents/vacations/${json.id}`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Год" hint="Документ называется «График отпусков на этот год».">
            <Input type="number" min={2020} max={2100} value={year} onChange={(e) => void changeYear(Number(e.target.value))} />
          </Field>
          <Field label="Дедлайн согласования" hint={`Ст. 123 ТК РФ: не позднее ${fmtRu(approvalDeadline(year))}.`}>
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </Field>
          <Field label="Лимит" hint="По умолчанию двое одновременно. «Двое на месяц» при 19 сотрудниках и двух частях у каждого не сходится: 38 частей и только 24 слота.">
            <Input type="number" min={1} max={30} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-navy">Как считать лимит</legend>
            <label className="mb-2 flex gap-2 text-sm">
              <input type="radio" checked={mode === "simultaneous"} onChange={() => setMode("simultaneous")} />
              Не больше N человек в любой день
            </label>
            <label className="flex gap-2 text-sm">
              <input type="radio" checked={mode === "month_start"} onChange={() => setMode("month_start")} />
              Не больше N человек, у которых отпуск начинается в одном месяце
            </label>
          </fieldset>
        </div>
      </Card>
      <Card>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <Field label="Сотрудники" hint="Уволенных и отстранённых в списке нет. Галочки стоят у тех, кого приняли до 1 января этого года.">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по фамилии" />
          </Field>
          <span className="text-sm text-muted">выбрано {picked.length}</span>
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {visible.map((p) => (
            <label key={p.userId} className="flex items-start gap-2 rounded-lg px-1 py-1 hover:bg-paper">
              <input
                type="checkbox"
                checked={picked.includes(p.userId)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, p.userId] : picked.filter((id) => id !== p.userId))}
              />
              <span>
                <span className="font-medium text-navy">{p.name}</span>
                <span className="block text-xs text-muted">
                  {p.position || "без должности"}
                  {p.department ? ` · ${p.department}` : ""}
                  {p.hireYmd ? ` · приём ${fmtRu(p.hireYmd)}` : " · дата приёма не указана"}
                </span>
              </span>
            </label>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="font-serif text-xl text-navy">Закрытые периоды</h2>
        <ul className="my-2 text-sm">
          {blackouts.map((b, i) => (
            <li key={`${b.title}-${i}`}>
              {b.title} — {b.reason} ({b.startYmd}–{b.endYmd}){" "}
              <button type="button" className="text-bad" onClick={() => setBlackouts(blackouts.filter((_, n) => n !== i))}>убрать</button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 md:grid-cols-4">
          <Input placeholder="Название" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <Input placeholder="Причина" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          <Input type="date" value={draft.startYmd} onChange={(e) => setDraft({ ...draft, startYmd: e.target.value })} />
          <Input type="date" value={draft.endYmd} onChange={(e) => setDraft({ ...draft, endYmd: e.target.value })} />
        </div>
        <Button
          className="mt-3"
          variant="secondary"
          type="button"
          onClick={() => {
            if (!draft.title.trim() || !draft.reason.trim()) {
              setError("У закрытого периода нужны название и причина");
              return;
            }
            setBlackouts([...blackouts, draft]);
            setDraft({ ...draft, title: "", reason: "" });
          }}
        >
          Добавить закрытый период
        </Button>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button disabled={busy || picked.length === 0} onClick={() => void submit()}>Создать график</Button>
    </div>
  );
}
