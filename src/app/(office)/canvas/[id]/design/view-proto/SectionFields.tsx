"use client";

/** Имя и цвет метки одной секции. Зритель видит поля, но они выключены. */
import { readDevReady } from "@/lib/canvas-design/view-proto/editor-mode";
import { SECTION_COLORS, sectionColorOf, sectionNamePatch } from "@/lib/canvas-design/view-proto/section-props";

export function SectionFields({
  name,
  color,
  ready,
  disabled,
  onName,
  onColor,
  onReady,
}: {
  name: string;
  color: unknown;
  ready: unknown;
  disabled?: boolean;
  onName: (name: string) => void;
  onColor: (color: string) => void;
  onReady: (on: boolean) => void;
}) {
  const shown = sectionColorOf({ sectionColor: color });
  return (
    <div className="mt-1 grid gap-1" data-testid="section-fields">
      <label className="grid gap-1 text-[length:var(--cv-fs-11)] text-muted">
        Имя
        <input
          aria-label="Имя секции"
          data-testid="section-name"
          className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)] text-[color:var(--cv-text)]"
          disabled={disabled}
          value={name}
          onChange={(event) => {
            const next = sectionNamePatch(event.target.value);
            if (next) onName(next);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        />
      </label>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Цвет метки">
        {SECTION_COLORS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-pressed={shown === item.color}
            data-testid={`section-color-${item.id}`}
            disabled={disabled}
            title={item.label}
            className="h-4 w-4 rounded border border-line"
            style={{ background: item.color, outline: shown === item.color ? "2px solid var(--cv-sel)" : undefined, outlineOffset: 1 }}
            onClick={() => onColor(item.color)}
          />
        ))}
      </div>
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)] text-[color:var(--cv-text)]">
        <input
          type="checkbox"
          data-testid="section-dev-ready"
          checked={readDevReady({ devReady: ready })}
          disabled={disabled}
          onChange={(event) => onReady(event.target.checked)}
          onKeyDown={(event) => event.stopPropagation()}
        />
        Готово к разработке
      </label>
    </div>
  );
}
