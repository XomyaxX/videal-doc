"use client";

/** Светлое и тёмное значение одной переменной. Имя пишется при уходе из поля. */
import { useState } from "react";
import { renameVariable, setVariableMode } from "@/lib/canvas-design/layout-system/variables";
import type { DesignVariable } from "@/lib/canvas-design/layout-system/styles";
import { NumberField } from "../NumberField";

export function VariableRow({ variable, onChange }: { variable: DesignVariable; onChange: (next: DesignVariable) => void }) {
  const [name, setName] = useState(variable.name);
  const write = (mode: "light" | "dark", raw: string | number) => {
    const next = setVariableMode(variable, mode, raw);
    if (next) onChange(next);
  };
  return (
    <div className="mt-1" data-testid="var-row">
      <input
        aria-label={`Имя переменной ${variable.name}`}
        className="mb-1 w-full rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          const next = renameVariable(variable, name);
          if (next) onChange(next);
          else setName(variable.name);
        }}
      />
      {variable.kind === "color" ? (
        <div className="flex flex-wrap items-center gap-2 text-[length:var(--cv-fs-11)]">
          <label className="flex items-center gap-1">
            Светлая
            <input type="color" aria-label={`Светлая ${variable.name}`} data-testid="var-light" className="cv-swatch cursor-pointer p-0" value={String(variable.light)} onChange={(e) => write("light", e.target.value)} />
          </label>
          <label className="flex items-center gap-1">
            Тёмная
            <input type="color" aria-label={`Тёмная ${variable.name}`} data-testid="var-dark" className="cv-swatch cursor-pointer p-0" value={String(variable.dark)} onChange={(e) => write("dark", e.target.value)} />
          </label>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1">
          <NumberField label="Светлая" testId="var-light-n" value={Number(variable.light)} min={0} max={500} onChange={(v) => write("light", v)} />
          <NumberField label="Тёмная" testId="var-dark-n" value={Number(variable.dark)} min={0} max={500} onChange={(v) => write("dark", v)} />
        </div>
      )}
    </div>
  );
}
