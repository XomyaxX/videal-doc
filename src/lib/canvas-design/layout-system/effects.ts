/**
 * Эффекты узла (поле effects). blur в документе — радиус как в Figma, в Konva σ = blur/2.
 * Фоновый blur на холсте — плашка: backdrop-filter у Konva нет.
 */
export type EffectType = "drop-shadow" | "inner-shadow" | "layer-blur" | "background-blur";

export type Effect = {
  type: EffectType;
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  opacity?: number;
  visible?: boolean;
};

const TYPES: EffectType[] = ["drop-shadow", "inner-shadow", "layer-blur", "background-blur"];

function num(v: unknown, fallback = 0) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function readEffects(raw: unknown): Effect[] {
  if (!Array.isArray(raw)) return [];
  const out: Effect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (!TYPES.includes(o.type as EffectType)) continue;
    const effect: Effect = {
      type: o.type as EffectType,
      x: num(o.x),
      y: num(o.y),
      blur: Math.max(0, num(o.blur)),
      spread: num(o.spread),
      color: typeof o.color === "string" && o.color ? o.color : "#000000",
    };
    if (typeof o.opacity === "number" && Number.isFinite(o.opacity)) effect.opacity = Math.max(0, Math.min(1, o.opacity));
    if (o.visible === false) effect.visible = false;
    out.push(effect);
  }
  return out;
}

export function visibleEffects(raw: unknown, type?: EffectType): Effect[] {
  return readEffects(raw).filter((e) => e.visible !== false && (type ? e.type === type : true));
}

/** Цвет без альфы и отдельная непрозрачность, чтобы Konva не умножал альфу дважды. */
export function shadowView(e: Effect) {
  return {
    shadowColor: rgb(e.color),
    shadowOpacity: e.opacity ?? 1,
    shadowBlur: Math.max(0, (e.blur + Math.max(0, e.spread)) / 2),
    shadowOffsetX: e.x,
    shadowOffsetY: e.y,
    shadowEnabled: true as const,
  };
}

export function layerBlurRadius(e: Effect) {
  return Math.max(0, e.blur / 2);
}

/**
 * Поля кэша Konva вокруг рамки узла (QA P1-4): кэш по умолчанию — ровно рамка детей, и тень/размытие
 * обрезались по ней. Тень уходит на смещение + ~2·blur, размытие слоя — на ~2·радиус.
 */
export function effectCachePad(raw: unknown): number {
  let shadow = 0;
  for (const e of visibleEffects(raw, "drop-shadow")) {
    const v = shadowView(e);
    shadow = Math.max(shadow, Math.max(Math.abs(e.x), Math.abs(e.y)) + v.shadowBlur * 2 + Math.max(0, e.spread));
  }
  const blur = visibleEffects(raw, "layer-blur")[0];
  const b = blur ? layerBlurRadius(blur) * 2 : 0;
  const pad = shadow + b;
  return pad > 0 ? Math.min(2000, Math.ceil(pad) + 2) : 0;
}

export function plateView(e: Effect) {
  return { fill: rgb(e.color), opacity: e.opacity ?? 0.4 };
}

export function rgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return hex || "#000000";
  const v = parseInt(m[1], 16);
  return `rgb(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255})`;
}

/** Дописывает эффект в конец списка. Старые записи не выбрасывает, битые пропускает readEffects. */
export function appendEffect(raw: unknown, type: EffectType): Effect[] {
  return [...readEffects(raw), defaultEffect(type)];
}

export function defaultEffect(type: EffectType): Effect {
  if (type === "inner-shadow") return { type, x: 0, y: 2, blur: 6, spread: 0, color: "#000000", opacity: 0.35, visible: true };
  if (type === "layer-blur") return { type, x: 0, y: 0, blur: 8, spread: 0, color: "#000000", opacity: 1, visible: true };
  if (type === "background-blur") return { type, x: 0, y: 0, blur: 12, spread: 0, color: "#FFFFFF", opacity: 0.45, visible: true };
  return { type: "drop-shadow", x: 0, y: 4, blur: 8, spread: 0, color: "#000000", opacity: 0.25, visible: true };
}
