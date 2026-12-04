"use client";

/** Стили цвета, текста и эффектов и переменные светлой/тёмной темы. */
import { useState } from "react";
import { bindPatch, libraryFromDoc, newStyleId, primarySolid, writeLibrary, type DesignLibrary, type DesignStyle, type DesignVariable, type NodeBindings } from "@/lib/canvas-design/layout-system/styles";
import { textStylePayload } from "@/lib/canvas-design/layout-system/text-style";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";
import { VariableRow } from "./VariableRow";

function linked(n: NodeData): NodeBindings {
  const raw = n as NodeData & NodeBindings;
  return { colorStyleId: raw.colorStyleId, textStyleId: raw.textStyleId, effectStyleId: raw.effectStyleId, variables: raw.variables };
}

export function StylesSection({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  const [rev, setRev] = useState(0);
  if (api.readOnly || !nodes.length) return null;
  const lib = libraryFromDoc(api.doc);
  const one = nodes.length === 1 ? nodes[0] : null;
  const paint = one ? primarySolid(one) : "#D9D9D9";
  const commit = (next: DesignLibrary, ids?: Record<string, Partial<NodeData>>) => {
    if (ids && Object.keys(ids).length) api.onPatchMany(ids);
    writeLibrary(api.doc, next);
    setRev((n) => n + 1);
  };
  const addStyle = (style: DesignStyle, key: keyof NodeBindings) => {
    const ids: Record<string, Partial<NodeData>> = {};
    for (const n of nodes) ids[n.id] = bindPatch(n, { [key]: style.id });
    commit({ ...lib, styles: [...lib.styles, style] }, ids);
  };
  const applyKind = (kind: DesignStyle["kind"], id: string) => {
    const key = kind === "color" ? "colorStyleId" : kind === "text" ? "textStyleId" : "effectStyleId";
    const ids: Record<string, Partial<NodeData>> = {};
    for (const n of nodes) ids[n.id] = bindPatch(n, { [key]: id || undefined });
    commit(lib, ids);
  };
  return (
    <div className="cv-sec" data-testid="inspector-styles" data-rev={rev}>
      <div className="cv-sec-h">
        <span>Стили</span>
        <button type="button" className={`vd-canvas-btn ${lib.mode === "dark" ? "vd-canvas-btn-on" : ""}`} title="Режим переменных" data-testid="style-mode" onClick={() => commit({ ...lib, mode: lib.mode === "dark" ? "light" : "dark" })}>
          {lib.mode === "dark" ? "Тёмная" : "Светлая"}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="vd-canvas-btn" data-testid="style-color-new" onClick={() => addStyle({ id: newStyleId(), name: "Цвет", kind: "color", paint: { type: "solid", color: paint } }, "colorStyleId")}>
          Стиль заливки
        </button>
        {one && (one.type === "text" || one.type === "sticky") ? (
          <button type="button" className="vd-canvas-btn" data-testid="style-text-new" onClick={() => addStyle({ id: newStyleId(), name: "Текст", kind: "text", style: textStylePayload(one.style) }, "textStyleId")}>
            Стиль текста
          </button>
        ) : null}
        <button type="button" className="vd-canvas-btn" data-testid="style-effect-new" onClick={() => addStyle({ id: newStyleId(), name: "Эффект", kind: "effect", effects: [...(one?.effects ?? [])] }, "effectStyleId")}>
          Стиль эффектов
        </button>
      </div>
      <StylePick lib={lib} nodes={nodes} kind="color" label="Заливка" onApply={(id) => applyKind("color", id)} />
      <StylePick lib={lib} nodes={nodes} kind="text" label="Текст" onApply={(id) => applyKind("text", id)} />
      <StylePick lib={lib} nodes={nodes} kind="effect" label="Эффекты" onApply={(id) => applyKind("effect", id)} />
      {one && linked(one).colorStyleId ? (
        <div className="flex flex-wrap gap-1">
          <button type="button" className="vd-canvas-btn" data-testid="style-write" onClick={() => commit({ ...lib, styles: lib.styles.map((s) => (s.id === linked(one).colorStyleId && s.kind === "color" ? { ...s, paint: { type: "solid", color: primarySolid(one) } } : s)) })}>
            Записать в стиль
          </button>
          <button type="button" className="vd-canvas-btn" data-testid="style-unlink" onClick={() => api.onPatchMany({ [one.id]: bindPatch(one, { colorStyleId: undefined }) })}>
            Отвязать
          </button>
        </div>
      ) : null}
      {one && linked(one).textStyleId ? (
        <button
          type="button"
          className="vd-canvas-btn"
          data-testid="style-text-write"
          onClick={() =>
            commit({
              ...lib,
              styles: lib.styles.map((s) => (s.id === linked(one).textStyleId && s.kind === "text" ? { ...s, style: textStylePayload(one.style) } : s)),
            })
          }
        >
          Записать в стиль текста
        </button>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-1">
        <button type="button" className="vd-canvas-btn" data-testid="var-color-new" onClick={() => commit({ ...lib, variables: [...lib.variables, { id: newStyleId(), name: "Цвет", kind: "color", light: paint, dark: "#111111" }] })}>
          Переменная цвета
        </button>
        <button type="button" className="vd-canvas-btn" data-testid="var-number-new" onClick={() => commit({ ...lib, variables: [...lib.variables, { id: newStyleId(), name: "Число", kind: "number", light: one?.opacity ?? 1, dark: one?.opacity ?? 1 }] })}>
          Переменная числа
        </button>
      </div>
      {lib.variables.map((v) => (
        <VariableRow key={v.id} variable={v} onChange={(next) => commit({ ...lib, variables: lib.variables.map((item) => (item.id === v.id ? next : item)) })} />
      ))}
      {one ? (
        <>
          <VarSelect node={one} lib={lib} slot="fill" label="Заливка из" testId="var-fill" kind="color" onCommit={commit} />
          <VarSelect node={one} lib={lib} slot="stroke" label="Обводка из" testId="var-stroke" kind="color" onCommit={commit} />
          {one.type === "text" || one.type === "sticky" ? <VarSelect node={one} lib={lib} slot="textColor" label="Цвет текста из" testId="var-text" kind="color" onCommit={commit} /> : null}
          <VarSelect node={one} lib={lib} slot="opacity" label="Прозрачность из" testId="var-opacity" kind="number" onCommit={commit} />
          <VarSelect node={one} lib={lib} slot="strokeWidth" label="Толщина из" testId="var-stroke-w" kind="number" onCommit={commit} />
        </>
      ) : null}
    </div>
  );
}

function VarSelect({
  node,
  lib,
  slot,
  label,
  testId,
  kind,
  onCommit,
}: {
  node: NodeData;
  lib: DesignLibrary;
  slot: "fill" | "stroke" | "textColor" | "opacity" | "strokeWidth";
  label: string;
  testId: string;
  kind: DesignVariable["kind"];
  onCommit: (next: DesignLibrary, ids?: Record<string, Partial<NodeData>>) => void;
}) {
  const list = lib.variables.filter((v) => v.kind === kind);
  if (!list.length) return null;
  const cur = linked(node).variables?.[slot] ?? "";
  return (
    <label className="mt-1 flex items-center gap-1 text-[length:var(--cv-fs-11)]">
      {label}
      <select
        aria-label={label}
        data-testid={testId}
        className="rounded border border-line px-1 py-0.5"
        value={list.some((v) => v.id === cur) ? cur : ""}
        onChange={(e) => {
          const variables = { ...(linked(node).variables ?? {}) };
          if (e.target.value) variables[slot] = e.target.value;
          else delete variables[slot];
          onCommit(lib, { [node.id]: bindPatch(node, { variables }) });
        }}
      >
        <option value="">Нет</option>
        {list.map((v) => (
          <option key={v.id} value={v.id}>{v.name}</option>
        ))}
      </select>
    </label>
  );
}

function StylePick({ lib, nodes, kind, label, onApply }: { lib: DesignLibrary; nodes: NodeData[]; kind: DesignStyle["kind"]; label: string; onApply: (id: string) => void }) {
  const list = lib.styles.filter((s) => s.kind === kind);
  if (!list.length) return null;
  const key = kind === "color" ? "colorStyleId" : kind === "text" ? "textStyleId" : "effectStyleId";
  const cur = nodes.length === 1 ? (nodes[0] as NodeData & NodeBindings)[key] : "";
  return (
    <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
      {label}
      <select aria-label={`Стиль: ${label}`} className="rounded border border-line px-1 py-0.5" value={cur ?? ""} onChange={(e) => onApply(e.target.value)}>
        <option value="">Нет</option>
        {list.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </label>
  );
}
