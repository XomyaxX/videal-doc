"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ErrorText, Pill } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/vacation/access";
import { fmtRu } from "@/lib/vacation/dates";
import { OWNER_SCHEDULE_2027 } from "@/lib/vacation/fixture";
import type { ImportPreviewRow, PeriodDraft, VacationView } from "@/lib/vacation/types";
import { VacationGantt } from "./VacationGantt";
import { DeleteScheduleDialog, EditScheduleDialog, type ScheduleSummary } from "./ScheduleDialogs";

export function VacationEditor({ initial }: { initial: VacationView }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [periods, setPeriods] = useState(initial.periods);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [scheduleDialog, setScheduleDialog] = useState<null | "edit" | "delete">(null);
  const summary: ScheduleSummary = {
    id: view.id,
    year: view.year,
    title: view.title,
    status: view.status,
    approvalDeadline: view.approvalDeadline,
    concurrencyMode: view.concurrencyMode,
    concurrencyLimit: view.concurrencyLimit,
    members: view.people.length,
    periods: periods.length,
  };

  async function reload() {
    router.refresh();
    const fresh = await fetch(`/api/vacations/${view.id}`).then((r) => r.json());
    if (fresh?.id) {
      setView(fresh);
      setPeriods(fresh.periods);
    }
  }

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const json = (await res.json().catch(() => ({}))) as { error?: string; periods?: typeof periods; notes?: { text: string }[] };
      if (!res.ok) {
        setError(json.error || "Ошибка");
        return null;
      }
      return json;
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: string) {
    const json = await call(`/api/vacations/${view.id}`, "PATCH", { status });
    if (!json) return;
    await reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={view.status === "approved" ? "ok" : view.status === "review" ? "warn" : view.status === "collecting" ? "wait" : "draft"}>{STATUS_LABEL[view.status]}</Pill>
        <span className="text-sm text-muted">
          {view.concurrencyMode === "simultaneous" ? `не больше ${view.concurrencyLimit} одновременно` : `не больше ${view.concurrencyLimit} начал в одном месяце`}
        </span>
        <span className="text-sm text-muted">дедлайн согласования {fmtRu(view.approvalDeadline)}</span>
      </div>
      {view.holidayWarning ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">{view.holidayWarning}</p> : null}
      <ErrorText>{error}</ErrorText>
      {notes.length ? (
        <ul className="rounded-xl border border-line bg-card px-3 py-2 text-sm text-navy">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      <div className="no-print flex flex-wrap gap-2">
        {view.meCanManage ? (
          <>
            {view.status === "draft" ? <Button disabled={busy} onClick={() => void setStatus("collecting")}>Открыть сбор пожеланий</Button> : null}
            {view.status === "collecting" ? <Button disabled={busy} onClick={() => void setStatus("review")}>На согласование</Button> : null}
            {view.status === "review" ? <Button disabled={busy} onClick={() => void setStatus("approved")}>Утвердить</Button> : null}
            {view.status !== "draft" ? (
              <Button variant="secondary" disabled={busy} onClick={() => void setStatus(view.status === "approved" ? "review" : view.status === "review" ? "collecting" : "draft")}>
                Вернуть на шаг
              </Button>
            ) : null}
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void call(`/api/vacations/${view.id}/propose`, "POST").then(async (json) => {
                  if (!json) return;
                  setNotes((json.notes || []).map((n) => n.text));
                  if (json.periods) setPeriods(json.periods);
                })
              }
            >
              Предложить график
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>Загрузить документ</Button>
            <Button variant="secondary" onClick={() => setScheduleDialog("edit")} data-testid="vac-card-edit">Изменить график</Button>
            <Button variant="secondary" className="text-bad" onClick={() => setScheduleDialog("delete")} data-testid="vac-card-delete">Удалить график</Button>
          </>
        ) : null}
        {view.meCanExport ? <Button href={`/api/vacations/${view.id}/xlsx`} variant="secondary">Скачать xlsx</Button> : null}
        <Button href={`/api/vacations/${view.id}/pdf`} variant="secondary">Скачать PDF</Button>
        <Button href={`/api/vacations/${view.id}/pdf?inline=1`} variant="ghost">Печать</Button>
        {view.meCanExport && view.status === "approved" ? (
          <>
            <Button href={`/api/vacations/${view.id}/ack?format=pdf`} variant="secondary">Лист ознакомления PDF</Button>
            <Button href={`/api/vacations/${view.id}/ack?format=docx`} variant="secondary">Лист ознакомления DOCX</Button>
          </>
        ) : null}
      </div>
      {view.meCanManage && view.status === "approved" ? <Notice123Panel scheduleId={view.id} /> : null}
      {view.status === "approved" ? <p className="text-sm text-muted">График утверждён. Двигать полоски может только администратор или кадровик, каждое изменение пишется в журнал.</p> : null}
      <VacationGantt
        year={view.year}
        people={view.people}
        periods={periods}
        holidays={view.holidays}
        blackouts={view.blackouts}
        limit={view.concurrencyLimit}
        mode={view.concurrencyMode}
        actorId={view.actorId}
        canEditUser={(userId) => view.meCanManage || (view.meCanEditOwn && userId === view.actorId)}
        canSaveInvalid={view.meCanManage}
        onCommit={async (userId, next, confirmSoft, allowInvalid) => {
          const res = await fetch(`/api/vacations/${view.id}/periods`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId, periods: next, confirmSoft, allowInvalid: Boolean(allowInvalid) }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: string; periods?: (PeriodDraft & { id: string })[]; violations?: { code: "range"; severity: "hard" | "soft"; userId: string; message: string }[] };
          if (!res.ok) {
            setError(json.error || "Ошибка");
            return { ok: false, violations: json.violations?.length ? json.violations : [{ code: "range", severity: "hard", userId, message: json.error || "Ошибка" }] };
          }
          if (json.periods) setPeriods(json.periods);
          setError("");
          return { ok: true };
        }}
      />
      {view.meCanManage ? <Blackouts view={view} onChange={(blackouts) => setView({ ...view, blackouts })} /> : null}
      <details className="rounded-2xl border border-line bg-card p-4">
        <summary className="cursor-pointer font-semibold text-navy">Журнал изменений</summary>
        <ul className="mt-3 space-y-2 text-sm">
          {view.changes.length === 0 ? <li className="text-muted">Пока пусто.</li> : null}
          {view.changes.map((c) => (
            <li key={c.id} className="border-b border-line pb-2">
              <div className="text-navy">
                {c.actorName} · {new Date(c.createdAt).toLocaleString("ru-RU", { timeZone: "Asia/Omsk" })} · {c.action}
              </div>
              <div className="text-muted break-all">было {c.beforeJson || "—"} → стало {c.afterJson || "—"}</div>
            </li>
          ))}
        </ul>
      </details>
      {scheduleDialog === "edit" ? (
        <EditScheduleDialog
          schedule={summary}
          onClose={() => setScheduleDialog(null)}
          onSaved={() => {
            setScheduleDialog(null);
            void reload();
          }}
        />
      ) : null}
      {scheduleDialog === "delete" ? (
        <DeleteScheduleDialog
          schedule={summary}
          onClose={() => setScheduleDialog(null)}
          onDeleted={() => {
            setScheduleDialog(null);
            router.push("/documents/vacations");
            router.refresh();
          }}
        />
      ) : null}
      {importOpen ? (
        <ImportDialog
          id={view.id}
          people={view.people}
          onClose={() => setImportOpen(false)}
          onSaved={(next) => {
            setPeriods(next);
            setImportOpen(false);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function Blackouts({ view, onChange }: { view: VacationView; onChange: (rows: VacationView["blackouts"]) => void }) {
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [startYmd, setStartYmd] = useState(`${view.year}-01-01`);
  const [endYmd, setEndYmd] = useState(`${view.year}-01-07`);
  const [error, setError] = useState("");

  async function save(blackouts: { title: string; reason: string; startYmd: string; endYmd: string }[]) {
    setError("");
    const res = await fetch(`/api/vacations/${view.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blackouts }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Ошибка");
      return;
    }
    onChange(json.blackouts || []);
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <h2 className="font-serif text-xl text-navy">Закрытые периоды</h2>
      <p className="mb-3 text-sm text-muted">Например, сдача проекта. У каждого периода есть название и причина — их увидит сотрудник, если поставит отпуск внутрь.</p>
      <ErrorText>{error}</ErrorText>
      <ul className="mb-3 space-y-1 text-sm">
        {view.blackouts.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {b.title}: {b.reason} ({fmtRu(b.startYmd)}–{fmtRu(b.endYmd)})
            </span>
            <button type="button" className="text-bad" onClick={() => void save(view.blackouts.filter((x) => x.id !== b.id).map(({ title: t, reason: r, startYmd: s, endYmd: e }) => ({ title: t, reason: r, startYmd: s, endYmd: e })))}>
              Убрать
            </button>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 md:grid-cols-4">
        <input className="rounded-xl border border-line px-3 py-2" placeholder="Название" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="rounded-xl border border-line px-3 py-2" placeholder="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
        <input className="rounded-xl border border-line px-3 py-2" type="date" value={startYmd} onChange={(e) => setStartYmd(e.target.value)} />
        <input className="rounded-xl border border-line px-3 py-2" type="date" value={endYmd} onChange={(e) => setEndYmd(e.target.value)} />
      </div>
      <Button
        className="mt-3"
        variant="secondary"
        onClick={() =>
          void save([...view.blackouts.map((b) => ({ title: b.title, reason: b.reason, startYmd: b.startYmd, endYmd: b.endYmd })), { title, reason, startYmd, endYmd }]).then(() => {
            setTitle("");
            setReason("");
          })
        }
      >
        Добавить период
      </Button>
    </section>
  );
}

function ImportDialog({ id, people, onClose, onSaved }: { id: string; people: VacationView["people"]; onClose: () => void; onSaved: (periods: (PeriodDraft & { id: string })[]) => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ImportPreviewRow[]>([]);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [allowInvalid, setAllowInvalid] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function preview(source: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/vacations/${id}/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: source }) });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Ошибка");
        return;
      }
      setRows(json.rows || []);
      const next: Record<number, string> = {};
      (json.rows || []).forEach((row: ImportPreviewRow, index: number) => {
        if (row.userId) next[index] = row.userId;
      });
      setPicks(next);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File) {
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(`/api/vacations/${id}/import`, { method: "POST", body });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Ошибка");
        return;
      }
      setText("");
      setRows(json.rows || []);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    setBusy(true);
    setError("");
    try {
      const payload = rows.map((row, index) => ({
        skip: !picks[index],
        userId: picks[index] || "",
        periods: row.periods.map((p) => ({ startYmd: p.startYmd, endYmd: p.endYmd })),
      }));
      const res = await fetch(`/api/vacations/${id}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commit: true, allowInvalid, rows: payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Ошибка");
        return;
      }
      onSaved(json.periods || []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="my-8 w-full max-w-4xl rounded-2xl bg-card p-5" role="dialog" aria-modal="true" aria-labelledby="vac-import-title">
        <h2 id="vac-import-title" className="font-serif text-2xl text-navy">Загрузить документ</h2>
        <p className="mt-1 text-sm text-muted">xlsx или csv: ФИО, должность, дата приёма и периоды. Похожая фамилия не подставится сама — её нужно выбрать.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input type="file" accept=".xlsx,.csv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
          <Button variant="secondary" disabled={busy} onClick={() => { setText(OWNER_SCHEDULE_2027); void preview(OWNER_SCHEDULE_2027); }}>Пример таблицы 2027</Button>
        </div>
        <textarea className="mt-3 min-h-28 w-full rounded-xl border border-line px-3 py-2" value={text} onChange={(e) => setText(e.target.value)} placeholder="Бабкина Р.В., 3Д-художник, 06.10.2026: 01.04-14.04, 01.10-14.10" />
        <Button className="mt-2" variant="secondary" disabled={busy || !text.trim()} onClick={() => void preview(text)}>Показать превью</Button>
        <ErrorText>{error}</ErrorText>
        {rows.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-muted">
                  <th className="py-1 pr-2">В файле</th>
                  <th className="py-1 pr-2">Сотрудник CRM</th>
                  <th className="py-1">Периоды и замечания</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.rawName}-${index}`} className="border-t border-line align-top">
                    <td className="py-2 pr-2">
                      <div className="font-semibold text-navy">{row.rawName}</div>
                      <div className="text-muted">{row.position}</div>
                    </td>
                    <td className="py-2 pr-2">
                      <select className="w-full rounded-lg border border-line px-2 py-1" value={picks[index] || ""} onChange={(e) => setPicks({ ...picks, [index]: e.target.value })}>
                        <option value="">Не загружать</option>
                        {people.map((p) => (
                          <option key={p.userId} value={p.userId}>{p.name}</option>
                        ))}
                      </select>
                      {row.matchStatus !== "matched" && row.suggestions.length ? (
                        <div className="mt-1 text-xs text-amber-800">Похоже, но не заменяем автоматически: {row.suggestions.map((s) => s.name).join(", ")}</div>
                      ) : null}
                    </td>
                    <td className="py-2">
                      {row.errors.map((item) => (
                        <div key={item} className="text-bad">{item}</div>
                      ))}
                      {row.periods.map((p) => (
                        <div key={p.raw}>{p.raw}</div>
                      ))}
                      {row.violations.filter((v) => v.severity === "hard").map((v) => (
                        <div key={v.message} className="text-bad">{v.message}</div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={allowInvalid} onChange={(e) => setAllowInvalid(e.target.checked)} />
              <span>Сохранить строки с нарушениями, чтобы поправить их на ленте. Обычное сохранение с ленты снова потребует законный набор.</span>
            </label>
          </div>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Закрыть</Button>
          <Button disabled={busy || !rows.length} onClick={() => void commit()}>Сохранить выбранных</Button>
        </div>
      </div>
    </div>
  );
}


function Notice123Panel({ scheduleId }: { scheduleId: string }) {
  const [items, setItems] = useState<{ periodId: string; name: string; position: string; startYmd: string; endYmd: string; vacationDays: number; notifyByYmd: string; startsInDays: number; overdue: boolean }[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    fetch(`/api/vacations/${scheduleId}/notices`)
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { error?: string; items?: typeof items };
        if (!live) return;
        if (!res.ok) setError(json.error || "Не удалось загрузить список уведомлений");
        else setItems(json.items || []);
      })
      .catch(() => {
        if (live) setError("Не удалось загрузить список уведомлений");
      });
    return () => {
      live = false;
    };
  }, [scheduleId]);
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3" data-testid="vac-notice123-list">
      <h2 className="text-sm font-semibold text-navy">Кого уведомить в ближайшие 3 недели (ст. 123 ТК РФ)</h2>
      <p className="mt-1 text-xs text-muted">Индивидуальное уведомление о начале отпуска под подпись, не позднее чем за две недели. Рассылки по расписанию нет — только печать.</p>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {!error && items.length === 0 ? <p className="mt-2 text-sm text-muted">В ближайшие три недели начала отпусков нет.</p> : null}
      {items.length ? (
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1">Сотрудник</th>
              <th className="py-1">Период</th>
              <th className="py-1">Дней</th>
              <th className="py-1">Уведомить до</th>
              <th className="py-1">Печать</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.periodId} className="border-t border-line">
                <td className="py-1">{row.name}</td>
                <td className="py-1">{fmtRu(row.startYmd)} – {fmtRu(row.endYmd)}</td>
                <td className="py-1">{row.vacationDays}</td>
                <td className="py-1">{fmtRu(row.notifyByYmd)}{row.overdue ? " (срок прошёл)" : ""}</td>
                <td className="py-1">
                  <a className="mr-2 underline" href={`/api/vacations/${scheduleId}/notices/${row.periodId}?format=pdf`}>PDF</a>
                  <a className="underline" href={`/api/vacations/${scheduleId}/notices/${row.periodId}?format=docx`}>DOCX</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
