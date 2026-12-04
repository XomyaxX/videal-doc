"use client";

/** Уникальные цвета выделения. Смена образца пишет тот же цвет во все вхождения. */
import { patchesForSelectionColor, selectionColors } from "@/lib/canvas-design/layout-system/selection-colors";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

export function SelectionColors({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  const rows = selectionColors(nodes);
  if (!rows.length) return null;
  const ro = api.readOnly;
  return (
    <div className="cv-sec" data-testid="selection-colors">
      <div className="cv-sec-h">
        <span>Цвета выделения</span>
      </div>
      {rows.map((row, i) => (
        <div key={row.color} className="mb-1 flex items-center gap-2" data-testid="selection-color-row">
          <input
            type="color"
            aria-label={`Цвет выделения ${row.color}`}
            data-testid={`selection-color-${i}`}
            className="cv-swatch shrink-0 cursor-pointer p-0"
            value={row.color}
            disabled={ro}
            onChange={(e) => {
              if (ro) return;
              const patches = patchesForSelectionColor(nodes, row.color, e.target.value);
              if (Object.keys(patches).length) api.onPatchMany(patches);
            }}
          />
          <span className="text-[length:var(--cv-fs-12)]">{row.color}</span>
          <span className="text-[length:var(--cv-fs-11)] text-muted">×{row.count}</span>
        </div>
      ))}
    </div>
  );
}
