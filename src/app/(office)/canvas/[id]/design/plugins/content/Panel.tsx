"use client";

import { useMemo, useState } from "react";
import { commitUpdate, type PluginContext } from "@/lib/canvas-design/plugins/api";
import {
  collectTextTargets,
  contentPatches,
  contentValue,
  type ContentKind,
  type ContentLang,
  type LoremSize,
} from "@/lib/canvas-design/plugins/content";

const LANGS: { id: ContentLang; label: string }[] = [
  { id: "ru", label: "Русский" },
  { id: "en", label: "English" },
];

const KINDS: { id: ContentKind; label: string }[] = [
  { id: "lorem", label: "Рыбный текст" },
  { id: "name", label: "Имена" },
  { id: "phone", label: "Телефоны" },
  { id: "address", label: "Адреса" },
  { id: "date", label: "Даты" },
  { id: "amount", label: "Суммы" },
];

const SIZES: { id: LoremSize; label: string }[] = [
  { id: "short", label: "Коротко" },
  { id: "sentence", label: "Предложение" },
  { id: "paragraph", label: "Абзац" },
];

function Choice<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`vd-canvas-btn ${value === opt.id ? "vd-canvas-btn-on" : ""}`}
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ContentPanel({ host }: { host: PluginContext }) {
  const [lang, setLang] = useState<ContentLang>("ru");
  const [kind, setKind] = useState<ContentKind>("lorem");
  const [size, setSize] = useState<LoremSize>("sentence");
  const targets = useMemo(() => collectTextTargets(host.ix, host.selected), [host.ix, host.selected]);
  const preview = contentValue(kind, lang, 0, size);

  const apply = () => {
    if (targets.ids.length === 0) {
      host.say(targets.skippedLocked > 0 ? "Текстовые слои заблокированы" : "Выделите текст или фрейм с текстом");
      return;
    }
    commitUpdate(host.doc, contentPatches(targets.ids, kind, lang, size), host.stopUndo);
    const locked = targets.skippedLocked > 0 ? `, пропущено заблокированных: ${targets.skippedLocked}` : "";
    host.say(`Заполнено слоёв: ${targets.ids.length}${locked}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <Choice value={lang} options={LANGS} onChange={setLang} />
      <Choice value={kind} options={KINDS} onChange={setKind} />
      {kind === "lorem" ? <Choice value={size} options={SIZES} onChange={setSize} /> : null}
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Пример: {preview}</p>
      <p className="cv-muted text-[length:var(--cv-fs-11)]">
        Слоёв к заполнению: {targets.ids.length}
        {targets.skippedLocked > 0 ? `, заблокировано: ${targets.skippedLocked}` : ""}
      </p>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-content-apply" onClick={apply}>
        Заполнить
      </button>
    </div>
  );
}
