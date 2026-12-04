/**
 * Рамки устройств: свой рисунок (прямоугольники, дуги, круги), без чужих SVG и лицензий.
 * Выделенный фрейм или картинка остаётся как есть: те же ширина, высота и содержимое, без crop.
 * Рамка строится вокруг этой рамки экрана.
 */
import {
  defaultNode,
  indicesBetween,
  insertNodes,
  moveNode,
  newId,
  updateNodes,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { commitLocal, freshIndex } from "./api";

export const DEVICE_KINDS = ["phone", "android", "laptop", "monitor", "browser"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const DEVICE_LABEL: Record<DeviceKind, string> = {
  phone: "Телефон",
  android: "Android",
  laptop: "Ноутбук",
  monitor: "Монитор",
  browser: "Браузер",
};

export type MockPart = {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  path: string;
  fill: string;
  fillRule?: "evenodd" | "nonzero";
};

export type MockLayout = {
  kind: DeviceKind;
  outerW: number;
  outerH: number;
  screenX: number;
  screenY: number;
  screenW: number;
  screenH: number;
  parts: MockPart[];
};

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function f(n: number): string {
  return String(r2(n));
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function bezel(sw: number, sh: number, k: number): number {
  return r2(clamp(Math.min(sw, sh) * k, 8, 64));
}

/** Скруглённый прямоугольник по часовой, в своих координатах. */
function rrect(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr <= 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
  return [
    `M${f(x + rr)} ${f(y)}`,
    `H${f(x + w - rr)}`,
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x + w)} ${f(y + rr)}`,
    `V${f(y + h - rr)}`,
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x + w - rr)} ${f(y + h)}`,
    `H${f(x + rr)}`,
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x)} ${f(y + h - rr)}`,
    `V${f(y + rr)}`,
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x + rr)} ${f(y)}Z`,
  ].join("");
}

function circle(cx: number, cy: number, r: number): string {
  return `M${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)}Z`;
}

function frame(x: number, y: number, w: number, h: number, radius: number, hole: { x: number; y: number; w: number; h: number; r: number }): string {
  return rrect(x, y, w, h, radius) + rrect(hole.x, hole.y, hole.w, hole.h, hole.r);
}

function part(name: string, x: number, y: number, w: number, h: number, path: string, fill: string, fillRule?: "evenodd"): MockPart {
  return { name, x: r2(x), y: r2(y), w: r2(w), h: r2(h), path, fill, fillRule };
}

function phoneLayout(sw: number, sh: number): MockLayout {
  const b = bezel(sw, sh, 0.055);
  const padX = b;
  const padTop = r2(b * 1.85);
  const padBottom = r2(b * 1.85);
  const outerW = r2(sw + padX * 2);
  const outerH = r2(sh + padTop + padBottom);
  const pillW = r2(Math.min(sw * 0.28, b * 3.2));
  const pillH = r2(Math.min(b * 0.36, padTop * 0.45));
  const pillX = r2((outerW - pillW) / 2);
  const pillY = r2((padTop - pillH) / 2);
  const barW = r2(Math.min(sw * 0.36, sw));
  const barH = r2(Math.max(3, b * 0.1));
  const barX = r2((outerW - barW) / 2);
  const barY = r2(padTop + sh + (padBottom - barH) / 2);
  return {
    kind: "phone",
    outerW,
    outerH,
    screenX: padX,
    screenY: padTop,
    screenW: sw,
    screenH: sh,
    parts: [
      part("Корпус", 0, 0, outerW, outerH, frame(0, 0, outerW, outerH, r2(b * 1.35), { x: padX, y: padTop, w: sw, h: sh, r: r2(b * 0.65) }), "#1C1C1E", "evenodd"),
      part("Камера", pillX, pillY, pillW, pillH, rrect(0, 0, pillW, pillH, pillH / 2), "#0E0E10"),
      part("Полоска", barX, barY, barW, barH, rrect(0, 0, barW, barH, barH / 2), "#5A5A5E"),
    ],
  };
}

