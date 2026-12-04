"use client";

/** Контур boolean и vector.path. Дети boolean на холсте не рисуются. */
import type { ReactNode } from "react";
import { Group, Path } from "react-konva";
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";
import { booleanResultPath } from "@/lib/canvas-design/layers-vector/boolean";
import { paintProps, strokeProps } from "../paint";

function box(n: NodeData): { w: number; h: number; sx: number; sy: number } {
  const w = typeof n.pathW === "number" && n.pathW !== 0 ? n.pathW : n.w || 1;
  const h = typeof n.pathH === "number" && n.pathH !== 0 ? n.pathH : n.h || 1;
  return { w, h, sx: (n.w || 0) / w, sy: (n.h || 0) / h };
}

function paintPath(n: NodeData, d: string, listen: boolean, w: number, h: number) {
  const out: ReactNode[] = [];
  let paintedFill = false;
  (n.fills ?? []).forEach((p, i) => {
    const pp = paintProps(p, w, h);
    if (!pp) return;
    paintedFill = true;
    out.push(<Path key={`f${i}`} data={d} {...pp} fillRule="evenodd" listening={listen && i === 0} />);
  });
  (n.strokes ?? []).forEach((s, i) => {
    const sp = strokeProps(s);
    if (!sp) return;
    const hit = listen && !paintedFill && i === 0;
    out.push(
      <Path key={`s${i}`} data={d} {...sp} fillEnabled={false} listening={hit} hitStrokeWidth={hit ? Math.max(12, s.width) : undefined} />,
    );
  });
  if (!out.length) out.push(<Path key="ph" data={d} stroke="#111111" strokeWidth={1} fillEnabled={false} listening={listen} />);
  return out;
}

export function BooleanShape({ n, ix }: { n: NodeData; ix: NodeIndex }) {
  const d = booleanResultPath(ix, n.id);
  if (!d) return null;
  return <>{paintPath(n, d, false, n.w, n.h)}</>;
}

/** path в координатах pathW×pathH, рамка узла масштабирует его. Точки без path рисует прежняя ветка. */
export function VectorPath({ n }: { n: NodeData }) {
  const d = n.path;
  if (!d) return null;
  const { w, h, sx, sy } = box(n);
  return <Group scaleX={sx} scaleY={sy}>{paintPath(n, d, true, w, h)}</Group>;
}
