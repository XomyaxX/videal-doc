"use client";

/**
 * Ручки дуги у выделенного эллипса: старт, конец и внутренний радиус.
 * Оверлей, без правок трансформера и попадания DesignHost.
 * Пока кнопку держат, undo собирает жест в один шаг.
 */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Circle, Group, Line } from "react-konva";
import type * as Y from "yjs";
import { LOCAL_ORIGIN, absMatrix, apply, invert, updateNodes, type Mat, type NodeData, type NodeIndex, type Point } from "@/lib/canvas-ydoc";
import { toWorld, type View } from "../geom";
import { flipLocal } from "@/lib/canvas-design/layers-vector/shape-edit";
import {
  arcAngleDeg,
  arcFromStartDrag,
  arcPoint,
  arcRatioPatch,
  arcStartPatch,
  arcSweepPatch,
  arcTangent,
  pickArcHandle,
  ratioAlongRay,
  readArc,
  sweepFromEnd,
  type ArcHandle,
} from "@/lib/canvas-design/layers-vector/ellipse-arc";

type Drag = { kind: ArcHandle; id: string; start0: number; sweep0: number; held: boolean };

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

function activeEllipse(s: Snap): NodeData | null {
  if (s.readOnly || s.space || s.suspended || s.tool !== "select" || s.selected.length !== 1) return null;
  const n = s.ix.byId[s.selected[0]];
  if (!n || n.locked || n.type !== "ellipse") return null;
  if (!(n.w > 1) || !(n.h > 1)) return null;
  if (!onPage(s.ix, n.id, s.pageId)) return null;
  return n;
}

function visPoint(n: NodeData, m: Mat, p: Point): Point {
  return apply(m, flipLocal(p, n.w, n.h, n.flipX === true, n.flipY === true));
}

function visVec(n: NodeData, m: Mat, v: Point): Point {
  const x = n.flipX === true ? -v.x : v.x;
  const y = n.flipY === true ? -v.y : v.y;
  return { x: m[0] * x + m[2] * y, y: m[1] * x + m[3] * y };
}

function layoutOf(n: NodeData, ix: NodeIndex, viewScale: number) {
  const arc = readArc(n);
  const scale = viewScale || 1;
  const m = absMatrix(ix, n.id);
  const startL = arcPoint(n.w, n.h, arc.start, 1);
  const endL = arcPoint(n.w, n.h, arc.start + arc.sweep, 1);
  const ratioL = arcPoint(n.w, n.h, arc.start + arc.sweep / 2, arc.ratio);
  const centerL = { x: n.w / 2, y: n.h / 2 };
  let endW = visPoint(n, m, endL);
  const startW = visPoint(n, m, startL);
  if (Math.hypot(endW.x - startW.x, endW.y - startW.y) * scale < 12) {
    const t = visVec(n, m, arcTangent(n.w, n.h, arc.start + arc.sweep));
    const len = Math.hypot(t.x, t.y) || 1;
    const k = 14 / scale / len;
    endW = { x: endW.x + t.x * k, y: endW.y + t.y * k };
  }
  return { startW, endW, ratioW: visPoint(n, m, ratioL), centerW: visPoint(n, m, centerL), arc };
}

function near(a: number, b: number) {
  return Math.abs(a - b) < 0.015;
}

export function useEllipseArc(p: {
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
    const hold = (drag: Drag) => {
      if (drag.held) return;
      drag.held = true;
      snap.current.holdUndo();
    };
    const write = (n: NodeData, drag: Drag, patch: Partial<NodeData>) => {
      const cur = readArc(n);
      const start = typeof patch.arcStart === "number" ? patch.arcStart : cur.start;
      const sweep = typeof patch.arcSweep === "number" ? patch.arcSweep : cur.sweep;
      const ratio = typeof patch.arcRatio === "number" ? patch.arcRatio : cur.ratio;
      if (near(cur.start, start) && near(cur.sweep, sweep) && near(cur.ratio, ratio)) return;
      hold(drag);
      updateNodes(snap.current.doc, { [n.id]: patch }, LOCAL_ORIGIN);
    };
    const down = (e: PointerEvent) => {
      if (e.defaultPrevented || e.button !== 0 || menuOpen() || !onCanvas(e.target) || dragRef.current) return;
      const s = snap.current;
      const n = activeEllipse(s);
      if (!n) return;
      const world = worldFrom(e);
      const lay = world && layoutOf(n, s.ix, s.view.scale || 1);
      if (!world || !lay) return;
      const kind = pickArcHandle(
        world,
        [
          { kind: "start", x: lay.startW.x, y: lay.startW.y },
          { kind: "end", x: lay.endW.x, y: lay.endW.y },
          { kind: "ratio", x: lay.ratioW.x, y: lay.ratioW.y },
        ],
        s.view.scale || 1,
      );
      if (!kind) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dragRef.current = { kind, id: n.id, start0: lay.arc.start, sweep0: lay.arc.sweep, held: false };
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
      if (!n || n.type !== "ellipse" || s.space || s.tool !== "select" || s.readOnly) {
        endDrag();
        return;
      }
      const local = flipLocal(apply(invert(absMatrix(s.ix, n.id)), world), n.w, n.h, n.flipX === true, n.flipY === true);
      if (drag.kind === "ratio") {
        const center = { x: n.w / 2, y: n.h / 2 };
        const outer = arcPoint(n.w, n.h, drag.start0 + drag.sweep0 / 2, 1);
        write(n, drag, arcRatioPatch(ratioAlongRay(local, center, outer)));
        return;
      }
      const pointer = arcAngleDeg(local, n.w, n.h);
      if (drag.kind === "end") {
        write(n, drag, arcSweepPatch(sweepFromEnd(drag.start0, pointer, drag.sweep0)));
        return;
      }
      const next = arcFromStartDrag(drag.start0, drag.sweep0, pointer);
      write(n, drag, { ...arcStartPatch(next.start), ...arcSweepPatch(next.sweep) });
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

  const live = activeEllipse({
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
        <Line points={[lay.centerW.x, lay.centerW.y, lay.ratioW.x, lay.ratioW.y]} stroke={p.color} strokeWidth={sw} listening={false} />
        <Circle x={lay.startW.x} y={lay.startW.y} radius={arm} stroke={p.color} strokeWidth={sw} fill="#ffffff" listening={false} />
        <Circle x={lay.endW.x} y={lay.endW.y} radius={arm} stroke={p.color} strokeWidth={sw} fill="#ffffff" listening={false} />
        <Circle x={lay.ratioW.x} y={lay.ratioW.y} radius={arm * 0.8} stroke={p.color} strokeWidth={sw} fill="#ffffff" listening={false} />
      </Group>
    ) : null;
  return { overlay };
}
