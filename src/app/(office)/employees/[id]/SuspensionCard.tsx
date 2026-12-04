"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

type Item = {
  id: string;
  fromYmd: string;
  toYmd: string;
  reason: string;
  createdByName: string;
  liftedAt: string | null;
  active: boolean;
};

function ru(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${d}.${m}.${y}`;
}

export function SuspensionCard({
  userId,
  items,
  canEdit,
  today,
}: {
  userId: string;
  items: Item[];
  canEdit: boolean;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const current = items.find((i) => i.active) || null;
  const upcoming = items.filter((i) => !i.liftedAt && i.toYmd >= today);

  async function create() {
    setBusy(true);
    setErr("");
    const res = await fetch(`/api/users/${userId}/suspensions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fromYmd: from, toYmd: to, reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(data.error || "Ошибка");
    setOpen(false);
    setReason("");
    router.refresh();
  }

  async function lift(sid: string) {
    if (!confirm("Снять отстранение досрочно?")) return;
    setBusy(true);
    const res = await fetch(`/api/users/${userId}/suspensions/${sid}/lift`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return alert(data.error || "Ошибка");
    router.refresh();
  }

  return (
    <div className="mb-6 rounded-2xl border border-line bg-card p-4">
      <p className="font-semibold text-navy">Отстранение</p>
      {current ? (
        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
          Отстранён с {ru(current.fromYmd)} по {ru(current.toYmd)} включительно. Причина: {current.reason || "—"}. Кто
          поставил: {current.createdByName}. Режим: только просмотр.
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">Сейчас не отстранён.</p>
      )}
      {upcoming.filter((i) => !i.active).map((i) => (
        <p key={i.id} className="mt-1 text-sm text-muted">
          Запланировано: {ru(i.fromYmd)} – {ru(i.toYmd)} ({i.reason}, {i.createdByName})
        </p>
      ))}
      {canEdit ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {upcoming.map((i) => (
            <Button key={i.id} variant="secondary" disabled={busy} onClick={() => lift(i.id)}>
              Снять досрочно ({ru(i.fromYmd)}–{ru(i.toYmd)})
            </Button>
          ))}
          {!open ? (
            <Button variant="danger" onClick={() => setOpen(true)}>
              Отстранить
            </Button>
          ) : null}
        </div>
      ) : null}
      {canEdit && open ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="text-sm">
            С
            <input type="date" className="mt-1 w-full rounded-lg border border-line px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            По (включительно)
            <input type="date" className="mt-1 w-full rounded-lg border border-line px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="text-sm sm:col-span-3">
            Причина
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {err ? <p className="text-sm text-red-700 sm:col-span-3">{err}</p> : null}
          <div className="flex gap-2 sm:col-span-3">
            <Button variant="danger" disabled={busy || !reason.trim()} onClick={create}>
              Отстранить
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Отмена
            </Button>
          </div>
        </div>
      ) : null}
      {items.filter((i) => i.liftedAt || i.toYmd < today).length ? (
        <details className="mt-3 text-sm text-muted">
          <summary>История</summary>
          {items
            .filter((i) => i.liftedAt || i.toYmd < today)
            .map((i) => (
              <p key={i.id}>
                {ru(i.fromYmd)} – {ru(i.toYmd)} · {i.reason} · {i.createdByName}
                {i.liftedAt ? " · снято досрочно" : ""}
              </p>
            ))}
        </details>
      ) : null}
    </div>
  );
}
