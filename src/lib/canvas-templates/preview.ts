// Холст, волна 5, п.52: превью карточки шаблона (240×160) — упрощённые фигуры без текста (тексты — полоски, как миниатюры FigJam).
import { textWidth, wrapText, type CanvasTemplate } from "./catalog";

export type PreviewShape =
  | { k: "rect"; x: number; y: number; w: number; h: number; fill: string; stroke?: string; rx: number; dashed?: boolean }
  | { k: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill: string }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string };

const PAD = 40;

export function previewViewBox(tpl: Pick<CanvasTemplate, "w" | "h">) {
  return `${-PAD} ${-PAD} ${tpl.w + PAD * 2} ${tpl.h + PAD * 2}`;
}

function bars(x: number, y: number, maxW: number, text: string, fontSize: number, color: string, center: boolean): PreviewShape[] {
  const lines = wrapText(text, maxW, fontSize);
  return lines.slice(0, 3).map((l, i) => {
    const w = Math.min(maxW, textWidth(l, fontSize));
    const h = Math.max(6, fontSize * 0.7);
    return { k: "rect", x: center ? x + (maxW - w) / 2 : x, y: y + i * fontSize * 1.35 + (fontSize * 1.35 - h) / 2, w, h, fill: color, rx: h / 2 };
  });
}

export function previewShapes(tpl: CanvasTemplate): PreviewShape[] {
  const out: PreviewShape[] = [];
  for (const b of tpl.blocks) {
    if (b.t === "frame") out.push({ k: "rect", x: b.x, y: b.y, w: b.w, h: b.h, fill: b.fill ?? "#ffffff", stroke: "#dee2e6", rx: 8 });
  }
  for (const b of tpl.blocks) {
    if (b.t === "frame") continue;
    if (b.t === "text") out.push(...bars(b.x, b.y, b.w, b.text, b.fontSize, b.color === "#ffffff" ? "#f8f9fa" : (b.color ?? "#495057"), b.align === "center"));
    else if (b.t === "arrow") out.push({ k: "line", x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, stroke: b.color ?? "#495057" });
    else if (b.t === "ellipse") out.push({ k: "ellipse", cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2, ry: b.h / 2, fill: b.fill });
    else {
      const rx = b.t === "sticky" ? 6 : (b.radius ?? 0);
      out.push({ k: "rect", x: b.x, y: b.y, w: b.w, h: b.h, fill: b.fill, stroke: b.t === "rect" ? b.stroke : undefined, rx, dashed: b.t === "rect" ? b.dashed : undefined });
      const text = b.text;
      if (text) {
        const fs = b.t === "sticky" ? 20 : (b.fontSize ?? 20);
        const color = b.t === "sticky" ? "#495057" : (b.color ?? "#495057");
        const lines = Math.min(3, wrapText(text, b.w - 20, fs).length);
        out.push(...bars(b.x + 10, b.y + (b.h - lines * fs * 1.35) / 2, b.w - 20, text, fs, color === "#ffffff" ? "#f8f9fa" : color, true));
      }
    }
  }
  return out;
}
