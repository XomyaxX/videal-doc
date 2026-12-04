"use client";

/** Фон текущей страницы, когда ничего не выделено. Пустая заливка — поле темы (--cv-design-field): светлое, в тёмной теме тёмное (п.54). */
import type { NodeData } from "@/lib/canvas-ydoc";
import { useDesignField } from "../view-proto/useDesignField";
import { pageBackgroundClear, pageBackgroundColor, pageBackgroundPatch } from "@/lib/canvas-design/layout-system/page-background";

export function PageBackground({
  page,
  readOnly,
  onPatch,
}: {
  page: NodeData | undefined;
  readOnly: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
}) {
  const field = useDesignField();
  if (!page || page.type !== "page") return null;
  const stored = pageBackgroundColor(page);
  return (
    <div className="mt-2 flex items-center gap-2" data-testid="page-bg">
      <input
        type="color"
        aria-label="Фон страницы"
        className="cv-swatch shrink-0 cursor-pointer p-0"
        data-testid="page-bg-color"
        value={stored ?? field.bg}
        disabled={readOnly}
        onChange={(e) => {
          const patch = pageBackgroundPatch(e.target.value);
          if (patch) onPatch(page.id, patch);
        }}
      />
      <span className="text-[length:var(--cv-fs-12)]">{stored ? `${page.name} ${stored}` : `${page.name}: по умолчанию: поле темы (в тёмной теме тёмное)`}</span>
      {stored && !readOnly ? (
        <button type="button" className="vd-canvas-btn" data-testid="page-bg-reset" onClick={() => onPatch(page.id, pageBackgroundClear())}>
          Сбросить
        </button>
      ) : null}
    </div>
  );
}
