"use client";

/** Список эффектов узла. Новый эффект добавляется плюсом в заголовке. */
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { appendEffect, readEffects, type Effect, type EffectType } from "@/lib/canvas-design/layout-system/effects";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";
import { NumInput } from "./NumInput";

const KINDS: EffectType[] = ["drop-shadow", "inner-shadow", "layer-blur", "background-blur"];

const TITLE: Record<EffectType, string> = {
  "drop-shadow": "Тень",
  "inner-shadow": "Внутренняя тень",
  "layer-blur": "Размытие слоя",
  "background-blur": "Размытие фона",
};

export function EffectsSection({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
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
  if (api.readOnly || !nodes.length) return null;
  const one = nodes.length === 1 ? nodes[0] : null;
  const list = one ? readEffects(one.effects) : [];
  const writeAll = (effects: Effect[]) => {
    if (!one) return;
    api.onPatchMany({ [one.id]: { effects } });
  };
  const add = (type: EffectType) => {
    const patches: Record<string, Partial<NodeData>> = {};
    for (const n of nodes) patches[n.id] = { effects: appendEffect(n.effects, type) };
    api.onPatchMany(patches);
    setOpen(false);
  };
  return (
    <div className="cv-sec" data-testid="inspector-effects">
      <div className="cv-sec-h">
        <span>Эффекты</span>
        <div className="cv-panel-icons" ref={root}>
          <button type="button" className="cv-icon-btn" title="Добавить эффект" aria-label="Добавить эффект" aria-expanded={open} data-testid="effect-add" onClick={() => setOpen((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
          </button>
          {open ? (
            <div className="cv-panel-more cv-fill-style-menu" role="menu" data-testid="effect-add-menu">
              {KINDS.map((type) => (
                <button key={type} type="button" className="vd-canvas-btn" role="menuitem" data-testid={`effect-add-${type}`} onClick={() => add(type)}>
                  {TITLE[type]}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {one
        ? list.map((e, i) => (
            <div key={`${e.type}-${i}`} className="mt-1 grid gap-1" data-testid={`effect-row-${i}`}>
              <div className="flex items-center gap-1">
                <span className="text-[length:var(--cv-fs-11)]">{TITLE[e.type]}</span>
                <button type="button" className="vd-canvas-btn ml-auto" onClick={() => writeAll(list.filter((_, j) => j !== i))}>
                  Убрать
                </button>
              </div>
              <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
                <input type="checkbox" checked={e.visible !== false} onChange={(ev) => writeAll(list.map((item, j) => (j === i ? { ...item, visible: ev.target.checked } : item)))} />
                Виден
                <input aria-label="Цвет эффекта" type="color" value={/^#[0-9a-f]{6}$/i.test(e.color) ? e.color : "#000000"} onChange={(ev) => writeAll(list.map((item, j) => (j === i ? { ...item, color: ev.target.value } : item)))} />
              </label>
              <div className="grid grid-cols-2 gap-1">
                <NumInput label="X" value={e.x} testId={`effect-${i}-x`} onChange={(v) => writeAll(list.map((item, j) => (j === i ? { ...item, x: v } : item)))} />
                <NumInput label="Y" value={e.y} testId={`effect-${i}-y`} onChange={(v) => writeAll(list.map((item, j) => (j === i ? { ...item, y: v } : item)))} />
                <NumInput label="Бл" value={e.blur} min={0} testId={`effect-${i}-blur`} onChange={(v) => writeAll(list.map((item, j) => (j === i ? { ...item, blur: v } : item)))} />
                <NumInput label="Рз" value={e.spread} testId={`effect-${i}-spread`} onChange={(v) => writeAll(list.map((item, j) => (j === i ? { ...item, spread: v } : item)))} />
                <NumInput label="Пр" value={e.opacity ?? 1} min={0} max={1} testId={`effect-${i}-op`} onChange={(v) => writeAll(list.map((item, j) => (j === i ? { ...item, opacity: v } : item)))} />
              </div>
            </div>
          ))
        : <p className="text-[length:var(--cv-fs-11)] text-muted">Плюс добавляет эффект каждому выделенному.</p>}
    </div>
  );
}
