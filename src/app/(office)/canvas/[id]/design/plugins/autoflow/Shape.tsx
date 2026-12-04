"use client";

/** Стрелка коннектора от текущих рамок (в том числе во время перетаскивания). */
import { Arrow, Path } from "react-konva";
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";
import { rgba } from "../../paint";
import { endNodeId, endSide, linkGeometry, routingOf, type Pt } from "@/lib/canvas-design/plugins/autoflow";

function localPath(pts: Pt[], origin: Pt, curve: boolean): string {
  const p = (q: Pt) => `${Math.round((q.x - origin.x) * 10) / 10} ${Math.round((q.y - origin.y) * 10) / 10}`;
  if (curve && pts.length >= 4) return `M${p(pts[0])}C${p(pts[1])} ${p(pts[2])} ${p(pts[3])}`;
  return pts.map((q, i) => `${i ? "L" : "M"}${p(q)}`).join("");
}

export function ConnectorShape({ n, ix }: { n: NodeData; ix: NodeIndex }) {
  const fromId = endNodeId(n.from);
  const toId = endNodeId(n.to);
  const routing = routingOf(n.routing);
  const geom = fromId && toId ? linkGeometry(ix, fromId, toId, routing, endSide(n.from), endSide(n.to)) : null;
  const pts = geom?.points ?? [];
  if (pts.length < 2) return null;
  const stroke = (n.strokes ?? []).find((s) => s.visible !== false && s.width);
  const color = stroke?.color ?? "#111111";
  const width = stroke?.width ?? 2;
  const opacity = stroke?.opacity ?? 1;
  const paint = rgba(color, opacity);
  if (routing === "curve") {
    return <Path data={localPath(pts, n, true)} stroke={paint} strokeWidth={width} lineCap="round" lineJoin="round" hitStrokeWidth={Math.max(12, width)} />;
  }
  const flat = pts.flatMap((q) => [q.x - n.x, q.y - n.y]);
  return (
    <Arrow
      points={flat}
      stroke={paint}
      fill={paint}
      strokeWidth={width}
      pointerLength={Math.max(8, width * 3)}
      pointerWidth={Math.max(8, width * 3)}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={Math.max(12, width)}
    />
  );
}
