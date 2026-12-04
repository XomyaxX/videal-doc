"use client";

/** Рисование vector.path (иконки и дальнейшие плагины). Узел по-прежнему в своём Group NodeView. */
import { Group, Path } from "react-konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import { rgba } from "../paint";

type IconBox = { x: number; y: number; w: number; h: number };

function iconBoxOf(n: NodeData): IconBox | null {
  const b = n.iconBox;
  if (!b || typeof b !== "object") return null;
  const o = b as Record<string, unknown>;
  const x = Number(o.x);
  const y = Number(o.y);
  const w = Number(o.w);
  const h = Number(o.h);
  if (![x, y, w, h].every((v) => Number.isFinite(v)) || w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

export function VectorPathShape({ n }: { n: NodeData }) {
  const d = typeof n.path === "string" ? n.path : "";
  if (!d) return null;
  const box = iconBoxOf(n);
  const sx = box ? n.w / box.w : 1;
  const sy = box ? n.h / box.h : 1;
  const solid = (n.fills ?? []).find((p) => p.type === "solid" && p.visible !== false);
  const stroke = (n.strokes ?? []).find((s) => s.visible !== false && s.width);
  const fill = solid && solid.type === "solid" ? rgba(solid.color, solid.opacity ?? 1) : undefined;
  return (
    <Group x={box ? -box.x * sx : 0} y={box ? -box.y * sy : 0} scaleX={sx} scaleY={sy}>
      <Path
        data={d}
        fill={fill}
        stroke={stroke ? rgba(stroke.color, stroke.opacity ?? 1) : undefined}
        strokeWidth={stroke?.width}
        lineCap={stroke?.cap}
        lineJoin={stroke?.join}
        fillRule={n.fillRule === "evenodd" ? "evenodd" : "nonzero"}
        hitStrokeWidth={Math.max(8, stroke?.width ?? 1)}
      />
    </Group>
  );
}
