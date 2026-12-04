"use client";

import { useState } from "react";
import { Card, ErrorText } from "@/components/ui";
import type { BetaFeatureState } from "@/lib/beta-access";

export function BetaAccessCard({
  userId,
  initial,
  targetIsSuperadmin,
}: {
  userId: string;
  initial: BetaFeatureState[];
  targetIsSuperadmin?: boolean;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function toggle(key: string, checked: boolean) {
    setBusy(key);
    setError("");
    const prev = values;
    setValues((cur) => cur.map((item) => (item.key === key ? { ...item, checked } : item)));
    const res = await fetch(`/api/users/${userId}/beta-access`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ features: { [key]: checked } }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setValues(prev);
      setError(data.error || "Не получилось сохранить");
      return;
    }
    if (Array.isArray(data.values)) setValues(data.values);
  }

  return (
    <Card className="mt-6">
      <h2 className="font-serif text-2xl text-navy">Бета-тесты</h2>
      <p className="mt-1 text-sm text-muted">
        Отметьте, кому открыть разделы в разработке. Роль сотрудника не меняется, доступ вступает сразу.
      </p>
      {targetIsSuperadmin ? (
        <p className="mt-2 text-sm text-muted">Этот человек — суперадмин и и так видит все бета-разделы.</p>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex flex-col gap-2">
        {values.map((item) => (
          <label key={item.key} className="flex items-start gap-2 rounded-xl border border-line bg-card px-3 py-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={item.checked}
              disabled={busy !== null}
              onChange={(e) => void toggle(item.key, e.target.checked)}
            />
            <span>
              <span className="font-semibold text-navy">{item.label}</span>
              {item.source === "env" ? (
                <span className="mt-0.5 block text-xs text-muted">пока из запасного списка, снятие запомнится здесь</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </Card>
  );
}
