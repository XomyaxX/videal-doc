"use client";

import { useState } from "react";

type Dept = { id: string; name: string };

export function TimesheetExportDialog({ defaultMonth, departments }: { defaultMonth: string; departments: Dept[] }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(defaultMonth);
  const [dep, setDep] = useState("");
  const [kind, setKind] = useState<"filled" | "blank">("filled");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setError("");
    if (!/^\d{4}-\d{2}$/.test(month)) {
      setError("Выберите месяц");
      return;
    }
    const q = new URLSearchParams({ month });
    if (dep) q.set("departmentId", dep);
    const url = kind === "filled" ? `/api/presence/timesheet.xlsx?${q}` : `/api/duty/pdf?kind=journal&${q}`;
    setBusy(true);
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) {
        setError((await res.text()) || `Ошибка ${res.status}`);
        return;
      }
      const cd = res.headers.get("Content-Disposition") || "";
      const fname = /filename="([^"]+)"/.exec(cd)?.[1] || `tabel-${month}.${kind === "filled" ? "xlsx" : "pdf"}`;
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 10000);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5 text-[15px] font-semibold text-navy"
      >
        Скачать табель
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setOpen(false);
          }}
        >
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-card p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-navy">Скачать табель</h2>
            <label className="mt-4 block text-sm font-medium">
              Месяц
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-navy [color-scheme:light]"
              />
            </label>
            <label className="mt-3 block text-sm font-medium">
              Отдел
              <select value={dep} onChange={(e) => setDep(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-navy [color-scheme:light]">
                <option value="">Все отделы</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
                <option value="none">Без отдела</option>
              </select>
            </label>
            <fieldset className="mt-3 text-sm">
              <legend className="font-medium">Тип</legend>
              <label className="mt-1 flex items-center gap-2">
                <input type="radio" checked={kind === "filled"} onChange={() => setKind("filled")} /> Табель с отметками
              </label>
              <label className="mt-1 flex items-center gap-2">
                <input type="radio" checked={kind === "blank"} onChange={() => setKind("blank")} /> Пустой журнал
              </label>
            </fieldset>
            {error ? <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold">
                Отмена
              </button>
              <button type="button" disabled={busy} onClick={download} className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                {busy ? "Готовлю…" : kind === "filled" ? "Скачать Excel" : "Скачать PDF"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
