"use client";

/** Секция Auto Layout (Shift+A): направление, зазор, поля, выравнивание, hug/fill/fixed, absolute. */
import { patchChildSizing, patchLayout, toggleAutoLayout } from "@/lib/canvas-design/layout-system/auto-doc";
import { readLayout, type CrossAlign, type MainAlign, type Sizing } from "@/lib/canvas-design/layout-system/layout";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";
import { NumInput } from "./NumInput";

const MAIN: { v: MainAlign; label: string }[] = [
  { v: "start", label: "Начало" },
  { v: "center", label: "Центр" },
  { v: "end", label: "Конец" },
  { v: "space-between", label: "Промежуток" },
];
const CROSS: { v: CrossAlign; label: string }[] = [
  { v: "start", label: "Начало" },
  { v: "center", label: "Центр" },
  { v: "end", label: "Конец" },
  { v: "stretch", label: "Растянуть" },
  { v: "baseline", label: "Базовая линия" },
];
const SIZES: { v: Sizing; label: string }[] = [
  { v: "fixed", label: "Фикс." },
  { v: "hug", label: "По содержимому" },
  { v: "fill", label: "Заполнить" },
];

function childBits(n: NodeData) {
  const raw = n.layout;
  const sizing = raw && typeof raw === "object" ? (raw as { sizing?: { h?: Sizing; v?: Sizing }; absolute?: boolean }).sizing : undefined;
  const absolute = Boolean(raw && typeof raw === "object" && (raw as { absolute?: boolean }).absolute);
  return { h: sizing?.h ?? "fixed", v: sizing?.v ?? "fixed", absolute };
}

