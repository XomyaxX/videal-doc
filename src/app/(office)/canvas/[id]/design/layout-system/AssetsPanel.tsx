"use client";

/** Список компонентов документа. Перетаскивание на холст создаёт экземпляр. */
import { COMPONENT_MIME, listComponents } from "@/lib/canvas-design/layout-system/components";
import type { NodeData } from "@/lib/canvas-ydoc";

export function AssetsPanel({ nodes, onCreate }: { nodes: Record<string, NodeData>; onCreate: (componentId: string) => void }) {
  const list = listComponents(nodes);
  return (
    <div className="flex flex-col gap-1 overflow-auto p-2" data-testid="assets-panel">
      <p className="text-[length:var(--cv-fs-11)] text-muted">Перетащите компонент на холст.</p>
      {list.length ? null : <p className="text-[length:var(--cv-fs-12)] text-muted">Компонентов пока нет. Выделите объект и нажмите Ctrl+Alt+K.</p>}
      {list.map((n) => (
        <div key={n.id} className="flex items-center gap-1" draggable onDragStart={(e) => { e.dataTransfer.setData(COMPONENT_MIME, n.id); e.dataTransfer.effectAllowed = "copy"; }}>
          <button type="button" className="vd-canvas-btn min-w-0 flex-1 truncate text-left" data-testid={`asset-${n.id}`} title="Создать экземпляр" onClick={() => onCreate(n.id)}>
            {n.name || "Компонент"}
          </button>
        </div>
      ))}
    </div>
  );
}
