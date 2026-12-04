// Холст, волна 5, п.52: шаблон → узлы дизайна (Yjs, канон SCHEMA §2). x/y детей — относительно фрейма.
// Секция шаблона = фрейм с заливкой и clipContent; подписи прямоугольников — отдельные тексты по центру.
import * as Y from "yjs";
import {
  DEFAULT_TEXT_STYLE,
  defaultNode,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  type NodeData,
} from "../canvas-ydoc";
import { wrapText, textWidth, type Block, type CanvasTemplate } from "./catalog";

const INK = "#1E1E1E";
const FONT = DEFAULT_TEXT_STYLE.fontFamily;

export type DesignBuildOpts = { pageId: string; dx?: number; dy?: number; afterIndex?: string | null };

function solid(color: string) {
  return [{ type: "solid" as const, color: color.toUpperCase() }];
}

function textNode(b: { x: number; y: number; w: number; text: string; fontSize: number; bold?: boolean; color?: string; align?: "left" | "center" }, parentId: string): NodeData {
  const lines = wrapText(b.text, b.w, b.fontSize);
  return defaultNode("text", {
    parentId,
    name: b.text.slice(0, 40),
    x: b.x,
    y: b.y,
    w: b.w,
    h: Math.ceil(lines.length * b.fontSize * 1.3),
    text: b.text,
    textAutoResize: "height",
    style: { ...DEFAULT_TEXT_STYLE, fontFamily: FONT, fontSize: b.fontSize, fontWeight: b.bold ? 700 : 400, align: b.align ?? "left", color: (b.color ?? INK).toUpperCase() },
  });
}

export function buildDesignNodes(tpl: CanvasTemplate, opts: DesignBuildOpts): { nodes: NodeData[]; rootIds: string[] } {
  const dx = Math.round(opts.dx ?? 0);
  const dy = Math.round(opts.dy ?? 0);
  const frames = new Map<string, NodeData>();
  const top: NodeData[] = [];
  const kids = new Map<string, NodeData[]>();
  const push = (parentKey: string | undefined, n: NodeData) => {
    if (parentKey && frames.has(parentKey)) kids.get(parentKey)!.push(n);
    else top.push(n);
  };
  for (const b of tpl.blocks) {
    if (b.t !== "frame") continue;
    const f = defaultNode("frame", { parentId: opts.pageId, name: b.name, x: b.x + dx, y: b.y + dy, w: b.w, h: b.h, fills: b.fill ? solid(b.fill) : [], cornerRadius: [0, 0, 0, 0], clipContent: true });
    frames.set(b.key, f);
    kids.set(b.key, []);
    top.push(f);
  }
  const rel = (b: Block & { in?: string }) => {
    const f = b.in ? frames.get(b.in) : undefined;
    return f ? { ox: f.x, oy: f.y, parentId: f.id } : { ox: 0, oy: 0, parentId: opts.pageId };
  };
  for (const b of tpl.blocks) {
    if (b.t === "frame") continue;
    const { ox, oy, parentId } = rel(b);
    // абсолютная позиция в странице → локальная в родителе (у фрейма x/y уже со сдвигом dx/dy)
    const ax = (v: number) => (parentId === opts.pageId ? v + dx : v + dx - ox);
    const ay = (v: number) => (parentId === opts.pageId ? v + dy : v + dy - oy);
    if (b.t === "text") {
      push(b.in, textNode({ ...b, x: ax(b.x), y: ay(b.y) }, parentId));
      continue;
    }
    if (b.t === "arrow") {
      const x = Math.min(b.x1, b.x2);
      const y = Math.min(b.y1, b.y2);
      push(
        b.in,
        defaultNode("arrow", {
          parentId,
          x: ax(x),
          y: ay(y),
          w: Math.abs(b.x2 - b.x1),
          h: Math.abs(b.y2 - b.y1),
          points: [
            { x: b.x1 - x, y: b.y1 - y },
            { x: b.x2 - x, y: b.y2 - y },
          ],
          strokes: [{ color: (b.color ?? INK).toUpperCase(), width: 2, align: "center" }],
          endHead: "arrow",
        }),
      );
      continue;
    }
    if (b.t === "sticky") {
      push(
        b.in,
        defaultNode("sticky", { parentId, x: ax(b.x), y: ay(b.y), w: b.w, h: b.h, fills: solid(b.fill), text: b.text, name: b.text.slice(0, 40) }),
      );
      continue;
    }
    const shape = defaultNode(b.t === "ellipse" ? "ellipse" : "rect", {
      parentId,
      x: ax(b.x),
      y: ay(b.y),
      w: b.w,
      h: b.h,
      fills: solid(b.fill),
      strokes: b.stroke && b.stroke !== b.fill ? [{ color: b.stroke.toUpperCase(), width: b.t === "rect" && b.dashed ? 2 : 1, align: "inside", ...(b.t === "rect" && b.dashed ? { dash: [8, 6] } : {}) }] : [],
      cornerRadius: b.t === "rect" && b.radius ? [b.radius, b.radius, b.radius, b.radius] : [0, 0, 0, 0],
    });
    push(b.in, shape);
    if (b.text) {
      const fs = b.fontSize ?? 20;
      const lines = wrapText(b.text, b.w - 20, fs);
      const h = Math.ceil(lines.length * fs * 1.3);
      const w = Math.min(b.w - 20, Math.max(...lines.map((l) => textWidth(l, fs))) + 8);
      const t = textNode({ x: 0, y: 0, w, text: b.text, fontSize: fs, color: b.color, align: "center" }, parentId);
      t.x = shape.x + (b.w - w) / 2;
      t.y = shape.y + (b.h - h) / 2;
      push(b.in, t);
    }
  }
  // индексы: верхний уровень — поверх содержимого страницы, дети — по порядку в фрейме
  const topIdx = indicesBetween(opts.afterIndex ?? null, null, top.length);
  top.forEach((n, i) => (n.index = topIdx[i]));
  const nodes: NodeData[] = [...top];
  for (const [key, list] of kids) {
    const idx = indicesBetween(null, null, list.length);
    list.forEach((n, i) => (n.index = idx[i]));
    nodes.push(...list);
    void key;
  }
  return { nodes, rootIds: top.map((n) => n.id) };
}

/** Новый дизайн-файл из шаблона: Y.Doc со страницей «Страница 1» и содержимым шаблона (отступ 120 от начала). */
export function designDocFromTemplate(tpl: CanvasTemplate): Uint8Array {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const { nodes } = buildDesignNodes(tpl, { pageId, dx: 120, dy: 120 });
  insertNodes(doc, nodes, "init");
  return Y.encodeStateAsUpdate(doc);
}
