"use client";

/** Компонент, экземпляр, варианты. Кнопки только у редактора. */
import { addVariant, createComponent, createInstance, detachInstance, masterIdOf, resetOverrides, swapVariant, variantPeers } from "@/lib/canvas-design/layout-system/components";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

export function ComponentSection({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  if (api.readOnly || !nodes.length) return null;
  const one = nodes.length === 1 ? nodes[0] : null;
  const run = (res: { selected: string[] } | { error: string }) => {
    if ("error" in res) api.say(res.error);
    else api.setSelected(res.selected);
  };
  const goMaster = () => {
    const id = masterIdOf(one ?? undefined);
    if (!id) return;
    if (api.focusNode) api.focusNode(id);
    else api.setSelected([id]);
  };
  const peers = one && one.type === "instance" && typeof one.componentRef === "string" ? variantPeers(api.ix.byId, one.componentRef) : [];
  return (
    <div className="cv-sec" data-testid="inspector-component">
      <div className="cv-sec-h">
        <span>{one?.type === "component" ? "Компонент" : one?.type === "instance" ? "Экземпляр" : "Компонент"}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {one?.type === "instance" ? (
          <>
            <button type="button" className="vd-canvas-btn" title="Отвязать (Ctrl+Alt+B)" data-testid="component-detach" onClick={() => run(detachInstance(api.doc, one.id))}>
              Отвязать
            </button>
            <button type="button" className="vd-canvas-btn" data-testid="component-master" onClick={goMaster}>
              К мастеру
            </button>
            <button type="button" className="vd-canvas-btn" data-testid="component-reset" onClick={() => run(resetOverrides(api.doc, one.id))}>
              Сбросить
            </button>
          </>
        ) : (
          <>
            <button type="button" className="vd-canvas-btn" title="Создать компонент (Ctrl+Alt+K)" data-testid="component-create" onClick={() => run(createComponent(api.doc, nodes.map((n) => n.id)))}>
              Создать компонент
            </button>
            {one?.type === "component" ? (
              <span data-testid="inspector-variants" className="contents">
                <button type="button" className="vd-canvas-btn" data-testid="component-instance" onClick={() => run(createInstance(api.doc, one.id))}>
                  Экземпляр
                </button>
                <button type="button" className="vd-canvas-btn" data-testid="component-variant" onClick={() => run(addVariant(api.doc, one.id))}>
                  Вариант
                </button>
              </span>
            ) : null}
          </>
        )}
      </div>
      {one?.type === "instance" && peers.length > 1 ? (
        <label className="mt-1 flex items-center gap-1 text-[length:var(--cv-fs-11)]">
          Вариант
          <select aria-label="Вариант компонента" data-testid="component-variant-pick" className="rounded border border-line px-1 py-0.5" value={typeof one.componentRef === "string" ? one.componentRef : ""} onChange={(e) => run(swapVariant(api.doc, one.id, e.target.value))}>
            {peers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}
