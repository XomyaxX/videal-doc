/**
 * Градиенты заливки. linear/radial рисует paint.ts.
 * angular — конический градиент (0° как у linear: вверх, по часовой).
 * diamond — манхэттенское расстояние от центра: середины сторон = 1, углы обрезаются.
 */
import type { GradientPaint, Paint } from "@/lib/canvas-ydoc";

export type GradType = GradientPaint["type"];

export function isGradientType(type: string): type is GradType {
  return type === "linear" || type === "radial" || type === "angular" || type === "diamond";
}

/** Сужает Paint до градиента. Предикат по строке type этого не делает. */
export function isGradientPaint(p: Paint): p is GradientPaint {
  return isGradientType(p.type);
}

/** createConicGradient: 0 рад — вправо. Наш 0° — вверх, поэтому минус 90°. */
export function conicRadians(angle: number | undefined) {
  return (((angle ?? 180) - 90) * Math.PI) / 180;
}

export function radialCircle(w: number, h: number, center?: { x: number; y: number }, radius?: { x: number; y: number }) {
  const cx = (center?.x ?? 0.5) * w;
  const cy = (center?.y ?? 0.5) * h;
  const r = radius ? Math.max(Math.abs(radius.x) * w, Math.abs(radius.y) * h) : Math.max(w, h) / 2;
  return { cx, cy, r: Math.max(0, r) };
}

export function diamondT(x: number, y: number, w: number, h: number, center?: { x: number; y: number }, radius?: { x: number; y: number }) {
  const rx = Math.max(1e-6, Math.abs(radius?.x ?? 0.5) * w);
  const ry = Math.max(1e-6, Math.abs(radius?.y ?? 0.5) * h);
  const cx = (center?.x ?? 0.5) * w;
  const cy = (center?.y ?? 0.5) * h;
  return Math.max(0, Math.min(1, Math.abs(x - cx) / rx + Math.abs(y - cy) / ry));
}

export type Rgba = { r: number; g: number; b: number; a: number };
export type StopRgba = Rgba & { offset: number };

export function hexRgba(hex: string, opacity = 1): Rgba {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const v = m ? parseInt(m[1], 16) : 0;
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255, a: Math.max(0, Math.min(1, opacity)) };
}

export function gradientStops(paint: { stops?: { offset: number; color: string; opacity?: number }[]; opacity?: number }): StopRgba[] {
  const op = paint.opacity ?? 1;
  const raw = paint.stops?.length ? paint.stops : [{ offset: 0, color: "#000000" }];
  return raw
    .map((s) => ({ offset: Math.max(0, Math.min(1, s.offset)), ...hexRgba(s.color, (s.opacity ?? 1) * op) }))
    .sort((a, b) => a.offset - b.offset);
}

export function stopColor(stops: StopRgba[], t: number): StopRgba {
  if (!stops.length) return { offset: t, r: 0, g: 0, b: 0, a: 1 };
  const s = stops;
  if (t <= s[0].offset) return { ...s[0], offset: t };
  const last = s[s.length - 1];
  if (t >= last.offset) return { ...last, offset: t };
  for (let i = 1; i < s.length; i++) {
    if (t <= s[i].offset) {
      const a = s[i - 1];
      const b = s[i];
      const u = (t - a.offset) / Math.max(1e-6, b.offset - a.offset);
      const m = (p: number, q: number) => Math.round(p + (q - p) * u);
      return { offset: t, r: m(a.r, b.r), g: m(a.g, b.g), b: m(a.b, b.b), a: a.a + (b.a - a.a) * u };
    }
  }
  return { ...last, offset: t };
}

/** Смена типа заливки. Остановки и угол сохраняются. */
export function switchGradient(prev: Paint, type: string): Paint {
  if (type === "solid") {
    const color = prev.type === "solid" ? prev.color : prev.type === "image" ? "#D9D9D9" : (prev.stops[0]?.color ?? "#D9D9D9");
    return { type: "solid", color, opacity: prev.opacity, visible: prev.visible };
  }
  if (!isGradientType(type)) return prev;
  const stops = prev.type === "solid"
    ? [{ offset: 0, color: prev.color }, { offset: 1, color: "#FFFFFF" }]
    : prev.type === "image"
      ? [{ offset: 0, color: "#D9D9D9" }, { offset: 1, color: "#FFFFFF" }]
      : prev.stops;
  const angle = prev.type === "solid" || prev.type === "image" ? 180 : prev.angle;
  const center = prev.type === "solid" || prev.type === "image" ? undefined : prev.center;
  const radius = prev.type === "solid" || prev.type === "image" ? undefined : prev.radius;
  return { type, stops, angle, opacity: prev.opacity, visible: prev.visible, center, radius };
}
