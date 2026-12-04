"use client";

/** Иконки заголовка: ведут в секции потока B. У текста — ссылка, варианты, компонент. Зрителю не показываются. */
import { useEffect, useRef, useState } from "react";
import { Columns3, Component, Ellipsis, LayoutGrid, Link2, SquareDashed } from "lucide-react";
import { headerJumps } from "@/lib/canvas-design/layout-system/panel-icons";

const ICONS = {
  "inspector-constraints": SquareDashed,
  "inspector-layout": Columns3,
  "inspector-styles": Link2,
  "inspector-variants": LayoutGrid,
  "inspector-component": Component,
} as const;

const MORE = [
  { id: "inspector-styles", label: "Стили" },
  { id: "inspector-effects", label: "Эффекты" },
];

export function revealSection(testId: string, fallback?: string) {
  const found = document.querySelector(`[data-testid="${testId}"]`) ?? (fallback ? document.querySelector(`[data-testid="${fallback}"]`) : null);
  if (!(found instanceof HTMLElement)) return;
  found.scrollIntoView({ block: "nearest" });
  found.setAttribute("data-flash", "1");
  window.setTimeout(() => found.removeAttribute("data-flash"), 900);
}

export function PanelIcons({ readOnly, type }: { readOnly?: boolean; type?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (readOnly) return null;
  return (
    <div className="cv-panel-icons" ref={root} data-testid="panel-icons">
      {headerJumps(type).map((j) => {
        const Icon = ICONS[j.id];
        return (
          <button
            key={j.id}
            type="button"
            className="cv-icon-btn"
            title={j.label}
            aria-label={j.label}
            data-testid={`panel-jump-${j.id}`}
            onClick={() => revealSection(j.id, j.fallback)}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
      <button type="button" className="cv-icon-btn" title="Ещё" aria-label="Ещё" aria-expanded={open} data-testid="panel-more" onClick={() => setOpen((v) => !v)}>
        <Ellipsis className="h-3.5 w-3.5" />
      </button>
      {open ? (
        <div className="cv-panel-more" role="menu">
          {MORE.map((m) => (
            <button
              key={m.id}
              type="button"
              className="vd-canvas-btn"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                revealSection(m.id);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
