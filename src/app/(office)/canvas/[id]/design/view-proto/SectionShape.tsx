"use client";

/** Секция на холсте: заливка цвета метки и имя над рамкой. */
import { Rect, Text } from "react-konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import { readDevReady } from "@/lib/canvas-design/view-proto/editor-mode";
import { sectionColorOf, sectionLabel } from "@/lib/canvas-design/view-proto/section-props";
import { rgba } from "../paint";

export function SectionShape({ n }: { n: NodeData }) {
  const color = sectionColorOf(n);
  return (
    <>
      <Rect width={n.w} height={n.h} fill={rgba(color, 0.14)} stroke={rgba(color, 0.85)} strokeWidth={1} />
      <Text
        x={0}
        y={-24}
        text={sectionLabel(n)}
        fontSize={18}
        fontStyle="bold"
        fontFamily="Inter, DejaVu Sans, Arial, sans-serif"
        fill={color}
      />
      {readDevReady(n) ? (
        <Text
          x={0}
          y={-44}
          text="Готово к разработке"
          fontSize={13}
          fontStyle="bold"
          fontFamily="Inter, DejaVu Sans, Arial, sans-serif"
          fill="#14AE5C"
          listening={false}
        />
      ) : null}
    </>
  );
}
