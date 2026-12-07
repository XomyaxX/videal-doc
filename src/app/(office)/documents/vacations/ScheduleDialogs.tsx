"use client";

import { type ReactNode, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/vacation/access";
import { fmtRu } from "@/lib/vacation/dates";
import type { ConcurrencyMode, VacationStatus } from "@/lib/vacation/types";
import { pluralRu } from "@/lib/plural-ru";

export type ScheduleSummary = {
  id: string;
  year: number;
  title: string;
  status: VacationStatus;
  approvalDeadline: string;
  concurrencyMode: ConcurrencyMode;
  concurrencyLimit: number;
  members: number;
  periods: number;
};

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

function Modal({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-lg rounded-2xl bg-card p-5 shadow-xl"
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-serif text-2xl text-navy">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Правка самого графика: название, год, дедлайн сбора, лимит одновременно (кадровик/админ). */
export function EditScheduleDialog({ schedule, onClose, onSaved }: { schedule: ScheduleSummary; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(schedule.title);
  const [year, setYear] = useState(schedule.year);
  const [deadline, setDeadline] = useState(schedule.approvalDeadline);
  const [limit, setLimit] = useState(schedule.concurrencyLimit);
  const [mode, setMode] = useState<ConcurrencyMode>(schedule.concurrencyMode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { approvalDeadline: deadline, concurrencyLimit: limit, concurrencyMode: mode };
      if (title.trim() !== schedule.title) body.title = title;
      if (year !== schedule.year) body.year = year;
      const { ok, json } = await send(`/api/vacations/${schedule.id}`, "PATCH", body);
      if (!ok) {
        setError(String(json.error || "Не удалось сохранить"));
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Изменить график" onClose={onClose} testId="vac-edit-dialog">
      <div className="mt-3 grid gap-3">
        <Field label="Название">
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-testid="vac-edit-title" />
        </Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Год" hint="Части отпуска должны попадать в новый год.">
            <Input type="number" min={2020} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value))} data-testid="vac-edit-year" />
          </Field>
          <Field label="Дедлайн сбора / согласования">
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} data-testid="vac-edit-deadline" />
          </Field>
          <Field label="Лимит" hint="От 1 до 30.">
            <Input type="number" min={1} max={30} value={limit} onChange={(e) => setLimit(Number(e.target.value))} data-testid="vac-edit-limit" />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-navy">Как считать лимит</legend>
            <label className="mb-2 flex gap-2 text-sm">
              <input type="radio" checked={mode === "simultaneous"} onChange={() => setMode("simultaneous")} />
              Не больше N в любой день
            </label>
            <label className="flex gap-2 text-sm">
              <input type="radio" checked={mode === "month_start"} onChange={() => setMode("month_start")} />
              Не больше N начал в месяце
            </label>
          </fieldset>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Отмена</Button>
          <Button disabled={busy} onClick={() => void save()} data-testid="vac-edit-save">Сохранить</Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Удаление графика: окно с названием и числом частей. Черновик/сбор/согласование — сразу по кнопке.
 * Утверждённый — второе подтверждение: ввести точное название. Удаление мягкое, график можно восстановить.
 */
export function DeleteScheduleDialog({ schedule, onClose, onDeleted }: { schedule: ScheduleSummary; onClose: () => void; onDeleted: () => void }) {
  const approved = schedule.status === "approved";
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (approved && step === 1) {
      setStep(2);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { ok, json } = await send(`/api/vacations/${schedule.id}`, "DELETE", approved ? { confirmTitle: typed } : {});
      if (!ok) {
        setError(String(json.error || "Не удалось удалить"));
        return;
      }
      onDeleted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Удалить график?" onClose={onClose} testId="vac-delete-dialog">
      <div className="mt-3 space-y-2 text-sm text-navy">
        <p className="font-semibold" data-testid="vac-delete-title">«{schedule.title}»</p>
        <p data-testid="vac-delete-counts">
          {STATUS_LABEL[schedule.status]} · {schedule.members} сотр. · {schedule.periods} {pluralRu(schedule.periods, ["часть", "части", "частей"])} отпуска · дедлайн {fmtRu(schedule.approvalDeadline)}
        </p>
        <p className="text-muted">График исчезнет из списка и перестанет учитываться в норме года. Части и журнал сохраняются — кадровик может восстановить график внизу списка.</p>
        {approved && step === 2 ? (
          <Field label="График утверждён. Введите точное название, чтобы удалить">
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={schedule.title} data-testid="vac-delete-confirm-title" autoFocus />
          </Field>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Отмена</Button>
        <Button
          variant="danger"
          disabled={busy || (approved && step === 2 && typed.trim() !== schedule.title.trim())}
          onClick={() => void remove()}
          data-testid="vac-delete-confirm"
        >
          {approved && step === 1 ? "Удалить утверждённый…" : "Удалить"}
        </Button>
      </div>
    </Modal>
  );
}

/** Кнопки «Изменить» и «Удалить» в строке списка (кадровик/админ). */
export function ScheduleRowActions({ schedule }: { schedule: ScheduleSummary }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "edit" | "delete">(null);
  return (
    <div className="flex gap-2">
      <Button variant="secondary" className="px-3 py-1.5 text-sm" onClick={() => setOpen("edit")} data-testid="vac-row-edit">
        Изменить
      </Button>
      <Button variant="secondary" className="px-3 py-1.5 text-sm text-bad" onClick={() => setOpen("delete")} data-testid="vac-row-delete">
        Удалить
      </Button>
      {open === "edit" ? (
        <EditScheduleDialog
          schedule={schedule}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      ) : null}
      {open === "delete" ? (
        <DeleteScheduleDialog
          schedule={schedule}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

/** Удалённые графики: восстановить (кадровик/админ). */
export function DeletedSchedules({ rows }: { rows: { id: string; title: string; status: VacationStatus; deletedAt: string | null; members: number; periods: number }[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  if (!rows.length) return null;
  async function restore(id: string) {
    setBusy(id);
    setError("");
    try {
      const { ok, json } = await send(`/api/vacations/${id}/restore`, "POST");
      if (!ok) {
        setError(String(json.error || "Не удалось восстановить"));
        return;
      }
      router.refresh();
    } finally {
      setBusy("");
    }
  }
  return (
    <details className="mt-6 rounded-2xl border border-line bg-card p-4" data-testid="vac-deleted">
      <summary className="cursor-pointer font-semibold text-navy">Удалённые графики ({rows.length})</summary>
      <ErrorText>{error}</ErrorText>
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
            <span>
              {r.title} · {STATUS_LABEL[r.status]} · {r.members} сотр. · {r.periods} {pluralRu(r.periods, ["часть", "части", "частей"])}
              {r.deletedAt ? ` · удалён ${new Date(r.deletedAt).toLocaleString("ru-RU", { timeZone: "Asia/Omsk" })}` : ""}
            </span>
            <Button variant="secondary" className="px-3 py-1.5 text-sm" disabled={busy === r.id} onClick={() => void restore(r.id)}>
              Восстановить
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
