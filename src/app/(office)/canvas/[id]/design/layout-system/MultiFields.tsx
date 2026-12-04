"use client";

/** Общие поля нескольких выделенных объектов. Разные числа — «Смешанно», scrub сдвигает каждое. */
import { Link, Unlink } from "lucide-react";
import { MIXED_LABEL, multiView, patchesForCommon, primaryStroke, round2, supportsStroke, type ColorState, type CommonKey, type NumState } from "@/lib/canvas-design/layout-system/mixed";
import type { NodeData } from "@/lib/canvas-ydoc";
import { NumberField } from "../NumberField";
import { AppearanceBar } from "./AppearanceBar";
import type { LayoutApi } from "./api";

function listed(nodes: NodeData[], key: CommonKey) {
  return nodes.filter((n) => {
    if (n.locked || n.type === "page") return false;
    if ((key === "w" || key === "h") && n.type === "group") return false;
    if (key === "strokeWidth" && !supportsStroke(n)) return false;
    return true;
  });
}

function shown(n: NodeData, key: CommonKey) {
  if (key === "x") return round2(n.x);
  if (key === "y") return round2(n.y);
  if (key === "w") return round2(n.w);
  if (key === "h") return round2(n.h);
  if (key === "rotation") return round2(n.rotation || 0);
  if (key === "opacity") return round2((n.opacity ?? 1) * 100);
  if (key === "strokeWidth") return round2(primaryStroke(n)?.width ?? 0);
  return 0;
}

function MixedNum({
  nodes,
  field,
  label,
  state,
  disabled,
  min,
  max,
  suffix,
  testId,
  onCommit,
  onMany,
}: {
  nodes: NodeData[];
  field: CommonKey;
  label: string;
  state: NumState;
  disabled?: boolean;
  min?: number;
  max?: number;
  suffix?: string;
  testId: string;
  onCommit: (v: number) => void;
  onMany: (patches: Record<string, Partial<NodeData>>) => void;
}) {
  const list = listed(nodes, field);
  const bases = list.map((n) => shown(n, field));
  return (
    <NumberField
      label={label}
      testId={testId}
      value={state.value}
      mixed={state.mixed}
      bases={bases}
      min={min}
      max={max}
      suffix={suffix}
      disabled={disabled}
      onChange={onCommit}
      onBases={(vals) => {
        const patches: Record<string, Partial<NodeData>> = {};
        list.forEach((n, i) => {
          const raw = field === "opacity" ? vals[i] / 100 : vals[i];
          Object.assign(patches, patchesForCommon([n], field, raw));
        });
        if (Object.keys(patches).length) onMany(patches);
      }}
    />
  );
}

function MixedColor({ state, disabled, label, testId, onCommit }: { state: ColorState; disabled?: boolean; label: string; testId: string; onCommit: (v: string) => void }) {
  const shown = !state.mixed && state.value && /^#[0-9A-F]{6}$/.test(state.value) ? state.value : "#808080";
  return (
    <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)] text-muted">
      <input
        type="color"
        aria-label={label}
        data-testid={testId}
        className="cv-swatch shrink-0 cursor-pointer p-0"
        value={shown}
        disabled={disabled}
        onChange={(e) => onCommit(e.target.value.toUpperCase())}
      />
      <span>{state.mixed ? MIXED_LABEL : (state.value ?? "Нет")}</span>
    </label>
  );
}

function MultiLock({ nodes, onPatchMany }: { nodes: NodeData[]; onPatchMany: LayoutApi["onPatchMany"] }) {
  const sizable = nodes.filter((n) => !n.locked && n.type !== "group" && n.type !== "page");
  if (!sizable.length) return null;
  const on = sizable.filter((n) => n.lockRatio === true).length;
  const all = on === sizable.length;
  const title = all ? "Пропорции связаны" : on > 0 ? "Пропорции: смешанно" : "Связать пропорции W и H";
  return (
    <button
      type="button"
      className={`vd-canvas-btn mt-1${all ? " vd-canvas-btn-on" : ""}`}
      title={title}
      aria-label={title}
      aria-pressed={all}
      data-testid="multi-size-lock"
      onClick={() => {
        const patches: Record<string, Partial<NodeData>> = {};
        for (const n of sizable) patches[n.id] = { lockRatio: !all };
        onPatchMany(patches);
      }}
    >
      {all ? <Link className="h-3.5 w-3.5" /> : <Unlink className="h-3.5 w-3.5" />}
      <span>{all ? "Пропорции" : on > 0 ? "Смешанно" : "Пропорции"}</span>
    </button>
  );
}

export function MultiFields({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  const view = multiView(nodes);
  const ro = api.readOnly;
  const apply = (key: CommonKey, value: number | string) => {
    if (ro) return;
    const patches = patchesForCommon(nodes, key, key === "opacity" ? Number(value) / 100 : value);
    if (Object.keys(patches).length) api.onPatchMany(patches);
  };
  if (!view.count) return null;
  return (
    <div className="cv-sec" data-testid="inspector-multi">
      <div className="cv-sec-h">
        <span>Общие свойства</span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <MixedNum nodes={nodes} field="x" label="X" testId="multi-x" state={view.x} disabled={ro} onCommit={(v) => apply("x", v)} onMany={api.onPatchMany} />
        <MixedNum nodes={nodes} field="y" label="Y" testId="multi-y" state={view.y} disabled={ro} onCommit={(v) => apply("y", v)} onMany={api.onPatchMany} />
        <MixedNum nodes={nodes} field="w" label="W" testId="multi-w" state={view.w} min={1} disabled={ro || !view.canSize} onCommit={(v) => apply("w", v)} onMany={api.onPatchMany} />
        <MixedNum nodes={nodes} field="h" label="H" testId="multi-h" state={view.h} min={0} disabled={ro || !view.canSize} onCommit={(v) => apply("h", v)} onMany={api.onPatchMany} />
        <MixedNum nodes={nodes} field="rotation" label="∠" testId="multi-rot" state={view.rotation} min={-360} max={360} suffix="°" disabled={ro} onCommit={(v) => apply("rotation", v)} onMany={api.onPatchMany} />
        <MixedNum nodes={nodes} field="opacity" label="%" testId="multi-opacity" state={view.opacity} min={0} max={100} disabled={ro} onCommit={(v) => apply("opacity", v)} onMany={api.onPatchMany} />
      </div>
      {ro || !view.canSize ? null : <MultiLock nodes={nodes} onPatchMany={api.onPatchMany} />}
      <AppearanceBar nodes={nodes} api={api} />
      {view.canFill ? (
        <div className="mt-2 flex items-center gap-2">
          <span className="cv-field-l w-14 shrink-0">Заливка</span>
          <MixedColor state={view.fill} disabled={ro} label="Общая заливка" testId="multi-fill" onCommit={(v) => apply("fill", v)} />
        </div>
      ) : null}
      {view.canStroke ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="cv-field-l w-14 shrink-0">Обводка</span>
          <MixedColor state={view.strokeColor} disabled={ro} label="Цвет обводки" testId="multi-stroke" onCommit={(v) => apply("strokeColor", v)} />
          <span className="w-16">
            <MixedNum nodes={nodes} field="strokeWidth" label="px" testId="multi-stroke-w" state={view.strokeWidth} min={0} max={500} disabled={ro} onCommit={(v) => apply("strokeWidth", v)} onMany={api.onPatchMany} />
          </span>
        </div>
      ) : null}
    </div>
  );
}
