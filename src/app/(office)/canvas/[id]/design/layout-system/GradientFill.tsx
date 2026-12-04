"use client";

/** Угловой и ромбический градиент. linear/radial остаются в paint.ts. */
import { useMemo } from "react";
import { Image as KImage, Shape } from "react-konva";
import { conicRadians, diamondT, gradientStops, hexRgba, stopColor, type StopRgba } from "@/lib/canvas-design/layout-system/gradient";
import { konvaCorner, traceFillClip } from "@/lib/canvas-design/layout-system/fill-clip";
import type { GradientPaint, Paint } from "@/lib/canvas-ydoc";

function css(c: StopRgba) {
  return `rgba(${c.r},${c.g},${c.b},${c.a})`;
}

function diamondCanvas(w: number, h: number, paint: GradientPaint) {
  if (typeof document === "undefined" || w < 1 || h < 1) return null;
  const max = 160;
  const scale = Math.min(1, max / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(cw, ch);
  const stops = gradientStops(paint);
  const data = img.data;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const t = diamondT((x + 0.5) / scale, (y + 0.5) / scale, w, h, paint.center, paint.radius);
      const c = stopColor(stops, t);
      const i = (y * cw + x) * 4;
      data[i] = c.r;
      data[i + 1] = c.g;
      data[i + 2] = c.b;
      data[i + 3] = Math.round(c.a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function fillPath(ctx: { _context?: CanvasRenderingContext2D }, w: number, h: number, corner: number | number[], ellipse: boolean | undefined, paint: (native: CanvasRenderingContext2D) => void) {
  const native = (ctx as unknown as { _context?: CanvasRenderingContext2D })._context;
  if (!native) return;
  traceFillClip(ctx as unknown as CanvasRenderingContext2D, w, h, corner, ellipse);
  paint(native);
}

export function GradientFill({ paint, w, h, corner = 0, ellipse }: { paint: Paint; w: number; h: number; corner?: number | number[]; ellipse?: boolean }) {
  const image = useMemo(() => (paint.type === "diamond" ? diamondCanvas(w, h, paint) : null), [paint, w, h]);
  if (paint.type !== "angular" && paint.type !== "diamond") return null;
  if (paint.visible === false) return null;
  const stops = gradientStops(paint);
  const radius = konvaCorner(corner);
  if (paint.type === "angular") {
    return (
      <Shape
        listening={false}
        sceneFunc={(ctx) => {
          fillPath(ctx, w, h, corner, ellipse, (native) => {
            if (!native.createConicGradient) {
              const first = stops[0] ?? { ...hexRgba("#000000"), offset: 0 };
              native.fillStyle = css(first);
              native.fill();
              return;
            }
            const g = native.createConicGradient(conicRadians(paint.angle), (paint.center?.x ?? 0.5) * w, (paint.center?.y ?? 0.5) * h);
            for (const s of stops) g.addColorStop(s.offset, css(s));
            native.fillStyle = g;
            native.fill();
          });
        }}
      />
    );
  }
  if (!image) return null;
  // Прямоугольник: cornerRadius на Image, чтобы тень шла по скруглению и не резалась клипом Group.
  if (!ellipse) {
    return <KImage image={image} width={w} height={h} listening={false} cornerRadius={radius} />;
  }
  return (
    <Shape
      listening={false}
      sceneFunc={(ctx) => {
        fillPath(ctx, w, h, corner, true, (native) => {
          native.save();
          native.clip();
          native.drawImage(image, 0, 0, w, h);
          native.restore();
        });
      }}
    />
  );
}
