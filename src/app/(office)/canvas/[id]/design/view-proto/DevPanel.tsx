"use client";

/** Панель разработки: размеры выделения и секции с отметкой. Зритель отметку не меняет. */
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";
import { devInspect, devReadyPatch, devReadySections, readDevReady } from "@/lib/canvas-design/view-proto/editor-mode";

export function DevPanel({
  ix,
  pageId,
  nodes,
  canEdit,
  onPatch,
  onSelect,
}: {
  ix: NodeIndex;
  pageId: string;
  nodes: NodeData[];
  canEdit: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
  onSelect: (id: string) => void;
}) {
  const one = nodes.length === 1 ? nodes[0] : null;
  const lines = one ? devInspect(one) : [];
  const ready = devReadySections(Object.values(ix.byId), pageId);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="dev-panel" onKeyDown={(event) => event.stopPropagation()}>
      <div className="cv-tabs" role="tablist" aria-label="Разработка">
        <span className="cv-tab" aria-selected="true">Разработка</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="cv-sec">
          <div className="cv-sec-h">
            <span>Выделение</span>
          </div>
          {nodes.length > 1 ? (
            <p className="text-[length:var(--cv-fs-11)] text-muted">Выделено {nodes.length}. Для размеров выберите один объект.</p>
          ) : lines.length ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[length:var(--cv-fs-12)]">
              {lines.map((line) => (
                <div key={line.id} className="contents">
                  <dt className="text-muted">{line.label}</dt>
                  <dd data-testid={`dev-line-${line.id}`}>{line.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-[length:var(--cv-fs-11)] text-muted">Ничего не выделено.</p>
          )}
          {one?.type === "section" ? (
            <label className="mt-2 flex items-center gap-2 text-[length:var(--cv-fs-12)]">
              <input
                type="checkbox"
                data-testid="dev-ready"
                checked={readDevReady(one)}
                disabled={!canEdit}
                onChange={(event) => onPatch(one.id, devReadyPatch(event.target.checked))}
                onKeyDown={(event) => event.stopPropagation()}
              />
              Готово к разработке
            </label>
          ) : null}
        </div>
        <div className="cv-sec">
          <div className="cv-sec-h">
            <span>Секции к разработке</span>
          </div>
          {ready.length ? (
            <ul className="grid gap-1">
              {ready.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="w-full text-left text-[length:var(--cv-fs-12)]"
                    data-testid={`dev-section-${item.id}`}
                    onClick={() => onSelect(item.id)}
                  >
                    {item.name}
                    <span className="text-muted"> {item.w}×{item.h}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[length:var(--cv-fs-11)] text-muted">Нет секций с отметкой. Отметьте секцию «Готово к разработке».</p>
          )}
        </div>
      </div>
    </div>
  );
}
