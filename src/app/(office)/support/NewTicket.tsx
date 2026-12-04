"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from "@/lib/support-labels";

export function NewTicket() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ category: "pc", priority: "normal", title: "", body: "", assetHint: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <Button onClick={() => setOpen(true)}>Создать заявку</Button>;
  async function submit() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/support", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Не удалось создать");
    router.push(`/support/${data.id}`);
  }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={() => setOpen(false)}>
      <div className="w-full max-w-xl" onClick={(e) => e.stopPropagation()}>
        <Card>
          <div className="mb-4 font-serif text-2xl text-navy">Новая IT-заявка</div>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Категория">
                <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                  {Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Приоритет">
                <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
                  {Object.entries(SUPPORT_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Заголовок">
              <Input value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Не включается монитор" />
            </Field>
            <Field label="Описание">
              <Textarea rows={6} value={f.body} maxLength={10000} onChange={(e) => setF({ ...f, body: e.target.value })} />
            </Field>
            <Field label="Где (необязательно)" hint="IP, имя ПК, путь, URL сайта">
              <Input value={f.assetHint} maxLength={500} onChange={(e) => setF({ ...f, assetHint: e.target.value })} />
            </Field>
            <ErrorText>{error}</ErrorText>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>Отмена</Button>
              <Button disabled={busy} onClick={submit}>{busy ? "Отправляю…" : "Отправить"}</Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
