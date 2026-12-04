"use client";

/**
 * Ручки count и ratio у выделенного многоугольника или звезды.
 * Оверлей: трансформер, попадание и перетаскивание узла в DesignHost не патчатся.
 * Жест пишет документ сразу, а undo держит одну пачку, пока кнопка не отпущена.
 */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Circle, Group, Line, Rect } from "react-konva";
import type * as Y from "yjs";
import { LOCAL_ORIGIN, absMatrix, apply, invert, updateNodes, type NodeData, type NodeIndex, type Point } from "@/lib/canvas-ydoc";
import { toWorld, type View } from "../geom";
import { polygonVertices } from "@/lib/canvas-design/layers-vector/shapes";
import {
  countAfterDrag,
  countAxis,
  countHandlePoint,
  flipLocal,
  pickShapeHandle,
  polygonRatioAt,
  polygonRatioHandle,
  readShapeCount,
  shapeCountPatch,
  shapeRatio,
  shapeRatioPatch,
  starInnerRay,
  starRatioAlong,
} from "@/lib/canvas-design/layers-vector/shape-edit";

type Drag =
  | { kind: "count"; id: string; start: number; axis: Point; x0: number; y0: number; held: boolean }
  | { kind: "ratio"; id: string; held: boolean };

type Snap = {
  doc: Y.Doc;
  ix: NodeIndex;
  pageId: string;
  selected: string[];
  readOnly: boolean;
  view: View;
  tool: string;
  space: boolean;
  suspended: boolean;
  holdUndo: () => void;
  releaseUndo: () => void;
};

function onPage(ix: NodeIndex, id: string, pageId: string): boolean {
  let cur: NodeData | undefined = ix.byId[id];
  for (let i = 0; cur && i < 1000; i++) {
    if (cur.id === pageId) return true;
    if (cur.type === "page") return false;
    cur = cur.parentId ? ix.byId[cur.parentId] : undefined;
  }
  return false;
}

function activeNode(s: Snap): NodeData | null {
  if (s.readOnly || s.space || s.suspended || s.tool !== "select" || s.selected.length !== 1) return null;
  const n = s.ix.byId[s.selected[0]];
  if (!n || n.locked || (n.type !== "polygon" && n.type !== "star")) return null;
  if (!(n.w > 1) || !(n.h > 1)) return null;
  if (!onPage(s.ix, n.id, s.pageId)) return null;
  return n;
}

function renderedVertices(n: NodeData): Point[] {
  if (n.type === "polygon" && n.points && n.points.length >= 3) return n.points;
  return polygonVertices({
    type: n.type,
    w: n.w,
    h: n.h,
    sides: n.type === "polygon" ? readShapeCount(n) : undefined,
    starPoints: n.type === "star" ? readShapeCount(n) : undefined,
    innerRadius: n.type === "star" ? shapeRatio(n) : undefined,
  });
}

type Layout = {
  countW: Point;
  ratioW: Point;
  vertexW: Point;
  centerW: Point;
  vertex: Point;
  center: Point;
};

function layoutOf(n: NodeData, ix: NodeIndex, viewScale: number): Layout | null {
  const pts = renderedVertices(n);
  if (pts.length < (n.type === "star" ? 2 : 3)) return null;
  const scale = viewScale || 1;
  const m = absMatrix(ix, n.id);
  const center = { x: n.w / 2, y: n.h / 2 };
  const vertex = pts[0];
  const vis = (p: Point) => apply(m, flipLocal(p, n.w, n.h, n.flipX === true, n.flipY === true));
  const centerW = vis(center);
  const vertexW = vis(vertex);
  const ratioL = n.type === "star" ? pts[1] : polygonRatioHandle(vertex, center, shapeRatio(n));
  return {
    countW: countHandlePoint(vertexW, centerW, 16 / scale),
    ratioW: vis(ratioL),
    vertexW,
    centerW,
    vertex,
    center,
  };
}

function sameCount(n: NodeData, count: number): boolean {
  return readShapeCount(n) === count;
}

function sameRatio(n: NodeData, ratio: number): boolean {
  const next = shapeRatioPatch(n.type, ratio);
  const key = n.type === "star" ? "innerRadius" : "cornerRatio";
  const want = next[key];
  return typeof want === "number" && Math.abs(shapeRatio(n) - want) < 5e-5;
}

