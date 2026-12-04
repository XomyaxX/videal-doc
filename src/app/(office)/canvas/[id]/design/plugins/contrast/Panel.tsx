"use client";

import { useMemo, useState } from "react";
import { commitUpdate, type PluginContext } from "@/lib/canvas-design/plugins/api";
import { collectTextTargets } from "@/lib/canvas-design/plugins/content";
import { contrastRows, passingColorPatches, type WcagLevel } from "@/lib/canvas-design/plugins/contrast";

const LEVELS: WcagLevel[] = ["AA", "AAA"];

function ratioText(ratio: number | null): string {
  if (ratio == null) return "цвет не разобран";
  return `${ratio.toFixed(2).replace(".", ",")}:1`;
}

export function ContrastPanel({ host }: { host: PluginContext }) {
  const [level, setLevel] = useState<WcagLevel>("AA");
  const targets = useMemo(() => collectTextTargets(host.ix, host.selected), [host.ix, host.selected]);
  const rows = useMemo(() => contrastRows(host.ix, host.selected), [host.ix, host.selected]);
  const shown = rows.slice(0, 8);

  const apply = () => {
    if (targets.ids.length === 0) {
      host.say(targets.skippedLocked > 0 ? "Текстовые слои заблокированы" : "Выделите текст или фрейм с текстом");
      return;
    }
    const patches = passingColorPatches(host.ix, host.selected, level);
    const n = Object.keys(patches).length;
    if (n === 0) {
      host.say(`Цвет уже проходит WCAG ${level}`);
      return;
    }
    commitUpdate(host.doc, patches, host.stopUndo);
    host.say(`Цвет обновлён у слоёв: ${n}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        {LEVELS.map((id) => (
          <button
            key={id}
            type="button"
            className={`vd-canvas-btn ${level === id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={level === id}
            onClick={() => setLevel(id)}
          >
            WCAG {id}
          </button>
        ))}
      </div>
      <p className="cv-muted text-[length:var(--cv-fs-11)]">
        Слоёв: {targets.ids.length}
        {targets.skippedLocked > 0 ? `, заблокировано: ${targets.skippedLocked}` : ""}
      </p>
      {shown.map((row) => {
        const ok = level === "AA" ? row.aa : row.aaa;
        return (
          <div key={row.id} className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
            <span className="h-4 w-4 shrink-0 rounded-sm border border-[var(--cv-border)]" style={{ background: row.fg }} />
            <span className="h-4 w-4 shrink-0 rounded-sm border border-[var(--cv-border)]" style={{ background: row.bg }} />
            <span className="min-w-0 flex-1 truncate">
              {row.name}: {ratioText(row.ratio)}
              {row.large ? ", крупный" : ""}
              {row.nonSolid ? ", фон не сплошной" : ""}
            </span>
            <span className={ok ? "" : "cv-muted"}>{ok ? "проходит" : "не проходит"}</span>
          </div>
        );
      })}
      {rows.length > shown.length ? <p className="cv-muted text-[length:var(--cv-fs-11)]">и ещё {rows.length - shown.length}</p> : null}
      <button type="button" className="vd-canvas-btn" data-testid="plugin-contrast-apply" onClick={apply}>
        Ближайший проходящий цвет
      </button>
    </div>
  );
}
