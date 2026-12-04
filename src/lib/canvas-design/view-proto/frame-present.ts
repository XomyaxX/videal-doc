/**
 * Показ фрейма: прокрутка содержимого и корпус устройства.
 * Поля необязательные и лежат рядом с prototype, не внутри него:
 * запись связи затирает чужие ключи объекта prototype.
 * Пустое значение — как раньше: без прокрутки и без корпуса.
 */

import {
  absMatrix,
  apply,
  descendants,
  invert,
  mul,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { framePresetById, type FramePresetGroup } from "./frame-presets";

export type FrameOverflow = "none" | "vertical" | "horizontal" | "both";
export type DeviceKind = "none" | "phone" | "tablet" | "laptop" | "watch";

export type Box = { x: number; y: number; w: number; h: number };

/** Дальше этого вылета за край фрейма прокрутка не строится: холст показа не должен стать огромным. */
export const SCROLL_EXTRA_MAX = 6000;

const OVERFLOW: readonly FrameOverflow[] = ["none", "vertical", "horizontal", "both"];

const KIND: Record<FramePresetGroup, DeviceKind> = {
  Телефон: "phone",
  Планшет: "tablet",
  Компьютер: "laptop",
  Часы: "watch",
};

export function readFrameOverflow(raw: unknown): FrameOverflow {
  return typeof raw === "string" && (OVERFLOW as readonly string[]).includes(raw) ? (raw as FrameOverflow) : "none";
}

/** Известный id пресета или null. Чужое и пустое — без корпуса. */
export function readFrameDevice(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return framePresetById(raw.trim())?.id ?? null;
}

/** «Нет» и мусор стирают поле, чтобы старый документ не обрастал пустыми ключами. */
export function frameOverflowPatch(raw: string): { frameOverflow: FrameOverflow | undefined } {
  const value = readFrameOverflow(raw);
  if (value === "none") return { frameOverflow: undefined };
  return { frameOverflow: value };
}

/** Только id корпуса. Ширину и высоту фрейма это поле не меняет. */
export function frameDevicePatch(raw: string): { frameDevice: string | undefined } {
  const id = readFrameDevice(raw);
  if (!id) return { frameDevice: undefined };
  return { frameDevice: id };
}

export function deviceChrome(raw: unknown): { kind: DeviceKind; presetId: string | null; label: string } {
  const id = readFrameDevice(raw);
  const preset = framePresetById(id);
  if (!preset) return { kind: "none", presetId: null, label: "" };
  return { kind: KIND[preset.group], presetId: preset.id, label: preset.label };
}

export type ChromeInsets = { top: number; right: number; bottom: number; left: number };

/** Поля корпуса в экранных пикселях. От размера фрейма не зависят. */
export function chromeInsets(kind: DeviceKind): ChromeInsets {
  if (kind === "phone") return { top: 18, right: 12, bottom: 18, left: 12 };
  if (kind === "tablet") return { top: 16, right: 16, bottom: 16, left: 16 };
  if (kind === "laptop") return { top: 14, right: 14, bottom: 28, left: 14 };
  if (kind === "watch") return { top: 10, right: 10, bottom: 10, left: 10 };
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export function scrollAxes(overflow: FrameOverflow): { x: boolean; y: boolean } {
  return {
    x: overflow === "horizontal" || overflow === "both",
    y: overflow === "vertical" || overflow === "both",
  };
}

export function scrollStyle(overflow: FrameOverflow): { overflowX: "hidden" | "auto"; overflowY: "hidden" | "auto" } {
  const axes = scrollAxes(overflow);
  return { overflowX: axes.x ? "auto" : "hidden", overflowY: axes.y ? "auto" : "hidden" };
}

/** Близко к 0°. 90° и 180° — уже не «ровный» кадр: прокрутка осей фрейма с экраном не совпадёт. */
export function frameIsUpright(rotationDeg: number): boolean {
  const d = ((rotationDeg % 360) + 360) % 360;
  return Math.min(d, 360 - d) < 0.5;
}

export type FrameFit = {
  scale: number;
  screenW: number;
  screenH: number;
  outerW: number;
  outerH: number;
  left: number;
  top: number;
};

/** Вписать сам фрейм (не вылезающее содержимое) в окно вместе с корпусом. */
export function fitFrame(
  frame: { w: number; h: number },
  viewport: { w: number; h: number },
  insets: ChromeInsets,
  pad = 32,
): FrameFit {
  const availW = Math.max(1, viewport.w - pad * 2 - insets.left - insets.right);
  const availH = Math.max(1, viewport.h - pad * 2 - insets.top - insets.bottom);
  const scale = Math.max(0.01, Math.min(availW / Math.max(1, frame.w), availH / Math.max(1, frame.h)));
  const screenW = frame.w * scale;
  const screenH = frame.h * scale;
  const outerW = screenW + insets.left + insets.right;
  const outerH = screenH + insets.top + insets.bottom;
  return {
    scale,
    screenW,
    screenH,
    outerW,
    outerH,
    left: (viewport.w - outerW) / 2,
    top: (viewport.h - outerH) / 2,
  };
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

function limitContent(frame: { w: number; h: number }, box: Box): Box {
  const x0 = Math.max(box.x, -SCROLL_EXTRA_MAX);
  const y0 = Math.max(box.y, -SCROLL_EXTRA_MAX);
  const x1 = Math.min(box.x + box.w, frame.w + SCROLL_EXTRA_MAX);
  const y1 = Math.min(box.y + box.h, frame.h + SCROLL_EXTRA_MAX);
  const x = Math.min(0, x0);
  const y = Math.min(0, y0);
  const right = Math.max(frame.w, x1);
  const bottom = Math.max(frame.h, y1);
  return { x: round6(x), y: round6(y), w: round6(right - x), h: round6(bottom - y) };
}

function shownUntil(ix: NodeIndex, id: string, frameId: string): boolean {
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur && cur !== frameId && !seen.has(cur)) {
    seen.add(cur);
    if (ix.byId[cur]?.visible === false) return false;
    cur = ix.byId[cur]?.parentId ?? null;
  }
  return cur === frameId;
}

/** Прямоугольник содержимого в координатах фрейма. Сам кадр всегда входит: (0, 0, w, h). */
export function contentBoundsInFrame(ix: NodeIndex, frameId: string): Box {
  const frame = ix.byId[frameId];
  const base: Box = { x: 0, y: 0, w: frame?.w ?? 0, h: frame?.h ?? 0 };
  if (!frame) return base;
  const inv = invert(absMatrix(ix, frameId));
  let x0 = 0;
  let y0 = 0;
  let x1 = frame.w;
  let y1 = frame.h;
  for (const id of descendants(ix, frameId)) {
    const n = ix.byId[id];
    if (!n || !shownUntil(ix, id, frameId)) continue;
    const local = mul(inv, absMatrix(ix, id));
    const pts = [
      apply(local, { x: 0, y: 0 }),
      apply(local, { x: n.w, y: 0 }),
      apply(local, { x: n.w, y: n.h }),
      apply(local, { x: 0, y: n.h }),
    ];
    for (const p of pts) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return limitContent(frame, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

export function scrollLimits(overflow: FrameOverflow, frame: { w: number; h: number }, content: Box): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const axes = scrollAxes(overflow);
  const minX = axes.x ? Math.min(0, content.x) : 0;
  const maxX = axes.x ? Math.max(0, content.x + content.w - frame.w) : 0;
  const minY = axes.y ? Math.min(0, content.y) : 0;
  const maxY = axes.y ? Math.max(0, content.y + content.h - frame.h) : 0;
  return { minX, maxX, minY, maxY };
}

/** Начальная прокрутка: в окне виден угол фрейма (0, 0), а не вылет сверху или слева. */
export function scrollStart(content: { x: number; y: number }, scale: number): { left: number; top: number } {
  const s = Math.max(0.01, scale);
  return { left: Math.max(0, -content.x * s), top: Math.max(0, -content.y * s) };
}

/**
 * Перетаскивание. delta — сдвиг пальца в пикселях от старта жеста.
 * Ось без прокрутки не трогаем. Положительный dy (палец вниз) открывает верх содержимого.
 */
export function panScroll(
  start: { left: number; top: number },
  delta: { x: number; y: number },
  overflow: FrameOverflow,
  max: { left: number; top: number },
): { left: number; top: number } {
  const axes = scrollAxes(overflow);
  const clamp = (value: number, hi: number) => Math.min(Math.max(0, hi), Math.max(0, value));
  return {
    left: axes.x ? clamp(start.left - delta.x, max.left) : start.left,
    top: axes.y ? clamp(start.top - delta.y, max.top) : start.top,
  };
}

/** Мировая точка попадает в (0, 0) холста показа. */
export function stageShift(worldX: number, worldY: number, scale: number): { x: number; y: number } {
  return { x: -worldX * scale, y: -worldY * scale };
}

/** Размер холста в пикселях. Если содержимое совпало с кадром, берём точный размер окна — без лишней полосы. */
export function stageSize(world: number, scale: number, screenPx: number): number {
  const px = world * scale;
  if (!Number.isFinite(px)) return Math.max(1, screenPx);
  if (Math.abs(px - screenPx) < 1) return Math.max(1, screenPx);
  return Math.max(1, Math.ceil(px));
}
