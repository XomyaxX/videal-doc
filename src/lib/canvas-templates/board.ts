// Холст, волна 5, п.52: шаблон → сцена мудборда (полные элементы Excalidraw 0.18, без DOM).
// Секция шаблона = frame с цветом п.59 (customData.vdSection.color); фон секции дорисует planSectionSync.
// Стикер = залитый прямоугольник с цветом из палитры стикеров и текстом внутри (как кнопка «Стикер»).
// Все новые фигуры ровные (roughness 0, п.61). Порядок: секция, затем её дети; подпись — сразу за контейнером.
import { generateNKeysBetween } from "fractional-indexing";
import type { SceneElement } from "../canvas-doc";
import { wrapText, textWidth, type Block, type CanvasTemplate } from "./catalog";

export const NUNITO = 6;
const LINE_HEIGHT = 1.35;
const INK = "#1e1e1e";

export type BoardBuildOpts = {
  /** Сдвиг шаблона (левый верх) в координатах сцены. */
  dx?: number;
  dy?: number;
  /** Индекс последнего элемента сцены — новые встают поверх. */
  afterIndex?: string | null;
  now?: number;
  rnd?: () => number;
};

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

function makeId(rnd: () => number) {
  let s = "";
  for (let i = 0; i < 21; i++) s += ABC[Math.floor(rnd() * ABC.length) % ABC.length];
  return s;
}

export function buildBoardElements(tpl: CanvasTemplate, opts: BoardBuildOpts = {}): SceneElement[] {
  const rnd = opts.rnd ?? Math.random;
  const now = opts.now ?? Date.now();
  const dx = Math.round(opts.dx ?? 0);
  const dy = Math.round(opts.dy ?? 0);
  const out: SceneElement[] = [];
  const frameIds = new Map<string, string>();
  for (const b of tpl.blocks) if (b.t === "frame") frameIds.set(b.key, makeId(rnd));

  const base = (type: string, x: number, y: number, w: number, h: number, frameId: string | null): SceneElement => ({
    id: makeId(rnd),
    type,
    x: x + dx,
    y: y + dy,
    width: w,
    height: h,
    angle: 0,
    strokeColor: INK,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId,
    index: null,
    roundness: null,
    seed: Math.floor(rnd() * 2 ** 31),
    version: 1,
    versionNonce: Math.floor(rnd() * 2 ** 31),
    isDeleted: false,
    boundElements: null,
    updated: now,
    link: null,
    locked: false,
  });

  const textEl = (
    lines: string[],
    original: string,
    x: number,
    y: number,
    w: number,
    fontSize: number,
    color: string,
    frameId: string | null,
    align: "left" | "center",
    containerId: string | null,
  ): SceneElement => ({
    ...base("text", x, y, w, Math.ceil(lines.length * fontSize * LINE_HEIGHT), frameId),
    strokeColor: color,
    text: lines.join("\n"),
    fontSize,
    fontFamily: NUNITO,
    textAlign: align,
    verticalAlign: containerId ? "middle" : "top",
    containerId,
    originalText: original,
    autoResize: true,
    lineHeight: LINE_HEIGHT,
  });

  /** Контейнер + подпись по центру (подпись переносим сами, Excalidraw хранит уже перенесённый текст). */
  const withLabel = (box: SceneElement, text: string | undefined, fontSize: number, color: string, frameId: string | null) => {
    out.push(box);
    if (!text) return;
    const w = Number(box.width);
    const h = Number(box.height);
    const pad = 10;
    const lines = wrapText(text, w - pad * 2, fontSize);
    const tw = Math.min(w - pad * 2, Math.max(...lines.map((l) => textWidth(l, fontSize))));
    const th = Math.ceil(lines.length * fontSize * LINE_HEIGHT);
    const t = textEl(lines, text, 0, 0, tw, fontSize, color, frameId, "center", box.id);
    t.x = Number(box.x) + (w - tw) / 2;
    t.y = Number(box.y) + (h - th) / 2;
    box.boundElements = [{ type: "text", id: t.id }];
    out.push(t);
  };

  const ordered: Block[] = [];
  // Секция и сразу её дети — так секция ниже своих детей, а дети одной секции идут подряд.
  for (const b of tpl.blocks) {
    if (b.t === "frame") {
      ordered.push(b);
      for (const c of tpl.blocks) if (c.t !== "frame" && c.in === b.key) ordered.push(c);
    } else if (!b.in) ordered.push(b);
  }

  for (const b of ordered) {
    if (b.t === "frame") {
      const id = frameIds.get(b.key) as string;
      out.push({
        ...base("frame", b.x, b.y, b.w, b.h, null),
        id,
        strokeColor: "#bbb",
        name: b.name,
        customData: { vdSection: { color: b.fill } },
      });
      continue;
    }
    const frameId = b.in ? (frameIds.get(b.in) ?? null) : null;
    if (b.t === "text") {
      const lines = wrapText(b.text, b.w, b.fontSize);
      const w = Math.min(b.w, Math.max(...lines.map((l) => textWidth(l, b.fontSize))));
      out.push(textEl(lines, b.text, b.align === "center" ? b.x + (b.w - w) / 2 : b.x, b.y, w, b.fontSize, b.color ?? INK, frameId, b.align ?? "left", null));
    } else if (b.t === "sticky") {
      const el = { ...base("rectangle", b.x, b.y, b.w, b.h, frameId), backgroundColor: b.fill, strokeColor: b.fill, roundness: { type: 3 } };
      withLabel(el, b.text, 20, INK, frameId);
    } else if (b.t === "rect") {
      const el = {
        ...base("rectangle", b.x, b.y, b.w, b.h, frameId),
        backgroundColor: b.fill,
        strokeColor: b.stroke ?? b.fill,
        strokeStyle: b.dashed ? "dashed" : "solid",
        strokeWidth: b.dashed ? 2 : 1,
        roundness: b.radius ? { type: 3 } : null,
      };
      withLabel(el, b.text, b.fontSize ?? 20, b.color ?? INK, frameId);
    } else if (b.t === "ellipse") {
      const el = { ...base("ellipse", b.x, b.y, b.w, b.h, frameId), backgroundColor: b.fill, strokeColor: b.stroke ?? b.fill };
      withLabel(el, b.text, b.fontSize ?? 16, b.color ?? INK, frameId);
    } else if (b.t === "arrow") {
      const w = b.x2 - b.x1;
      const h = b.y2 - b.y1;
      out.push({
        ...base("arrow", b.x1, b.y1, Math.abs(w), Math.abs(h), frameId),
        strokeColor: b.color ?? INK,
        strokeWidth: 2,
        points: [
          [0, 0],
          [w, h],
        ],
        lastCommittedPoint: null,
        startBinding: null,
        endBinding: null,
        startArrowhead: null,
        endArrowhead: "arrow",
        elbowed: false,
      });
    }
  }
  const keys = generateNKeysBetween(opts.afterIndex ?? null, null, out.length);
  out.forEach((el, i) => (el.index = keys[i]));
  return out;
}

/** Где поставить шаблон, чтобы его центр совпал с точкой (центр экрана). */
export function centeredOrigin(tpl: Pick<CanvasTemplate, "w" | "h">, center: { x: number; y: number }) {
  return { dx: Math.round(center.x - tpl.w / 2), dy: Math.round(center.y - tpl.h / 2) };
}
