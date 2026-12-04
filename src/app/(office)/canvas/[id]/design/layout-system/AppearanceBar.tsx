"use client";

/** Глаз видимости и режим наложения рядом с прозрачностью. Зрителю блока нет. Углы не трогает. */
import { Eye, EyeOff } from "lucide-react";
import { appearancePatches, BLEND_MODES, nextVisible, readBlend, shownOf } from "@/lib/canvas-design/layout-system/appearance";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

export function AppearanceBar({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  if (api.readOnly || !nodes.length) return null;
  const editable = nodes.filter((n) => !n.locked && n.type !== "page");
  if (!editable.length) return null;
  const blends = editable.map((n) => readBlend(n.blendMode));
  const mixed = blends.some((b) => b !== blends[0]);
  const allShown = editable.every(shownOf);
  const someHidden = editable.some((n) => !shownOf(n));
  const eyeTitle = allShown ? "Скрыть" : someHidden && !editable.every((n) => !shownOf(n)) ? "Видимость: смешанно" : "Показать";
  const write = (kind: "visible" | "blend", value: boolean | string) => {
    const patches = appearancePatches(nodes, kind, value);
    if (Object.keys(patches).length) api.onPatchMany(patches);
  };
  return (
    <div className="mt-1 flex items-center gap-1" data-testid="inspector-appearance">
      <span className="cv-field-l shrink-0">Оформление</span>
      <button
        type="button"
        className="cv-icon-btn"
        title={eyeTitle}
        aria-label={eyeTitle}
        aria-pressed={allShown}
        data-testid="appearance-visible"
        onClick={() => write("visible", nextVisible(editable))}
      >
        {allShown ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
      </button>
      <select
        className="ml-auto min-w-0 flex-1 rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
        aria-label="Режим наложения"
        data-testid="appearance-blend"
        value={mixed ? "" : blends[0]}
        onChange={(e) => {
          if (e.target.value) write("blend", e.target.value);
        }}
      >
        {mixed ? <option value="">Смешанно</option> : null}
        {BLEND_MODES.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  );
}