function ChildSize({
  axis,
  label,
  aria,
  nodes,
  onPick,
}: {
  axis: "h" | "v";
  label: string;
  aria: string;
  nodes: NodeData[];
  onPick: (v: Sizing) => void;
}) {
  const values = nodes.map((n) => childBits(n)[axis]);
  const mixed = values.some((v) => v !== values[0]);
  return (
    <label className="text-[length:var(--cv-fs-11)]">
      {label}
      <select
        aria-label={aria}
        className="w-full"
        value={mixed ? "" : values[0]}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "fixed" || v === "hug" || v === "fill") onPick(v);
        }}
      >
        {mixed ? <option value="">Смешанно</option> : null}
        {SIZES.map((o) => (
          <option key={o.v} value={o.v}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LayoutSection({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  if (api.readOnly || !nodes.length) return null;
  const one = nodes.length === 1 ? nodes[0] : null;
  const spec = one ? readLayout(one.layout) : null;
  const parent = nodes[0]?.parentId ? api.ix.byId[nodes[0].parentId] : null;
  const parentLayout = parent ? readLayout(parent.layout) : null;
  const sameParent = nodes.every((n) => n.parentId === nodes[0].parentId);
  const runToggle = () => {
    const res = toggleAutoLayout(api.doc, nodes.map((n) => n.id));
    if ("error" in res) api.say(res.error);
    else api.setSelected(res.selected);
  };
  const setSpec = (patch: Parameters<typeof patchLayout>[1]) => {
    if (!one) return;
    api.onPatchMany({ [one.id]: { layout: patchLayout(one.layout, patch) } });
  };
  return (
    <div className="cv-sec" data-testid="inspector-layout">
      <div className="cv-sec-h">
        <span>Авто-раскладка</span>
        <button type="button" className={`vd-canvas-btn ${spec ? "vd-canvas-btn-on" : ""}`} title="Авто-раскладка (Shift+A)" data-testid="layout-toggle" onClick={runToggle}>
          Shift+A
        </button>
      </div>
      {spec && one ? (
        <div className="grid gap-1">
          <div className="flex flex-wrap gap-1">
            <button type="button" className={`vd-canvas-btn ${spec.mode === "horizontal" && !spec.wrap ? "vd-canvas-btn-on" : ""}`} onClick={() => setSpec({ mode: "horizontal", wrap: false })}>
              В ряд
            </button>
            <button type="button" className={`vd-canvas-btn ${spec.mode === "vertical" && !spec.wrap ? "vd-canvas-btn-on" : ""}`} onClick={() => setSpec({ mode: "vertical", wrap: false })}>
              В столбец
            </button>
            <button type="button" className={`vd-canvas-btn ${spec.wrap ? "vd-canvas-btn-on" : ""}`} onClick={() => setSpec({ wrap: !spec.wrap })}>
              Перенос
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            <NumInput label="Зазор" wideLabel title="Зазор между элементами" value={spec.gap} min={0} max={2000} testId="layout-gap" onChange={(v) => setSpec({ gap: v })} />
            <span />
            {/* QA P2-10: раньше все четыре подписаны «С» — теперь стрелка стороны и полное имя в подсказке */}
            {(["сверху", "справа", "снизу", "слева"] as const).map((label, i) => (
              <NumInput
                key={label}
                label={["↑", "→", "↓", "←"][i]}
                title={`Отступ ${label}`}
                value={spec.padding[i]}
                min={0}
                max={2000}
                testId={`layout-pad-${i}`}
                onChange={(v) => {
                  const padding = [...spec.padding] as [number, number, number, number];
                  padding[i] = v;
                  setSpec({ padding });
                }}
              />
            ))}
          </div>
          <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
            Главная
            <select aria-label="Выравнивание по главной оси" className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]" value={spec.align.main} onChange={(e) => setSpec({ align: { main: e.target.value as MainAlign, cross: spec.align.cross } })}>
              {MAIN.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
            Поперечная
            <select aria-label="Выравнивание по поперечной оси" className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]" value={spec.align.cross} onChange={(e) => setSpec({ align: { main: spec.align.main, cross: e.target.value as CrossAlign } })}>
              {CROSS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 gap-1">
            <label className="text-[length:var(--cv-fs-11)]">
              Ширина
              <select aria-label="Ширина рамки" className="w-full" value={spec.sizing.h} onChange={(e) => setSpec({ sizing: { h: e.target.value as Sizing, v: spec.sizing.v } })}>
                {SIZES.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[length:var(--cv-fs-11)]">
              Высота
              <select aria-label="Высота рамки" className="w-full" value={spec.sizing.v} onChange={(e) => setSpec({ sizing: { h: spec.sizing.h, v: e.target.value as Sizing } })}>
                {SIZES.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ) : (
        <p className="text-[length:var(--cv-fs-11)] text-muted">Shift+A — включить у фрейма или собрать выделение в ряд.</p>
      )}
      {parentLayout && sameParent ? (
        <div className="mt-2 grid gap-1" data-testid="layout-child">
          <div className="cv-field-l">В авто-раскладке родителя</div>
          <div className="grid grid-cols-2 gap-1">
            <ChildSize
              axis="h"
              label="Ширина"
              aria="Ширина в раскладке"
              nodes={nodes}
              onPick={(h) => {
                const patches: Record<string, Partial<NodeData>> = {};
                for (const n of nodes) patches[n.id] = { layout: patchChildSizing(n.layout, { h }) };
                api.onPatchMany(patches);
              }}
            />
            <ChildSize
              axis="v"
              label="Высота"
              aria="Высота в раскладке"
              nodes={nodes}
              onPick={(v) => {
                const patches: Record<string, Partial<NodeData>> = {};
                for (const n of nodes) patches[n.id] = { layout: patchChildSizing(n.layout, { v }) };
                api.onPatchMany(patches);
              }}
            />
          </div>
          <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
            <input
              type="checkbox"
              checked={nodes.every((n) => childBits(n).absolute)}
              onChange={(e) => {
                const patches: Record<string, Partial<NodeData>> = {};
                for (const n of nodes) patches[n.id] = { layout: patchChildSizing(n.layout, { absolute: e.target.checked }) };
                api.onPatchMany(patches);
              }}
            />
            Вне потока (absolute)
          </label>
        </div>
      ) : null}
    </div>
  );
}
