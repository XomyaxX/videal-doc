"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES } from "@/lib/support-labels";

const NEXT: Record<string, string[]> = {
  open: ["in_progress", "waiting", "done", "cancelled"],
  in_progress: ["waiting", "done", "cancelled"],
  waiting: ["in_progress", "done", "cancelled"],
  done: ["open"],
  cancelled: ["open"],
};

type T = { id: string; status: string; category: string; priority: string; assigneeId: string; title: string; body: string; assetHint: string };

export function TicketControls({ ticket, manage, own, readOnly, staff }: { ticket: T; manage: boolean; own: boolean; readOnly: boolean; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState({ title: ticket.title, body: ticket.body, assetHint: ticket.assetHint });

  async function call(url: string, method: string, body: unknown) {
    setBusy(true);
    setError("");
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Ошибка");
      return false;
    }
    router.refresh();
    return true;
  }
  const patch = (b: Record<string, unknown>) => call(`/api/support/${ticket.id}`, "PATCH", b);
  if (readOnly) return <div className="text-sm text-muted">Вы отстранены — доступен только просмотр.</div>;
  const nexts = manage ? NEXT[ticket.status] || [] : own && ticket.status === "open" ? ["cancelled"] : [];
  const canEdit = manage || (own && ticket.status === "open");

  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <div className="mb-3 font-semibold text-navy">Управление</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Категория">
              <Select value={ticket.category} disabled={busy} onChange={(e) => void patch({ category: e.target.value })}>
                {Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Приоритет">
              <Select value={ticket.priority} disabled={busy} onChange={(e) => void patch({ priority: e.target.value })}>
                {Object.entries(SUPPORT_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Исполнитель">
              <Select value={ticket.assigneeId} disabled={busy} onChange={(e) => void patch({ assigneeId: e.target.value || null })}>
                <option value="">— не назначен —</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          </div>
        </Card>
      ) : null}
      {nexts.length || canEdit ? (
        <div className="flex flex-wrap gap-2">
          {nexts.map((s) => (
            <Button key={s} variant={s === "cancelled" ? "danger" : s === "done" ? "gold" : "secondary"} disabled={busy} onClick={() => void patch({ status: s })}>
              {s === "open" ? "Переоткрыть" : SUPPORT_STATUSES[s as keyof typeof SUPPORT_STATUSES].label}
            </Button>
          ))}
          {canEdit ? <Button variant="ghost" onClick={() => setEdit(!edit)}>{edit ? "Скрыть правку" : "Редактировать"}</Button> : null}
        </div>
      ) : null}
      {edit ? (
        <Card>
          <div className="space-y-3">
            <Field label="Заголовок"><Input value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
            <Field label="Описание"><Textarea rows={6} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
            <Field label="Где"><Input value={draft.assetHint} onChange={(e) => setDraft({ ...draft, assetHint: e.target.value })} /></Field>
            <Button disabled={busy} onClick={async () => { if (await patch(draft)) setEdit(false); }}>Сохранить</Button>
          </div>
        </Card>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <Card>
        <Field label="Комментарий">
          <Textarea rows={3} value={comment} maxLength={10000} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <div className="mt-2 flex justify-end">
          <Button disabled={busy || !comment.trim()} onClick={async () => { if (await call(`/api/support/${ticket.id}/comments`, "POST", { body: comment })) setComment(""); }}>
            Отправить
          </Button>
        </div>
      </Card>
    </div>
  );
}
