"use client";

import { useState } from "react";
import type { TextStyle } from "@/lib/canvas-ydoc";
import { OT_FRACTIONS, OT_LIGATURES, OT_POSITION, isFeatureTag, normalizeLink } from "@/lib/canvas-design/fonts/details";
import { useFontCapabilities } from "./useFontCapabilities";

type Props = {
  canvasId: string;
  st: TextStyle;
  readOnly: boolean;
  onStyle: (patch: Partial<TextStyle>) => void;
};

const SS = Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, "0")}`);

const FIELD = "rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]";

/** Детали типографики. Фичи, подчёркивание и ссылка — на фрагмент; перенос, висячие знаки и оси — на слой. */
export function DetailsPanel({ canvasId, st, readOnly, onStyle }: Props) {
  const caps = useFontCapabilities(canvasId, st.fontFamily, st.fontWeight || 400, Boolean(st.italic), true);
  const cvs = caps.features.filter((tag) => isFeatureTag(tag) && /^cv\d\d$/.test(tag));
  const underlineOn = st.decoration === "underline";
  const savedLink = normalizeLink(st.link ?? "");

  const patchFeatures = (next: Record<string, boolean>) => onStyle({ features: { ...st.features, ...next } });

  const locked = readOnly || caps.loading || !caps.known;
  const lockedTitle = caps.loading ? "Смотрю файл шрифта…" : !caps.known ? "Файл шрифта не прочитан" : "Только просмотр";
  const otOff = (tag: string) => locked || !caps.features.includes(tag);
  const otTitle = (tag: string, label: string) => {
    if (caps.loading) return "Смотрю файл шрифта…";
    if (!caps.known) return "Файл шрифта не прочитан";
    if (!caps.features.includes(tag)) return "В этом шрифте нет";
    return label;
  };

  return (
    <div className="grid gap-1" data-testid="type-details-panel">
      <select
        data-testid="type-wrap"
        aria-label="Перенос"
        className={FIELD}
        disabled={readOnly}
        value={st.wrapMode ?? "auto"}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "auto" || v === "balance" || v === "pretty") onStyle({ wrapMode: v });
        }}
      >
        <option value="auto">Перенос: авто</option>
        <option value="balance">Перенос: баланс</option>
        <option value="pretty">Перенос: красиво</option>
      </select>
      <Check testId="type-hang-quotes" label="Висячие кавычки" checked={Boolean(st.hangingQuotes)} disabled={readOnly} onChange={(v) => onStyle({ hangingQuotes: v })} />
      <Check testId="type-hang-lists" label="Висячие маркеры" checked={Boolean(st.hangingLists)} disabled={readOnly} onChange={(v) => onStyle({ hangingLists: v })} />
      <Check testId="type-vtrim" label="Обрезать интерлиньяж" checked={Boolean(st.verticalTrim)} disabled={readOnly} onChange={(v) => onStyle({ verticalTrim: v })} />

      <p className="px-1 text-[length:var(--cv-fs-11)] text-muted">Подчёркивание</p>
      <select
        data-testid="type-underline-style"
        aria-label="Стиль подчёркивания"
        className={FIELD}
        disabled={readOnly || !underlineOn}
        title={underlineOn ? "Стиль подчёркивания" : "Сначала включите подчёркивание"}
        value={st.underlineStyle ?? "solid"}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "solid" || v === "double" || v === "dotted" || v === "dashed" || v === "wavy") onStyle({ underlineStyle: v });
        }}
      >
        <option value="solid">Сплошная</option>
        <option value="double">Двойная</option>
        <option value="dotted">Точки</option>
        <option value="dashed">Пунктир</option>
        <option value="wavy">Волна</option>
      </select>
      <Num testId="type-underline-thickness" label="Толщина линии" value={st.underlineThickness ?? 0} disabled={readOnly || !underlineOn} onChange={(v) => onStyle({ underlineThickness: Math.max(0, Math.min(50, v)) })} />
      <Num testId="type-underline-offset" label="Сдвиг линии" value={st.underlineOffset ?? 0} disabled={readOnly || !underlineOn} onChange={(v) => onStyle({ underlineOffset: Math.max(-50, Math.min(50, v)) })} />
      <Check
        testId="type-underline-skip"
        label="Обходить выносные"
        checked={Boolean(st.underlineSkipInk)}
        disabled={readOnly || !underlineOn}
        onChange={(v) => onStyle({ underlineSkipInk: v })}
      />
      <label className="flex items-center gap-1 px-1 text-[length:var(--cv-fs-11)] text-muted">
        <span className="shrink-0">Цвет линии</span>
        <input
          type="color"
          data-testid="type-underline-color"
          aria-label="Цвет линии"
          className="cv-swatch shrink-0 cursor-pointer p-0"
          disabled={readOnly || !underlineOn}
          value={/^#[0-9a-f]{6}$/i.test(st.underlineColor ?? "") ? (st.underlineColor as string) : /^#[0-9a-f]{6}$/i.test(st.color) ? st.color : "#000000"}
          onChange={(e) => onStyle({ underlineColor: e.target.value.toUpperCase() })}
        />
      </label>

      <LinkField st={st} readOnly={readOnly} saved={savedLink} onStyle={onStyle} />

      <p className="px-1 text-[length:var(--cv-fs-11)] text-muted">{caps.loading ? "Смотрю файл шрифта…" : caps.known ? "OpenType" : "Файл шрифта не прочитан"}</p>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Лигатуры">
        {OT_LIGATURES.map(([tag, label]) => (
          <Ot key={tag} tag={tag} label={label} on={Boolean(st.features?.[tag])} disabled={otOff(tag)} title={otTitle(tag, label)} onClick={() => patchFeatures({ [tag]: !st.features?.[tag] })} />
        ))}
      </div>
      <FigRadios
        name={`fig-${canvasId}`}
        legend="Цифры"
        value={st.features?.lnum ? "lnum" : st.features?.onum ? "onum" : ""}
        options={[
          ["", "Как в шрифте"],
          ["lnum", "Современные"],
          ["onum", "Старостильные"],
        ]}
        locked={locked}
        lockedTitle={lockedTitle}
        off={otOff}
        title={otTitle}
        onPick={(v) => patchFeatures(v === "lnum" ? { lnum: true, onum: false } : v === "onum" ? { onum: true, lnum: false } : { lnum: false, onum: false })}
      />
      <FigRadios
        name={`space-${canvasId}`}
        legend="Ширина цифр"
        value={st.features?.pnum ? "pnum" : st.features?.tnum ? "tnum" : ""}
        options={[
          ["", "Как в шрифте"],
          ["pnum", "Пропорциональные"],
          ["tnum", "Табличные"],
        ]}
        locked={locked}
        lockedTitle={lockedTitle}
        off={otOff}
        title={otTitle}
        onPick={(v) => patchFeatures(v === "pnum" ? { pnum: true, tnum: false } : v === "tnum" ? { tnum: true, pnum: false } : { pnum: false, tnum: false })}
      />
      <Ot tag="zero" label="Перечёркнутый ноль" on={Boolean(st.features?.zero)} disabled={otOff("zero")} title={otTitle("zero", "Перечёркнутый ноль")} onClick={() => patchFeatures({ zero: !st.features?.zero })} />
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Дроби">
        {OT_FRACTIONS.map(([tag, label]) => (
          <Ot key={tag} tag={tag} label={label} on={Boolean(st.features?.[tag])} disabled={otOff(tag)} title={otTitle(tag, label)} onClick={() => patchFeatures({ [tag]: !st.features?.[tag] })} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Индексы">
        {OT_POSITION.map(([tag, label]) => (
          <Ot key={tag} tag={tag} label={label} on={Boolean(st.features?.[tag])} disabled={otOff(tag)} title={otTitle(tag, label)} onClick={() => patchFeatures({ [tag]: !st.features?.[tag] })} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Стилистические наборы">
        {SS.map((tag) => (
          <Ot key={tag} tag={tag} label={tag} on={Boolean(st.features?.[tag])} disabled={otOff(tag)} title={otTitle(tag, tag)} onClick={() => patchFeatures({ [tag]: !st.features?.[tag] })} />
        ))}
      </div>
      {cvs.length ? (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Варианты знаков">
          {cvs.map((tag) => (
            <Ot key={tag} tag={tag} label={tag} on={Boolean(st.features?.[tag])} disabled={otOff(tag)} title={otTitle(tag, tag)} onClick={() => patchFeatures({ [tag]: !st.features?.[tag] })} />
          ))}
        </div>
      ) : null}
      {caps.axes.map((axis) => (
        <label key={axis.tag} className="grid gap-0.5 px-1 text-[length:var(--cv-fs-11)] text-muted">
          <span>
            {axis.name} ({axis.tag})
          </span>
          <input
            type="range"
            data-testid={`type-axis-${axis.tag}`}
            aria-label={axis.name}
            min={axis.min}
            max={axis.max}
            step={axis.max - axis.min > 20 ? 1 : 0.01}
            disabled={readOnly}
            value={st.variation?.[axis.tag] ?? axis.default}
            onChange={(e) => onStyle({ variation: { ...st.variation, [axis.tag]: Number(e.target.value) } })}
          />
        </label>
      ))}
    </div>
  );
}

function Ot({ tag, label, on, disabled, title, onClick }: { tag: string; label: string; on: boolean; disabled: boolean; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-testid={`type-ot-${tag}`}
      aria-label={label}
      aria-pressed={on}
      title={title}
      disabled={disabled}
      className={`vd-canvas-btn px-1.5 py-0 text-[length:var(--cv-fs-11)] ${on ? "vd-canvas-btn-on" : ""}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function FigRadios({
  name,
  legend,
  value,
  options,
  locked,
  lockedTitle,
  off,
  title,
  onPick,
}: {
  name: string;
  legend: string;
  value: string;
  options: [string, string][];
  locked: boolean;
  lockedTitle: string;
  off: (tag: string) => boolean;
  title: (tag: string, label: string) => string;
  onPick: (value: string) => void;
}) {
  return (
    <fieldset className="grid gap-0.5 px-1">
      <legend className="text-[length:var(--cv-fs-11)] text-muted">{legend}</legend>
      {options.map(([tag, label]) => {
        const disabled = tag ? off(tag) : locked;
        const hint = tag ? title(tag, label) : locked ? lockedTitle : label;
        return (
          <label key={tag || "default"} className="flex items-center gap-1 text-[length:var(--cv-fs-11)] text-muted" title={hint}>
            <input type="radio" name={name} data-testid={tag ? `type-ot-${tag}` : undefined} checked={value === tag} disabled={disabled} onChange={() => onPick(tag)} />
            {label}
          </label>
        );
      })}
    </fieldset>
  );
}

