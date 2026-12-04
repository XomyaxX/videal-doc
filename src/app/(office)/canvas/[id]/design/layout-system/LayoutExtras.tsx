"use client";

/** Секции потока B в инспекторе. kind: none — документ, multi — несколько объектов, single — один. */
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";
import { AlignBar } from "./AlignBar";
import { ComponentSection } from "./ComponentSection";
import { ConstraintsSection } from "./ConstraintsSection";
import { LayoutSection } from "./LayoutSection";
import { MultiFields } from "./MultiFields";
import { SelectionColors } from "./SelectionColors";
import { EffectsSection } from "./EffectsSection";
import { StylesSection } from "./StylesSection";

export function LayoutExtras({ kind, nodes, api }: { kind: "none" | "multi" | "single"; nodes: NodeData[]; api: LayoutApi }) {
  if (kind === "none" || !nodes.length) return null;
  return (
    <>
      {kind === "multi" ? (
        <>
          <AlignBar nodes={nodes} api={api} />
          <MultiFields nodes={nodes} api={api} />
          <SelectionColors nodes={nodes} api={api} />
        </>
      ) : null}
      <LayoutSection nodes={nodes} api={api} />
      <ConstraintsSection nodes={nodes} api={api} />
      <ComponentSection nodes={nodes} api={api} />
      <StylesSection nodes={nodes} api={api} />
      <EffectsSection nodes={nodes} api={api} />
    </>
  );
}
