"use client";

import { useState } from "react";
import { commitUpdate, type PluginContext } from "@/lib/canvas-design/plugins/api";
import { renameTargets, replacePatches, templatePatches } from "@/lib/canvas-design/plugins/rename";

function asInt(value: string, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function RenamePanel({ host }: { host: PluginContext }) {
  const [template, setTemplate] = useState("Слой $nn");
  const [start, setStart] = useState("1");
  const [step, setStep] = useState("1");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(true);
  const count = renameTargets(host.ix, host.selected).length;

  const applyTemplate = () => {
    if (!template) {
      host.say("Пустой шаблон");
      return;
    }
    if (count === 0) {
      host.say("Выделите слои");
      return;
    }
    const patches = templatePatches(host.ix, host.selected, template, asInt(start, 1), asInt(step, 1));
    const n = Object.keys(patches).length;
    if (n === 0) {
      host.say("Имена не изменились");
      return;
    }
    commitUpdate(host.doc, patches, host.stopUndo);
    host.say(`Переименовано слоёв: ${n}`);
  };

  const applyReplace = () => {
    if (!find) {
      host.say("Введите, что искать");
      return;
    }
    if (count === 0) {
      host.say("Выделите слои");
      return;
    }
    const patches = replacePatches(host.ix, host.selected, find, replace, matchCase);
    const n = Object.keys(patches).length;
    if (n === 0) {
      host.say("Совпадений нет");
      return;
    }
    commitUpdate(host.doc, patches, host.stopUndo);
    host.say(`Заменено в слоях: ${n}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">$n — номер, $nn — с нулём, %* — старое имя. Слоёв: {count}</p>
      <input type="text" value={template} aria-label="Шаблон имени" onChange={(e) => setTemplate(e.target.value)} />
      <div className="flex gap-1">
        <input type="number" value={start} aria-label="Старт нумерации" onChange={(e) => setStart(e.target.value)} />
        <input type="number" value={step} aria-label="Шаг нумерации" onChange={(e) => setStep(e.target.value)} />
      </div>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-rename-apply" onClick={applyTemplate}>
        Переименовать
      </button>
      <input type="text" value={find} aria-label="Найти в имени" placeholder="Найти" onChange={(e) => setFind(e.target.value)} />
      <input type="text" value={replace} aria-label="Заменить в имени" placeholder="Заменить" onChange={(e) => setReplace(e.target.value)} />
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
        <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
        Учитывать регистр
      </label>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-rename-replace" onClick={applyReplace}>
        Заменить в именах
      </button>
    </div>
  );
}
