"use client";

import { useState } from "react";
import { commitUpdate, type PluginContext } from "@/lib/canvas-design/plugins/api";
import { replaceTextPatches, type FindScope } from "@/lib/canvas-design/plugins/find";

const SCOPES: { id: FindScope; label: string }[] = [
  { id: "page", label: "Страница" },
  { id: "document", label: "Документ" },
];

export function FindPanel({ host }: { host: PluginContext }) {
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [scope, setScope] = useState<FindScope>("page");
  const [matchCase, setMatchCase] = useState(true);
  const [wholeWord, setWholeWord] = useState(false);
  const preview = replaceTextPatches(host.ix, scope, host.pageId, find, replace, { matchCase, wholeWord });

  const apply = () => {
    if (!find) {
      host.say("Введите, что искать");
      return;
    }
    if (scope === "page" && !host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    if (preview.layers === 0) {
      host.say(preview.skippedLocked > 0 ? "Совпадений нет, заблокированные пропущены" : "Совпадений нет");
      return;
    }
    commitUpdate(host.doc, preview.patches, host.stopUndo);
    const locked = preview.skippedLocked > 0 ? `, пропущено заблокированных: ${preview.skippedLocked}` : "";
    host.say(`Заменено вхождений: ${preview.occurrences}, слоёв: ${preview.layers}${locked}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Текст слоёв и стикеров. Имена слоёв не меняются.</p>
      <div className="flex flex-wrap gap-1">
        {SCOPES.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`vd-canvas-btn ${scope === opt.id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={scope === opt.id}
            onClick={() => setScope(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <input type="text" value={find} aria-label="Найти в тексте" placeholder="Найти" onChange={(e) => setFind(e.target.value)} />
      <input type="text" value={replace} aria-label="Заменить в тексте" placeholder="Заменить" onChange={(e) => setReplace(e.target.value)} />
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
        <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
        Учитывать регистр
      </label>
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
        <input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} />
        Слово целиком
      </label>
      <p className="cv-muted text-[length:var(--cv-fs-11)]">
        Вхождений: {preview.occurrences}, слоёв: {preview.layers}
        {preview.skippedLocked > 0 ? `, заблокировано: ${preview.skippedLocked}` : ""}
      </p>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-find-apply" onClick={apply}>
        Заменить
      </button>
    </div>
  );
}
