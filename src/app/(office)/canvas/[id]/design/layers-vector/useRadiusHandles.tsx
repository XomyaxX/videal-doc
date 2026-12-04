"use client";

/**
 * Четыре ручки скругления у выделенного прямоугольника, фрейма или картинки.
 * Оверлей: трансформер, попадание и перетаскивание узла в DesignHost не патчатся.
 */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Circle, Group } from "react-konva";
import type * as Y from "yjs";
import { LOCAL_ORIGIN, absMatrix, apply, invert, updateNodes, type Mat, type NodeData, type NodeIndex, type Point } from "@/lib/canvas-ydoc";
import { toWorld, type View } from "../geom";
import { flipLocal } from "@/lib/canvas-design/layers-vector/shape-edit";
import {
  pickRadiusHandle,
  radiusDrag,
  radiusHandleLocal,
  radiusPatch,
  readRadii,
  type Radii,
  type RadiusCorner,
} from "@/lib/canvas-design/layers-vector/radius-handles";

type Drag = { corner: RadiusCorner; id: string; radii0: Radii; held: boolean };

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

function activeBox(s: Snap): NodeData | null {
  if (s.readOnly || s.space || s.suspended || s.tool !== "select" || s.selected.length !== 1) return null;
  const n = s.ix.byId[s.selected[0]];
  if (!n || n.locked || (n.type !== "rect" && n.type !== "frame" && n.type !== "image")) return null;
  if (!(n.w > 1) || !(n.h > 1)) return null;
  if (!onPage(s.ix, n.id, s.pageId)) return null;
  return n;
}

function visPoint(n: NodeData, m: Mat, p: Point): Point {
  return apply(m, flipLocal(p, n.w, n.h, n.flipX === true, n.flipY === true));
}

function layoutOf(n: NodeData, ix: NodeIndex, viewScale: number) {
  const radii = readRadii(n);
  const scale = viewScale || 1;
  const m = absMatrix(ix, n.id);
  const inset = 14 / scale;
  const corners = ([0, 1, 2, 3] as const).map((corner) => {
    const local = radiusHandleLocal(n.w, n.h, corner, radii[corner], inset);
    const world = visPoint(n, m, local);
    return { corner, x: world.x, y: world.y };
  });
  return { corners, radii };
}

function nearRadii(a: Radii, b: Radii) {
  return a.every((v, i) => Math.abs(v - b[i]) < 0.015);
}

export function useRadiusHandles(p: {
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
    const write = (n: NodeData, drag: Drag, next: Radii) => {
      if (nearRadii(readRadii(n), next)) return;
      if (!drag.held) {
        drag.held = true;
        snap.current.holdUndo();
      }
      updateNodes(snap.current.doc, { [n.id]: radiusPatch(next) }, LOCAL_ORIGIN);
    };
    const down = (e: PointerEvent) => {
      if (e.defaultPrevented || e.button !== 0 || menuOpen() || !onCanvas(e.target) || dragRef.current) return;
      const s = snap.current;
      const n = activeBox(s);
      if (!n) return;
      const world = worldFrom(e);
      const lay = world && layoutOf(n, s.ix, s.view.scale || 1);
      if (!world || !lay) return;
      const corner = pickRadiusHandle(world, lay.corners, s.view.scale || 1);
      if (corner === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dragRef.current = { corner, id: n.id, radii0: lay.radii, held: false };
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
      if (!n || (n.type !== "rect" && n.type !== "frame" && n.type !== "image") || s.space || s.tool !== "select" || s.readOnly) {
        endDrag();
        return;
      }
      const local = flipLocal(apply(invert(absMatrix(s.ix, n.id)), world), n.w, n.h, n.flipX === true, n.flipY === true);
      write(n, drag, radiusDrag(n.w, n.h, drag.radii0, drag.corner, local));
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

  const live = activeBox({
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
  const overlay = lay ? (
    <Group listening={false}>
      {lay.corners.map((c) => (
        <Circle key={c.corner} x={c.x} y={c.y} radius={arm} stroke={p.color} strokeWidth={sw} fill="#ffffff" listening={false} />
      ))}
    </Group>
  ) : null;
  return { overlay };
}
