"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { SHORT_MINUTES_MAX, SHORT_MINUTES_MIN, shortDayMinutesError } from "@/lib/holiday-input";

type Row = { id: string; ymd: string; title: string; kind: string; dayOff: boolean; greet: boolean; greetText: string; shortMinutes: number };

const KIND_LABEL: Record<string, string> = {
  federal: "Гос. праздник",
  transfer: "Перенос (выходной)",
  regional: "Региональный",
  corporate: "Корпоративный",
  workday_override: "Рабочий день (перенос)",
  short_day: "Сокращённый день (предпраздничный)",
};

const empty = { ymd: "", title: "", kind: "federal", dayOff: true, greet: true, greetText: "", shortMinutes: 0 };

export function HolidaysAdmin({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [form, setForm] = useState<typeof empty & { id?: string }>(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => rows.filter((r) => r.ymd.startsWith(year)), [rows, year]);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || "Ошибка");
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const shortErr = shortDayMinutesError(form.kind, form.shortMinutes);
    if (shortErr) {
      setError(shortErr);
      return;
    }
    const ok = form.id
      ? await call(`/api/holidays/${form.id}`, "PATCH", form)
      : await call("/api/holidays", "POST", form);
    if (ok) setForm(empty);
  }

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label="Дата">
            <Input type="date" value={form.ymd} disabled={!!form.id} onChange={(e) => setForm({ ...form, ymd: e.target.value })} required />
          </Field>
          <Field label="Название">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          </Field>
          <Field label="Тип">
            <Select
              value={form.kind}
              onChange={(e) => {
                const kind = e.target.value;
                setForm({
                  ...form,
                  kind,
                  dayOff: kind === "workday_override" || kind === "corporate" || kind === "short_day" ? false : form.dayOff,
                  greet: kind === "short_day" ? false : form.greet,
                  shortMinutes: kind === "short_day" && !form.shortMinutes ? 60 : form.shortMinutes,
                });
              }}
            >
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Свой текст поздравления (необязательно, {Имя}, {Праздник})">
            <Input value={form.greetText} onChange={(e) => setForm({ ...form, greetText: e.target.value })} />
          </Field>
          <Field label={`Сокращение рабочего дня, мин (предпраздничный день — 60; для сокращённого дня ${SHORT_MINUTES_MIN}–${SHORT_MINUTES_MAX}; 0 — полный день)`}>
            <Input
              type="number"
              min={form.kind === "short_day" ? SHORT_MINUTES_MIN : 0}
              max={SHORT_MINUTES_MAX}
              step={1}
              value={String(form.shortMinutes)}
              onChange={(e) => setForm({ ...form, shortMinutes: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.dayOff} onChange={(e) => setForm({ ...form, dayOff: e.target.checked })} /> Выходной (нерабочий день)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.greet} onChange={(e) => setForm({ ...form, greet: e.target.checked })} /> Поздравлять сотрудников утром
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>{form.id ? "Сохранить" : "Добавить"}</Button>
            {form.id ? (
              <Button type="button" variant="ghost" onClick={() => setForm(empty)}>Отмена</Button>
            ) : null}
          </div>
          <ErrorText>{error}</ErrorText>
        </form>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={year} onChange={(e) => setYear(e.target.value)} className="w-28">
          {[0, 1, 2].map((d) => {
            const y = String(new Date().getFullYear() - 1 + d);
            return <option key={y} value={y}>{y}</option>;
          })}
        </Select>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (confirm(`Загрузить государственные праздники РФ на ${year}? Существующие записи не меняются.`)) void call("/api/holidays", "POST", { action: "load_ru", year });
          }}
        >
          Загрузить праздники РФ на {year}
        </Button>
      </div>

      <Card>
        {list.length === 0 ? (
          <p className="text-muted">Нет записей за {year}.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1">Дата</th><th>Название</th><th>Тип</th><th>Выходной</th><th>Сокр.</th><th>Поздр.</th><th />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-1">{r.ymd.split("-").reverse().join(".")}</td>
                  <td>{r.title}</td>
                  <td>{KIND_LABEL[r.kind] || r.kind}</td>
                  <td>{r.dayOff ? "да" : "нет"}</td>
                  <td>{!r.dayOff && r.shortMinutes > 0 ? `−${r.shortMinutes} мин` : "—"}</td>
                  <td>{r.greet ? "да" : "—"}</td>
                  <td className="whitespace-nowrap text-right">
                    <button type="button" className="text-navy underline" onClick={() => setForm({ ...r })}>изменить</button>{" "}
                    <button
                      type="button"
                      className="text-red-700 underline"
                      onClick={() => {
                        if (confirm(`Удалить «${r.title}» ${r.ymd}?`)) void call(`/api/holidays/${r.id}`, "DELETE");
                      }}
                    >
                      удалить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