function Check({ testId, label, checked, disabled, onChange }: { testId: string; label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-1 px-1 text-[length:var(--cv-fs-11)] text-muted">
      <input type="checkbox" data-testid={testId} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Num({ testId, label, value, disabled, onChange }: { testId: string; label: string; value: number; disabled?: boolean; onChange: (v: number) => void }) {
  const shown = String(value);
  const [text, setText] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (prev !== shown) {
    setPrev(shown);
    setText(shown);
  }
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n)) return setText(shown);
    onChange(n);
  };
  return (
    <label className="flex items-center gap-1 px-1 text-[length:var(--cv-fs-11)] text-muted">
      <span className="shrink-0">{label}</span>
      <input
        data-testid={testId}
        aria-label={label}
        className="w-full min-w-0 bg-transparent text-[length:var(--cv-fs-12)] outline-none"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function LinkField({ st, readOnly, saved, onStyle }: { st: TextStyle; readOnly: boolean; saved: string | null; onStyle: (patch: Partial<TextStyle>) => void }) {
  const shown = st.link ?? "";
  const [text, setText] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (prev !== shown) {
    setPrev(shown);
    setText(shown);
  }
  const commit = () => {
    const raw = text.trim();
    if (!raw) {
      onStyle({ link: "" });
      return;
    }
    const link = normalizeLink(raw);
    if (!link) {
      setText(shown);
      return;
    }
    onStyle({ link });
  };
  return (
    <div className="flex items-center gap-1 px-1">
      <label className="flex min-w-0 flex-1 items-center gap-1 text-[length:var(--cv-fs-11)] text-muted">
        <span className="shrink-0">Ссылка</span>
        <input
          data-testid="type-link"
          aria-label="Ссылка"
          className="w-full min-w-0 bg-transparent text-[length:var(--cv-fs-12)] outline-none"
          value={text}
          disabled={readOnly}
          placeholder="https://"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </label>
      <button
        type="button"
        className="vd-canvas-btn px-1.5 py-0 text-[length:var(--cv-fs-11)]"
        disabled={!saved}
        onClick={() => {
          if (saved) window.open(saved, "_blank", "noopener,noreferrer");
        }}
      >
        Открыть
      </button>
    </div>
  );
}
