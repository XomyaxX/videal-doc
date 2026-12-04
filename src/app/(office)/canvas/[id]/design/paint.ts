/** Заливки/обводки узла → props Konva. Семантика — SCHEMA §2.3 (№1 linear angle как CSS, №2 radial — эллипс в box). */
import type { Paint, StrokePaint } from "@/lib/canvas-ydoc";

export function rgba(hex: string, opacity = 1) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const v = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${Math.max(0, Math.min(1, opacity))})`;
}

/** CSS linear-gradient(angle): 0° — снизу вверх, 90° — слева направо, 180° (умолч.) — сверху вниз. */
export function linearPoints(angle: number | undefined, w: number, h: number) {
  const a = ((angle ?? 180) * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const L = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { start: { x: w / 2 - dx * L, y: h / 2 - dy * L }, end: { x: w / 2 + dx * L, y: h / 2 + dy * L } };
}

export function paintProps(p: Paint, w: number, h: number): Record<string, unknown> | null {
  if (p.visible === false) return null;
  const op = p.opacity ?? 1;
  if (p.type === "solid") return { fill: rgba(p.color, op) };
  if (p.type === "linear" || p.type === "radial") {
    const stops = (p.stops?.length ? p.stops : [{ offset: 0, color: "#000000" }]).flatMap((s) => [s.offset, rgba(s.color, (s.opacity ?? 1) * op)]);
    if (p.type === "linear") {
      const { start, end } = linearPoints(p.angle, w, h);
      return { fillLinearGradientStartPoint: start, fillLinearGradientEndPoint: end, fillLinearGradientColorStops: stops };
    }
    // [grok-B] begin — центр и радиус в долях; без полей остаётся прежний круг
    const cx = (p.center?.x ?? 0.5) * w;
    const cy = (p.center?.y ?? 0.5) * h;
    const r = p.radius ? Math.max(Math.abs(p.radius.x) * w, Math.abs(p.radius.y) * h) : Math.max(w, h) / 2;
    // [grok-B] end
    return {
      fillRadialGradientStartPoint: { x: cx, y: cy },
      fillRadialGradientEndPoint: { x: cx, y: cy },
      fillRadialGradientStartRadius: 0,
      fillRadialGradientEndRadius: r,
      fillRadialGradientColorStops: stops,
    };
  }
  return null; // image-заливка — позже (узел image есть)
}

export function strokeProps(s: StrokePaint): Record<string, unknown> | null {
  if (s.visible === false || !s.width) return null;
  return {
    stroke: rgba(s.color, s.opacity ?? 1),
    strokeWidth: s.width,
    dash: s.dash?.length ? s.dash : undefined,
    lineCap: s.cap,
    lineJoin: s.join,
  };
}

/** inside/outside для прямоугольника/эллипса: сдвиг рамки на половину толщины (Konva рисует обводку по центру). */
export function strokeInset(s: StrokePaint) {
  return s.align === "inside" ? s.width / 2 : s.align === "outside" ? -s.width / 2 : 0;
}
