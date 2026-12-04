"use client";

/** Секция «Сетка» у одного фрейма. Зритель поля не меняет. */
import { newId, type NodeData } from "@/lib/canvas-ydoc";
import {
  defaultLayoutGrid,
  readLayoutGrids,
  type GridKind,
  type LayoutGrid,
} from "@/lib/canvas-design/view-proto/layout-grids";

const KINDS: { id: GridKind; label: string }[] = [
  { id: "columns", label: "Колонки" },
  { id: "rows", label: "Строки" },
  { id: "grid", label: "Сетка" },
];

export function LayoutGridSection({
  nodes,
  canEdit,
  onPatch,
}: {
  nodes: NodeData[];
  canEdit: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
}) {
  const frame = nodes.length === 1 && nodes[0].type === "frame" ? nodes[0] : null;
  if (!frame) return null;
  const grids = readLayoutGrids(frame.layoutGrids);
  if (!canEdit && !grids.length) return null;
  const write = (next: LayoutGrid[]) => {
    if (!canEdit) return;
    onPatch(frame.id, { layoutGrids: next });
  };
  const setRow = (id: string, patch: Partial<LayoutGrid>) => {
    write(readLayoutGrids(grids.map((g) => (g.id === id ? { ...g, ...patch } : g))));
  };

  return (
    <div className="cv-sec" data-testid="layout-grid-section">
      <div className="cv-sec-h">
        <span>Сетка</span>
        <span className="cv-kbd" title="Показать или скрыть сетки">Ctrl+Shift+4</span>
      </div>
      {grids.map((g) => (
        <div key={g.id} className="mb-1 flex flex-wrap items-center gap-1" data-testid="layout-grid-row">
          <select
            aria-label="Тип сетки"
            className="w-[6.2rem]"
            disabled={!canEdit}
            value={g.kind}
            onChange={(e) => setRow(g.id, { kind: e.target.value as GridKind })}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.label}</option>
            ))}
          </select>
          <input
            aria-label={g.kind === "grid" ? "Шаг" : "Количество"}
            title={g.kind === "grid" ? "Шаг, пиксели" : "Количество"}
            className="w-14"
            inputMode="numeric"
            disabled={!canEdit}
            value={String(g.count)}
            onChange={(e) => {
              const n = Number(e.target.value.replace(",", "."));
              if (Number.isFinite(n)) setRow(g.id, { count: n });
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
          {g.kind === "grid" ? null : (
            <input
              aria-label="Интервал"
              title="Интервал"
              className="w-14"
              inputMode="numeric"
              disabled={!canEdit}
              value={String(g.gutter)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(",", "."));
                if (Number.isFinite(n)) setRow(g.id, { gutter: n });
              }}
              onKeyDown={(e) => e.stopPropagation()}
            />
          )}
          <input
            aria-label="Поле"
            title="Поле"
            className="w-14"
            inputMode="numeric"
            disabled={!canEdit}
            value={String(g.margin)}
            onChange={(e) => {
              const n = Number(e.target.value.replace(",", "."));
              if (Number.isFinite(n)) setRow(g.id, { margin: n });
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <input
            type="color"
            aria-label="Цвет сетки"
            className="cv-swatch shrink-0 cursor-pointer p-0"
            disabled={!canEdit}
            value={g.color}
            onChange={(e) => setRow(g.id, { color: e.target.value })}
          />
          {canEdit ? (
            <button type="button" className="vd-canvas-btn" aria-label="Удалить сетку" onClick={() => write(grids.filter((x) => x.id !== g.id))}>
              ×
            </button>
          ) : null}
        </div>
      ))}
      {canEdit ? (
        <button
          type="button"
          className="vd-canvas-btn mb-1"
          data-testid="layout-grid-add"
          onClick={() => write([...grids, defaultLayoutGrid("columns", newId())])}
        >
          Добавить
        </button>
      ) : null}
    </div>
  );
}