function androidLayout(sw: number, sh: number): MockLayout {
  const b = bezel(sw, sh, 0.045);
  const pad = r2(b * 0.9);
  const outerW = r2(sw + pad * 2);
  const outerH = r2(sh + pad * 2);
  const cam = r2(Math.min(pad * 0.26, 8));
  return {
    kind: "android",
    outerW,
    outerH,
    screenX: pad,
    screenY: pad,
    screenW: sw,
    screenH: sh,
    parts: [
      part("Корпус", 0, 0, outerW, outerH, frame(0, 0, outerW, outerH, r2(b * 0.55), { x: pad, y: pad, w: sw, h: sh, r: r2(b * 0.25) }), "#202124", "evenodd"),
      part("Камера", r2(outerW / 2 - cam), r2(pad / 2 - cam), cam * 2, cam * 2, circle(cam, cam, cam), "#0E0E10"),
    ],
  };
}

function laptopLayout(sw: number, sh: number): MockLayout {
  const side = bezel(sw, sh, 0.035);
  const top = r2(side * 1.15);
  const chin = r2(side * 1.7);
  const overhang = r2(side * 1.5);
  const baseH = r2(side * 2.4);
  const lidW = r2(sw + side * 2);
  const lidH = r2(top + sh + chin);
  const outerW = r2(lidW + overhang * 2);
  const screenX = r2(overhang + side);
  return {
    kind: "laptop",
    outerW,
    outerH: r2(lidH + baseH),
    screenX,
    screenY: top,
    screenW: sw,
    screenH: sh,
    parts: [
      part(
        "Крышка",
        overhang,
        0,
        lidW,
        lidH,
        frame(0, 0, lidW, lidH, r2(side * 0.45), { x: side, y: top, w: sw, h: sh, r: r2(side * 0.2) }),
        "#2C2C2E",
        "evenodd",
      ),
      part("Основание", 0, lidH, outerW, baseH, `M${f(side)} 0L${f(outerW - side)} 0L${f(outerW)} ${f(baseH)}L0 ${f(baseH)}Z`, "#454548"),
    ],
  };
}

function monitorLayout(sw: number, sh: number): MockLayout {
  const side = bezel(sw, sh, 0.04);
  const top = side;
  const chin = r2(side * 1.45);
  const panelW = r2(sw + side * 2);
  const panelH = r2(top + sh + chin);
  const neckW = r2(clamp(sw * 0.07, 10, 26));
  const neckH = r2(side * 2);
  const footW = r2(clamp(sw * 0.36, 36, sw));
  const footH = r2(Math.max(6, side * 0.45));
  return {
    kind: "monitor",
    outerW: panelW,
    outerH: r2(panelH + neckH + footH),
    screenX: side,
    screenY: top,
    screenW: sw,
    screenH: sh,
    parts: [
      part("Корпус", 0, 0, panelW, panelH, frame(0, 0, panelW, panelH, r2(side * 0.35), { x: side, y: top, w: sw, h: sh, r: r2(side * 0.15) }), "#1A1A1A", "evenodd"),
      part("Ножка", r2((panelW - neckW) / 2), panelH, neckW, neckH, rrect(0, 0, neckW, neckH, 0), "#2E2E30"),
      part("Подставка", r2((panelW - footW) / 2), r2(panelH + neckH), footW, footH, rrect(0, 0, footW, footH, footH / 2), "#2E2E30"),
    ],
  };
}

