"use client";

import { useState } from "react";
import { applyTidy } from "@/lib/canvas-design/plugins/tidy";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";

export function TidyPanel({ host }: { host: PluginContext }) {
  const [gap, setGap] = useState("16");
  const [columns, setColumns] = useState("");

  const apply = () => {
    const gapNum = gap.trim() === "" ? undefined : Number(gap);
    const colNum = columns.trim() === "" ? undefined : Number(columns);
    const ok = applyTidy(host.doc, host.selected, { gap: gapNum, columns: colNum }, host.stopUndo);
    host.say(ok ? "Сетка собрана" : "Нужны хотя бы два объекта, или они уже стоят ровно");
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">
        Выделенные объекты встают в сетку с равными промежутками. Меньше четырёх — один ряд или одна колонка. Выделение не снимается.
      </p>
      <input type="number" value={gap} min={0} max={400} step={1} aria-label="Промежуток" onChange={(e) => setGap(e.target.value)} />
      <input
        type="number"
        value={columns}
        min={1}
        max={20}
        step={1}
        aria-label="Колонки, пусто — само"
        placeholder="Колонки"
        onChange={(e) => setColumns(e.target.value)}
      />
      <button type="button" className="vd-canvas-btn" data-testid="plugin-tidy-apply" onClick={apply}>
        Прибрать
      </button>
    </div>
  );
}
