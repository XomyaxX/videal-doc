"use client";

/** Меню масштаба в шапке. Хоткеи Shift+0/1/2 и Ctrl± остаются в редакторе. */
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { parseZoomPercent, zoomLabel } from "@/lib/canvas-design/view-proto/zoom-menu";
import { useDesignField } from "./useDesignField";
import "./zoom-menu.css";

export function ZoomMenu({
  scale,
  canFit,
  canFitSelection,
  onZoom100,
  onFit,
  onSelection,
  onScale,
}: {
  scale: number;
  canFit: boolean;
  canFitSelection: boolean;
  onZoom100: () => void;
  onFit: () => void;
  onSelection: () => void;
  onScale: (scale: number) => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const field = useDesignField();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const label = zoomLabel(scale);
  const at100 = Math.round(scale * 100) === 100;

  const show = () => {
    setDraft(String(Math.round(scale * 100)));
    setOpen(true);
  };
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  const commit = () => {
    const next = parseZoomPercent(draft);
    if (next === null) return;
    run(() => onScale(next));
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <span className="cv-zoom" ref={box}>
      <button
        type="button"
        className="cv-btn cv-btn-ghost cv-btn-sm cv-num cv-zoom-btn"
        title="Масштаб: Shift+0 — 100%, Shift+1 — всё, Shift+2 — выделение, Ctrl±"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="zoom"
        onClick={() => (open ? setOpen(false) : show())}
      >
        {label}
        <ChevronDown />
      </button>
      {open ? (
        <div className="cv-pop cv-zoom-menu" role="menu" aria-label="Масштаб" data-testid="zoom-menu">
          <button type="button" role="menuitemcheckbox" aria-checked={at100} className="cv-menu-item" data-testid="zoom-100" onClick={() => run(onZoom100)}>
            <span className="cv-zoom-check">{at100 ? <Check /> : null}</span>
            <span>100%</span>
            <span className="cv-kbd">Shift+0</span>
          </button>
          <button type="button" role="menuitem" className="cv-menu-item" data-testid="zoom-fit" disabled={!canFit} onClick={() => run(onFit)}>
            <span className="cv-zoom-check" />
            <span>По содержимому</span>
            <span className="cv-kbd">Shift+1</span>
          </button>
          <button type="button" role="menuitem" className="cv-menu-item" data-testid="zoom-selection" disabled={!canFitSelection} onClick={() => run(onSelection)}>
            <span className="cv-zoom-check" />
            <span>По выделению</span>
            <span className="cv-kbd">Shift+2</span>
          </button>
          <div className="cv-zoom-hint" data-testid="zoom-lens-hint">
            Лупа: зажмите <span className="cv-kbd">Z</span> и кликните — приблизить, с Alt — отдалить, рамкой — в рамку
          </div>
          {field.dark ? (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={field.light}
              className="cv-menu-item"
              data-testid="field-light"
              data-auto={field.legacyActive ? "1" : undefined}
              title="В тёмной теме рисовать поле дизайна светлым (для старых документов с тёмными текстами). Страницы со своим фоном и экспорт не меняются."
              onClick={field.toggleLight}
            >
              <span className="cv-zoom-check">{field.light ? <Check /> : null}</span>
              <span>{field.legacyActive ? "Светлое поле (авто: в документе тёмные тексты)" : "Светлое поле"}</span>
            </button>
          ) : null}
          <label className="cv-zoom-field">
            Масштаб, %
            <input
              autoFocus
              value={draft}
              min={2}
              max={25600}
              step={1}
              inputMode="decimal"
              aria-label="Масштаб, %"
              data-testid="zoom-input"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                event.stopPropagation();
                commit();
              }}
            />
          </label>
        </div>
      ) : null}
    </span>
  );
}