function browserLayout(sw: number, sh: number): MockLayout {
  const border = bezel(sw, sh, 0.02);
  const bar = r2(clamp(Math.min(sw, sh) * 0.09, 22, 40));
  const outerW = r2(sw + border * 2);
  const outerH = r2(sh + bar + border);
  const dot = r2(Math.min(4.5, bar * 0.16));
  const gap = r2(dot * 1.15);
  const dotsW = r2(dot * 6 + gap * 2);
  const dotColors = ["#E15B5B", "#E2B34A", "#5EBE6E"];
  const dotParts = dotColors.map((fill, i) => {
    const cx = r2(border + dot + i * (dot * 2 + gap));
    const x = r2(cx - dot);
    const y = r2(bar / 2 - dot);
    return part("Кнопка", x, y, dot * 2, dot * 2, circle(dot, dot, dot), fill);
  });
  const addrX = r2(border + dotsW);
  const addrH = r2(bar * 0.52);
  const addrW = r2(Math.max(8, outerW - addrX - border));
  const addrY = r2((bar - addrH) / 2);
  return {
    kind: "browser",
    outerW,
    outerH,
    screenX: border,
    screenY: bar,
    screenW: sw,
    screenH: sh,
    parts: [
      part("Окно", 0, 0, outerW, outerH, frame(0, 0, outerW, outerH, r2(border * 0.8), { x: border, y: bar, w: sw, h: sh, r: 0 }), "#E4E4E7", "evenodd"),
      ...dotParts,
      part("Адрес", addrX, addrY, addrW, addrH, rrect(0, 0, addrW, addrH, addrH / 2), "#FFFFFF"),
    ],
  };
}

/** Рамка вокруг уже известного экрана. Размер экрана не меняется. */
export function mockupLayout(kind: DeviceKind, screenW: number, screenH: number): MockLayout | null {
  const sw = r2(screenW);
  const sh = r2(screenH);
  if (!(sw >= 8 && sh >= 8) || !DEVICE_KINDS.includes(kind)) return null;
  if (kind === "phone") return phoneLayout(sw, sh);
  if (kind === "android") return androidLayout(sw, sh);
  if (kind === "laptop") return laptopLayout(sw, sh);
  if (kind === "monitor") return monitorLayout(sw, sh);
  return browserLayout(sw, sh);
}

export function mockupTarget(ix: NodeIndex, selected: string[]): { node: NodeData | null; locked: boolean } {
  let locked = false;
  for (const id of selected) {
    const n = ix.byId[id];
    if (!n || (n.type !== "frame" && n.type !== "image")) continue;
    if (n.locked) {
      locked = true;
      continue;
    }
    return { node: n, locked: false };
  }
  return { node: null, locked };
}

/** Обернуть фрейм или картинку. Содержимое не масштабируется и не обрезается. Один шаг undo. */
export function wrapInMockup(doc: Y.Doc, nodeId: string, kind: DeviceKind, stopUndo?: () => void): string | null {
  const ix = freshIndex(doc);
  const n = ix.byId[nodeId];
  if (!n || !n.parentId || n.locked || (n.type !== "frame" && n.type !== "image")) return null;
  const lay = mockupLayout(kind, n.w, n.h);
  if (!lay) return null;
  const groupId = newId();
  const group = defaultNode("group", {
    id: groupId,
    parentId: n.parentId,
    index: n.index,
    name: DEVICE_LABEL[kind],
    x: r2(n.x - lay.screenX),
    y: r2(n.y - lay.screenY),
    w: lay.outerW,
    h: lay.outerH,
    pluginKind: "mockup",
    mockDevice: kind,
  });
  const keys = indicesBetween(null, null, lay.parts.length + 1);
  const parts = lay.parts.map((p, i) =>
    defaultNode("vector", {
      parentId: groupId,
      index: keys[i],
      name: p.name,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      path: p.path,
      fillRule: p.fillRule ?? "nonzero",
      fills: [{ type: "solid", color: p.fill }],
      strokes: [],
    }),
  );
  commitLocal(
    doc,
    () => {
      insertNodes(doc, [group, ...parts]);
      moveNode(doc, nodeId, groupId, keys[lay.parts.length]);
      updateNodes(doc, { [nodeId]: { x: lay.screenX, y: lay.screenY, rotation: n.rotation } });
    },
    stopUndo,
  );
  return groupId;
}