export function useShapeHandles(p: {
  doc: Y.Doc;
  ix: NodeIndex;
  pageId: string;
  selected: string[];
  readOnly: boolean;
  view: View;
  tool: string;
  space: boolean;
  suspended: boolean;
  wrapRef: RefObject<HTMLDivElement | null>;
  color: string;
  holdUndo: () => void;
  releaseUndo: () => void;
}) {
  const { wrapRef } = p;
  const dragRef = useRef<Drag | null>(null);
  const snap = useRef<Snap>({
    doc: p.doc,
    ix: p.ix,
    pageId: p.pageId,
    selected: p.selected,
    readOnly: p.readOnly,
    view: p.view,
    tool: p.tool,
    space: p.space,
    suspended: p.suspended,
    holdUndo: p.holdUndo,
    releaseUndo: p.releaseUndo,
  });

  useEffect(() => {
    const s = snap.current;
    s.doc = p.doc;
    s.ix = p.ix;
    s.pageId = p.pageId;
    s.selected = p.selected;
    s.readOnly = p.readOnly;
    s.view = p.view;
    s.tool = p.tool;
    s.space = p.space;
    s.suspended = p.suspended;
    s.holdUndo = p.holdUndo;
    s.releaseUndo = p.releaseUndo;
  });

  useEffect(() => {
    const worldFrom = (e: { clientX: number; clientY: number }): Point | null => {
      const el = wrapRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return toWorld(snap.current.view, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    const onCanvas = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest(".konvajs-content"));
    const menuOpen = () => Boolean(document.querySelector("[data-testid=design-context-menu]"));
    const endDrag = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag?.held) snap.current.releaseUndo();
    };
    const write = (n: NodeData, drag: Drag, value: number) => {
      if (drag.kind === "count") {
        const count = countAfterDrag(drag.start, value);
        if (sameCount(n, count)) return;
        if (!drag.held) {
          drag.held = true;
          snap.current.holdUndo();
        }
        updateNodes(snap.current.doc, { [n.id]: shapeCountPatch(n.type, count) }, LOCAL_ORIGIN);
        return;
      }
      if (sameRatio(n, value)) return;
      if (!drag.held) {
        drag.held = true;
        snap.current.holdUndo();
      }
      updateNodes(snap.current.doc, { [n.id]: shapeRatioPatch(n.type, value) }, LOCAL_ORIGIN);
    };
    const down = (e: PointerEvent) => {
      if (e.defaultPrevented || e.button !== 0 || menuOpen() || !onCanvas(e.target) || dragRef.current) return;
      const s = snap.current;
      const n = activeNode(s);
      if (!n) return;
      const world = worldFrom(e);
      const lay = world && layoutOf(n, s.ix, s.view.scale || 1);
      if (!world || !lay) return;
      const kind = pickShapeHandle(
        world,
        [
          { kind: "count", x: lay.countW.x, y: lay.countW.y },
          { kind: "ratio", x: lay.ratioW.x, y: lay.ratioW.y },
        ],
        s.view.scale || 1,
      );
      if (!kind) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (kind === "count") {
        dragRef.current = {
          kind,
          id: n.id,
          start: readShapeCount(n),
          axis: countAxis(lay.vertexW, lay.centerW),
          x0: world.x,
          y0: world.y,
          held: false,
        };
        return;
      }
      dragRef.current = { kind, id: n.id, held: false };
    };
    const move = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const world = worldFrom(e);
      if (!world) return;
      e.preventDefault();
      e.stopPropagation();
      const s = snap.current;
      const n = s.ix.byId[drag.id];
      if (!n || (n.type !== "polygon" && n.type !== "star") || s.space || s.tool !== "select" || s.readOnly) {
        endDrag();
        return;
      }
      if (drag.kind === "count") {
        const along = (world.x - drag.x0) * drag.axis.x + (world.y - drag.y0) * drag.axis.y;
        write(n, drag, along * (s.view.scale || 1));
        return;
      }
      const local = flipLocal(apply(invert(absMatrix(s.ix, n.id)), world), n.w, n.h, n.flipX === true, n.flipY === true);
      if (n.type === "star") {
        const ray = starInnerRay(n.w, n.h, readShapeCount(n));
        write(n, drag, starRatioAlong(local, ray.center, ray.outer));
        return;
      }
      const lay = layoutOf(n, s.ix, s.view.scale || 1);
      if (!lay) return;
      write(n, drag, polygonRatioAt(local, lay.vertex, lay.center));
    };
    const up = (e: PointerEvent) => {
      if (!dragRef.current) return;
      e.preventDefault();
      endDrag();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      if (dragRef.current?.held) snap.current.releaseUndo();
      dragRef.current = null;
    };
  }, [wrapRef]);

  const live = activeNode({
    doc: p.doc,
    ix: p.ix,
    pageId: p.pageId,
    selected: p.selected,
    readOnly: p.readOnly,
    view: p.view,
    tool: p.tool,
    space: p.space,
    suspended: p.suspended,
    holdUndo: p.holdUndo,
    releaseUndo: p.releaseUndo,
  });
  const lay = live ? layoutOf(live, p.ix, p.view.scale || 1) : null;
  const sw = 1 / (p.view.scale || 1);
  const arm = 4.5 / (p.view.scale || 1);
  const overlay =
    lay && live ? (
      <Group listening={false}>
        <Line
          points={[live.type === "star" ? lay.centerW.x : lay.vertexW.x, live.type === "star" ? lay.centerW.y : lay.vertexW.y, lay.ratioW.x, lay.ratioW.y]}
          stroke={p.color}
          strokeWidth={sw}
          listening={false}
        />
        <Rect
          x={lay.countW.x}
          y={lay.countW.y}
          offsetX={arm}
          offsetY={arm}
          width={arm * 2}
          height={arm * 2}
          stroke={p.color}
          strokeWidth={sw}
          fill="#ffffff"
          listening={false}
        />
        <Circle x={lay.ratioW.x} y={lay.ratioW.y} radius={arm} stroke={p.color} strokeWidth={sw} fill="#ffffff" listening={false} />
      </Group>
    ) : null;
  return { overlay };
}
