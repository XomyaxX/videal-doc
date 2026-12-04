"use client";

/** Наконечники поверх линии и стрелки. Попадание идёт в группу узла, трансформер не трогаем. */
import { Circle, Line } from "react-konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import { headGeom, headStroke, readHeads, readHeadSize, type HeadShape } from "@/lib/canvas-design/layers-vector/arrow-heads";
import { rgba } from "../paint";

function draw(g: HeadShape, ink: string, width: number, key: string) {
  if (g.kind === "circle") return <Circle key={key} x={g.cx} y={g.cy} radius={g.r} fill={ink} listening />;
  if (g.kind === "arrow") {
    return (
      <Line
        key={key}
        points={[g.a.x, g.a.y, g.tip.x, g.tip.y, g.b.x, g.b.y]}
        stroke={ink}
        strokeWidth={width}
        lineCap="round"
        lineJoin="round"
        hitStrokeWidth={Math.max(10, width)}
        listening
      />
    );
  }
  if (g.kind === "triangle") return <Line key={key} points={[g.tip.x, g.tip.y, g.a.x, g.a.y, g.b.x, g.b.y]} closed fill={ink} listening />;
  return <Line key={key} points={g.pts.flatMap((p) => [p.x, p.y])} closed fill={ink} listening />;
}

export function ArrowHeads({ n }: { n: NodeData }) {
  if (n.type !== "line" && n.type !== "arrow") return null;
  const pts = n.points;
  if (!pts || pts.length < 2) return null;
  const stroke = headStroke(n.strokes);
  if (!stroke) return null;
  const heads = readHeads(n);
  const size = readHeadSize(n, stroke.width);
  const ink = rgba(stroke.color, stroke.opacity);
  const start = headGeom(heads.start, pts[0], pts[1], size);
  const end = headGeom(heads.end, pts[pts.length - 1], pts[pts.length - 2], size);
  return (
    <>
      {start ? draw(start, ink, stroke.width, "hs") : null}
      {end ? draw(end, ink, stroke.width, "he") : null}
    </>
  );
}
