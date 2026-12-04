"use client";

import { useState, useSyncExternalStore } from "react";
import type { NodeData, TextStyle } from "@/lib/canvas-ydoc";
import {
  SIZE_PRESETS,
  letterPercentToPx,
  letterPxToPercent,
  lineHeightMode,
  setLineHeightMode,
  type LineHeightMode,
} from "@/lib/canvas-design/fonts/metrics";
import { styleOverRange } from "@/lib/canvas-design/fonts/range";
import { getTextCaret, subscribeTextCaret, textCaretVersion } from "./caret";
import { DetailsPanel } from "./DetailsPanel";
import { FontFields } from "./FontFields";

type Props = {
  canvasId: string;
  node: NodeData;
  readOnly: boolean;
  onPatch: (patch: Partial<NodeData>) => void;
  onStyle: (patch: Partial<TextStyle>) => void;
};

export function TypePanel({ canvasId, node, readOnly, onPatch, onStyle }: Props) {
  const rev = useSyncExternalStore(subscribeTextCaret, textCaretVersion, () => 0);
  void rev;
  const caret = getTextCaret();
  const range = caret && caret.id === node.id ? { start: caret.start, end: caret.end } : null;
  const { style: st, mixed } = styleOverRange(node, range);
  const mode = (node.textAutoResize as string | undefined) ?? "width";
  const fixed = mode === "fixed";
  const [more, setMore] = useState(false);
  const mix = (key: string) => mixed.has(key);
  const fs = Math.max(1, st.fontSize || 24);

  return (
    <div
      className="grid gap-1"
      data-grok-e-type
      onMouseDown={(e) => {
        const el = e.target as HTMLElement;
        if (el.closest("input, textarea, select")) return;
        e.preventDefault();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <FontFields
        canvasId={canvasId}
        family={st.fontFamily}
        weight={st.fontWeight}
        italic={Boolean(st.italic)}
        disabled={readOnly}
        mixedFamily={mix("fontFamily")}
        mixedWeight={mix("fontWeight") || mix("italic")}
        onChange={onStyle}
      />
      <div className="grid grid-cols-2 gap-1">
        <NumField
          testId="insp-fontsize"
          label="Кегль"
          mixed={mix("fontSize")}
          value={st.fontSize}
          disabled={readOnly}
          onChange={(v) => onStyle({ fontSize: Math.max(1, Math.min(1000, v)) })}
        />
        <select
          data-testid="insp-fontsize-preset"
          aria-label="Пресет кегля"
          className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
          disabled={readOnly}
          value={mix("fontSize") || !SIZE_PRESETS.includes(st.fontSize) ? "" : String(st.fontSize)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v) onStyle({ fontSize: v });
          }}
        >
          <option value="">{mix("fontSize") ? "—" : "Кегль"}</option>
          {SIZE_PRESETS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <NumField
          testId="insp-lineheight"
          label="Интерлиньяж"
          mixed={mix("lineHeight") || mix("lineHeightUnit")}
          value={st.lineHeight === "auto" ? "Авто" : st.lineHeight}
          disabled={readOnly || lineHeightMode(st) === "auto"}
          onChange={(v) => onStyle(lineHeightMode(st) === "percent" ? { lineHeight: v, lineHeightUnit: "percent" } : { lineHeight: v, lineHeightUnit: "px" })}
        />
        <select
          data-testid="insp-lineheight-unit"
          aria-label="Единица интерлиньяжа"
          className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
          disabled={readOnly}
          value={mix("lineHeight") || mix("lineHeightUnit") ? "" : lineHeightMode(st)}
          onChange={(e) => {
            const next = e.target.value as LineHeightMode;
            if (next === "auto" || next === "px" || next === "percent") onStyle(setLineHeightMode(st, next));
          }}
        >
          {mix("lineHeight") || mix("lineHeightUnit") ? <option value="">—</option> : null}
          <option value="auto">Авто</option>
          <option value="px">px</option>
          <option value="percent">%</option>
        </select>
      </div>
      <NumField
        testId="insp-tracking"
        label="Трекинг %"
        mixed={mix("letterSpacing")}
        value={Math.round(letterPxToPercent(st.letterSpacing || 0, fs) * 10) / 10}
        disabled={readOnly}
        onChange={(v) => onStyle({ letterSpacing: letterPercentToPx(v, fs) })}
      />
      <div className="flex flex-wrap items-center gap-1">
        <Ico label="По левому краю" on={st.align === "left" && !mix("align")} disabled={readOnly} onClick={() => onStyle({ align: "left" })}>
          ⟸
        </Ico>
        <Ico label="По центру" on={st.align === "center" && !mix("align")} disabled={readOnly} onClick={() => onStyle({ align: "center" })}>
          ≡
        </Ico>
        <Ico label="По правому краю" on={st.align === "right" && !mix("align")} disabled={readOnly} onClick={() => onStyle({ align: "right" })}>
          ⟹
        </Ico>
        <Ico label="По ширине" on={st.align === "justify" && !mix("align")} disabled={readOnly} onClick={() => onStyle({ align: "justify" })}>
          ☰
        </Ico>
        <Ico label="Сверху" testId="insp-valign-top" on={fixed && (st.verticalAlign ?? "top") === "top"} disabled={readOnly || !fixed} onClick={() => onStyle({ verticalAlign: "top" })}>
          ↑
        </Ico>
        <Ico label="Посередине" testId="insp-valign-middle" on={fixed && st.verticalAlign === "middle"} disabled={readOnly || !fixed} onClick={() => onStyle({ verticalAlign: "middle" })}>
          ↕
        </Ico>
        <Ico label="Снизу" testId="insp-valign-bottom" on={fixed && st.verticalAlign === "bottom"} disabled={readOnly || !fixed} onClick={() => onStyle({ verticalAlign: "bottom" })}>
          ↓
        </Ico>
        <Ico label="Дополнительные настройки типографики" testId="type-settings" pressed={more} on={more} disabled={readOnly} onClick={() => setMore((v) => !v)}>
          ⋯
        </Ico>
      </div>
      <div className="flex items-center gap-1" role="group" aria-label="Размер блока">
        <Ico label="Автоширина" testId="text-resize-width" on={mode === "width"} disabled={readOnly} onClick={() => onPatch({ textAutoResize: "width" })}>
          ↔
        </Ico>
        <Ico label="Автовысота" testId="text-resize-height" on={mode === "height"} disabled={readOnly} onClick={() => onPatch({ textAutoResize: "height" })}>
          ↕
        </Ico>
        <Ico label="Фиксированный размер" testId="text-resize-fixed" on={mode === "fixed"} disabled={readOnly} onClick={() => onPatch({ textAutoResize: "fixed" })}>
          □
        </Ico>
        <input
          type="color"
          aria-label="Цвет текста"
          className="cv-swatch shrink-0 cursor-pointer p-0"
          value={/^#[0-9a-f]{6}$/i.test(st.color) ? st.color : "#000000"}
          disabled={readOnly}
          onChange={(e) => onStyle({ color: e.target.value.toUpperCase() })}
        />
      </div>
      {more ? (
        <>
          <Basics st={st} mixedCase={mix("textCase")} mixedDeco={mix("decoration")} readOnly={readOnly} onStyle={onStyle} />
          <DetailsPanel canvasId={canvasId} st={st} readOnly={readOnly} onStyle={onStyle} />
        </>
      ) : null}
    </div>
  );
}

function caseValue(st: TextStyle, mixedCase: boolean): string {
  if (mixedCase) return "";
  if (st.smallCaps) return "small-caps";
  if (st.textCase === "upper" || st.textCase === "lower" || st.textCase === "title") return st.textCase;
  return "none";
}

function Basics({
  st,
  mixedCase,
  mixedDeco,
  readOnly,
  onStyle,
}: {
  st: TextStyle;
  mixedCase: boolean;
  mixedDeco: boolean;
  readOnly: boolean;
  onStyle: (patch: Partial<TextStyle>) => void;
}) {
  const deco = mixedDeco ? "" : (st.decoration ?? "none");
  const list = st.listType ?? "none";
  const shownCase = caseValue(st, mixedCase);
  return (
    <div className="grid gap-1" data-testid="type-settings-panel">
      <select
        data-testid="type-case"
        aria-label="Регистр"
        className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
        disabled={readOnly}
        value={shownCase}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "small-caps") onStyle({ smallCaps: true, textCase: "none" });
          else if (v === "none" || v === "upper" || v === "lower" || v === "title") onStyle({ smallCaps: false, textCase: v });
        }}
      >
        {shownCase === "" ? <option value="">—</option> : null}
        <option value="none">Как написано</option>
        <option value="upper">ПРОПИСНЫЕ</option>
        <option value="lower">строчные</option>
        <option value="title">С заглавной</option>
        <option value="small-caps">Капитель</option>
      </select>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Оформление">
        <Ico label="Без подчёркивания" testId="type-deco-none" on={deco === "none"} disabled={readOnly} onClick={() => onStyle({ decoration: "none" })}>
          А
        </Ico>
        <Ico label="Подчёркивание" testId="type-deco-underline" on={deco === "underline"} disabled={readOnly} onClick={() => onStyle({ decoration: "underline" })}>
          А̲
        </Ico>
        <Ico label="Зачёркивание" testId="type-deco-strike" on={deco === "line-through"} disabled={readOnly} onClick={() => onStyle({ decoration: "line-through" })}>
          А̶
        </Ico>
      </div>
      <select
        data-testid="type-list"
        aria-label="Список"
        className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
        disabled={readOnly}
        value={list}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "none" || v === "bullet" || v === "numbered") onStyle({ listType: v });
        }}
      >
        <option value="none">Без списка</option>
        <option value="bullet">Маркеры</option>
        <option value="numbered">Нумерация</option>
      </select>
      <NumField
        testId="type-list-spacing"
        label="Интервал списка"
        value={st.listSpacing ?? 0}
        disabled={readOnly || list === "none"}
        onChange={(v) => onStyle({ listSpacing: Math.max(0, v) })}
      />
      <NumField
        testId="type-paragraph-spacing"
        label="Интервал абзаца"
        value={st.paragraphSpacing ?? 0}
        disabled={readOnly}
        onChange={(v) => onStyle({ paragraphSpacing: Math.max(0, v) })}
      />
      <NumField
        testId="type-paragraph-indent"
        label="Отступ абзаца"
        value={st.paragraphIndent ?? 0}
        disabled={readOnly}
        onChange={(v) => onStyle({ paragraphIndent: Math.max(0, v) })}
      />
      <label className="flex items-center gap-1 px-1 text-[length:var(--cv-fs-11)] text-muted">
        <input
          type="checkbox"
          data-testid="type-truncate"
          checked={Boolean(st.truncate)}
          disabled={readOnly}
          onChange={(e) => onStyle({ truncate: e.target.checked })}
        />
        Обрезать текст
      </label>
      <NumField
        testId="type-max-lines"
        label="Макс. строк"
        value={st.maxLines && st.maxLines > 0 ? st.maxLines : 0}
        disabled={readOnly || !st.truncate}
        onChange={(v) => onStyle({ maxLines: v > 0 ? Math.floor(v) : 0 })}
      />
    </div>
  );
}

function Ico({
  label,
  on,
  pressed,
  disabled,
  onClick,
  testId,
  children,
}: {
  label: string;
  on?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
  children: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      aria-pressed={pressed ?? on}
      title={label}
      disabled={disabled}
      className={`vd-canvas-btn px-1.5 py-0 text-[length:var(--cv-fs-11)] ${on ? "vd-canvas-btn-on" : ""}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function NumField({
  label,
  value,
  mixed,
  disabled,
  onChange,
  testId,
}: {
  label: string;
  value: number | string;
  mixed?: boolean;
  disabled?: boolean;
  onChange: (v: number) => void;
  testId?: string;
}) {
  const shown = mixed ? "—" : String(value);
  const [text, setText] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (prev !== shown) {
    setPrev(shown);
    setText(shown);
  }
  const commit = () => {
    if (text.trim() === "—" || text.trim() === "") return setText(shown);
    const n = Number(text.replace(",", ".").replace("%", ""));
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
