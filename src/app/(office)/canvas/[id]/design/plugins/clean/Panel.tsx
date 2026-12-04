"use client";

import { useState } from "react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { applyClean, planClean, type CleanChange, type CleanPlan } from "@/lib/canvas-design/plugins/clean";

function line(change: CleanChange): string {
  if (change.op === "delete") return `Удалить скрытый «${change.name}»`;
  if (change.op === "ungroup") return `Разгруппировать «${change.name}»`;
  if (change.op === "rename") return `Имя «${change.name}» → ${change.next}`;
  const bits = (["x", "y", "w", "h"] as const)
    .filter((key) => change.from[key] !== change.to[key])
    .map((key) => `${key} ${change.from[key]}→${change.to[key]}`);
  return `Округлить «${change.name}»: ${bits.join(", ")}`;
}

function same(a: CleanPlan, b: CleanPlan): boolean {
  return JSON.stringify(a.changes) === JSON.stringify(b.changes);
}

export function CleanPanel({ host }: { host: PluginContext }) {
  const [plan, setPlan] = useState<CleanPlan | null>(null);

  const preview = () => {
    setPlan(planClean(host.ix));
  };

  const apply = () => {
    if (!plan) {
      host.say("Сначала посмотрите список");
      return;
    }
    const now = planClean(host.ix);
    if (!same(now, plan)) {
      setPlan(now);
      host.say("Документ изменился, проверьте список");
      return;
    }
    if (!plan.changes.length) {
      host.say("Чистить нечего");
      return;
    }
    applyClean(host.doc, plan, host.stopUndo);
    setPlan(null);
    host.say(`Сделано изменений: ${plan.changes.length}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Весь документ, все страницы: скрытые слои, одиночные группы, пиксели и авто-имена («Rectangle 3», «vector») — по типу. Свои имена и заблокированные слои не трогаем.</p>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-clean-preview" onClick={preview}>
        Показать изменения
      </button>
      {plan ? (
        <div className="max-h-40 overflow-auto text-[length:var(--cv-fs-11)]">
          {plan.changes.length === 0 ? <p className="cv-muted">Изменений нет.</p> : null}
          <ul>
            {plan.changes.map((change) => (
              <li key={`${change.op}-${change.id}`}>{line(change)}</li>
            ))}
          </ul>
          {plan.skippedLocked > 0 ? <p className="cv-muted">Пропущено скрытых заблокированных: {plan.skippedLocked}</p> : null}
        </div>
      ) : null}
      <button type="button" className="vd-canvas-btn" data-testid="plugin-clean-apply" onClick={apply}>
        Применить
      </button>
    </div>
  );
}
