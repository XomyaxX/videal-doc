"use client";

/** Перо (P), карандаш (Shift+P), многоугольник (Y) и звезда (без хоткея: S — «Срез» C). Кнопки — в панели C (registerToolbarItem в DesignHost). */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { Circle, Group, Line, Path, Rect } from "react-konva";
import type * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  absMatrix,
  ancestors,
  apply,
  buildIndex,
  defaultNode,
  deleteNodes,
  docToSnapshot,
  fitGroup,
  indexBetween,
  insertNodes,
  invert,
  lastChildIndex,
  localFromAbs,
  localMatrix,
  mul,
  updateNodes,
  type Mat,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { containerAt, deltaToParent, toWorld, type View } from "../geom";
import { PENCIL_SCREEN_PX, pencilToPath } from "@/lib/canvas-design/layers-vector/simplify";
import { penDraftKey, penKeyFocusRoute, redoAnchor, shouldBlurOnCanvasDown, undoAnchor, type FocusDesc } from "@/lib/canvas-design/layers-vector/pen-keys";
import { DEFAULT_PEN_STYLE, backgroundAt, getPenStyle, resolvePenStroke, subscribePenStyle } from "@/lib/canvas-design/layers-vector/pen-style";
import {
  POLYGON_SIDES,
  STAR_INNER,
  STAR_POINTS,
  addAnchor,
  closeDraft,
  draftToPath,
  emptyDraft,
  insertEdge,
  moveAnchor,
  moveHandle,
  nearFirst,
  pathToDraft,
  penBounds,
  pickPen,
  removeAnchor,
  scaleDraft,
  setLastOut,
  shapeBox,
  type PenAnchor,
  type PenDraft,
  type Vec,
} from "@/lib/canvas-design/layers-vector/pen";

export type VectorDrawMode = "pen" | "pencil" | "polygon" | "star" | "edit";

type PenDrag =
  | { kind: "new-handle"; i: number; moved: boolean }
  | { kind: "anchor" | "in" | "out"; i: number; moved: boolean }
  | { kind: "box"; a: Vec; b: Vec; shift: boolean; parentId: string; moved: boolean }
  | { kind: "pencil"; moved: boolean };

type Snap = {
  mode: VectorDrawMode | null;
  draft: PenDraft;
  editId: string | null;
  sel: number | null;
  readOnly: boolean;
  space: boolean;
  tool: string;
  view: View;
  pageId: string;
  ix: NodeIndex;
  doc: Y.Doc;
  color: string;
  themeBg: string;
  setSelected: (ids: string[]) => void;
  stopCapturing: () => void;
  onArm: () => void;
  finishForTool: () => void;
  /** Кнопки в cv-dock (QA P2-6): то же, что P / Shift+P / Y / S. */
  arm: (next: VectorDrawMode) => void;
};

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** B1: элемент с фокусом → описание для penKeyFocusRoute / shouldBlurOnCanvasDown. */
function focusDesc(t: EventTarget | Element | null): FocusDesc {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return null;
  return { tag: el.tagName, editable: el.isContentEditable, penControl: Boolean(el.closest?.("[data-pen-style-control]")) };
}

/** B1: клик по холсту в режиме рисования (pointerdown гасится) — сами забираем фокус у поля. */
function releaseTypingFocus() {
  const a = document.activeElement as HTMLElement | null;
  if (a && a !== document.body && shouldBlurOnCanvasDown(focusDesc(a))) a.blur();
}

function menuOpen() {
  return Boolean(document.querySelector("[data-testid=design-context-menu]"));
}

function onCanvas(t: EventTarget | null) {
  return t instanceof Element && Boolean(t.closest(".konvajs-content"));
}

function loadNodeDraft(n: NodeData): PenDraft | null {
  if (typeof n.path !== "string" || !n.path) return null;
  const d = pathToDraft(n.path);
  if (!d) return null;
  const pw = typeof n.pathW === "number" && n.pathW !== 0 ? n.pathW : n.w || 1;
  const ph = typeof n.pathH === "number" && n.pathH !== 0 ? n.pathH : n.h || 1;
  const w = n.w || pw;
  const h = n.h || ph;
  if (Math.abs(w - pw) < 1e-9 && Math.abs(h - ph) < 1e-9) return d;
  return scaleDraft(d, w / pw, h / ph);
}

function toParentDraft(ix: NodeIndex, parentId: string, draft: PenDraft): PenDraft {
  const m = invert(absMatrix(ix, parentId));
  return {
    closed: draft.closed,
    anchors: draft.anchors.map((a) => {
      const p = apply(m, a);
      return {
        x: p.x,
        y: p.y,
        in: a.in ? deltaToParent(ix, parentId, a.in) : null,
        out: a.out ? deltaToParent(ix, parentId, a.out) : null,
      };
    }),
  };
}

function refit(doc: Y.Doc, id: string) {
  const cur = buildIndex(docToSnapshot(doc).nodes);
  const groups = ancestors(cur, id).filter((a) => cur.byId[a]?.type === "group");
  groups.sort((a, b) => ancestors(cur, b).length - ancestors(cur, a).length);
  for (const g of groups) fitGroup(doc, g);
}

function editTol(ix: NodeIndex, id: string, view: View) {
  const m = absMatrix(ix, id);
  const s = Math.hypot(m[0], m[1]) || 1;
  return 8 / (view.scale || 1) / s;
}

function matsClose(a: Mat, b: Mat) {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
}

export function useVectorDraw(p: {
  doc: Y.Doc;
  ix: NodeIndex;
  pageId: string;
  readOnly: boolean;
  view: View;
  tool: string;
  space: boolean;
  wrapRef: RefObject<HTMLDivElement | null>;
  setSelected: (ids: string[]) => void;
  editVectorRef: RefObject<(id: string) => void>;
  stopCapturing: () => void;
  onArm: () => void;
  color: string;
  /** Фон темы под страницей без заливки — для «авто»-цвета пера (волна 1, п.5). */
  themeBg: string;
}) {
  const [mode, setMode] = useState<VectorDrawMode | null>(null);
  const [draft, setDraft] = useState<PenDraft>(emptyDraft);
  const [editId, setEditId] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [box, setBox] = useState<{ a: Vec; b: Vec; shift: boolean } | null>(null);
  const [cursorPt, setCursorPt] = useState<Vec | null>(null);
  const dragRef = useRef<PenDrag | null>(null);
  // P2-03: снятые Ctrl+Z точки. Действуют, только пока черновик — ровно тот объект, что дала отмена/повтор;
  // любая другая правка (новая точка, коммит, выход) создаёт новый черновик, и стек сам становится неактуальным.
  const redoRef = useRef<{ for: PenDraft | null; stack: PenAnchor[] }>({ for: null, stack: [] });
  const pencilRef = useRef<Vec[] | null>(null);
  const [pencilPts, setPencilPts] = useState<Vec[] | null>(null);
  const previewMatRef = useRef<Mat | null>(null);
  const spaceHeld = useRef(false);
  const snap = useRef<Snap>({
    mode: null,
    draft: emptyDraft(),
    editId: null,
    sel: null,
    readOnly: p.readOnly,
    space: p.space,
    tool: p.tool,
    view: p.view,
    pageId: p.pageId,
    ix: p.ix,
    doc: p.doc,
    color: p.color,
    themeBg: p.themeBg,
    setSelected: p.setSelected,
    stopCapturing: p.stopCapturing,
    onArm: p.onArm,
    finishForTool: () => {},
    arm: () => {},
  });
  const { wrapRef, editVectorRef } = p;

  useEffect(() => {
    const L = snap.current;
    L.readOnly = p.readOnly;
    L.tool = p.tool;
    L.view = p.view;
    L.pageId = p.pageId;
    L.ix = p.ix;
    L.doc = p.doc;
    L.color = p.color;
    L.themeBg = p.themeBg;
    L.setSelected = p.setSelected;
    L.stopCapturing = p.stopCapturing;
    L.onArm = p.onArm;
    L.space = spaceHeld.current || p.space;
    L.mode = mode;
    L.draft = draft;
    L.editId = editId;
    L.sel = sel;
    if (previewMatRef.current && editId && p.ix.byId[editId] && matsClose(absMatrix(p.ix, editId), previewMatRef.current)) {
      previewMatRef.current = null;
    }
  });

  useEffect(() => {
    const worldFrom = (e: { clientX: number; clientY: number }): Vec | null => {
      const el = wrapRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return toWorld(snap.current.view, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    const clearMode = () => {
      dragRef.current = null;
      pencilRef.current = null;
      previewMatRef.current = null;
      setPencilPts(null);
      const L = snap.current;
      L.mode = null;
      L.editId = null;
      L.sel = null;
      L.draft = emptyDraft();
      setMode(null);
      setEditId(null);
      setSel(null);
      setDraft(emptyDraft());
      setBox(null);
      setCursorPt(null);
    };
    const commitPen = (exit: boolean) => {
      const L = snap.current;
      const cur = L.draft;
      if (cur.anchors.length < 2 || !L.pageId) {
        L.draft = emptyDraft();
        setDraft(emptyDraft());
        if (exit) clearMode();
        return;
      }
      const wb = penBounds(cur);
      if (!wb) return;
      const doc = L.doc;
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const parentId = containerAt(ix, L.pageId, { x: wb.x + wb.w / 2, y: wb.y + wb.h / 2 });
      const local = toParentDraft(ix, parentId, cur);
      const b = penBounds(local);
      if (!b) return;
      const x = round6(b.x);
      const y = round6(b.y);
      const w = round6(Math.max(1, b.w));
      const h = round6(Math.max(1, b.h));
      const closed = cur.closed;
      const node = defaultNode("vector", {
        parentId,
        index: indexBetween(lastChildIndex(ix, parentId), null),
        name: "Контур",
        x, y, w, h, rotation: 0,
        path: draftToPath(local, { x, y }),
        pathW: w,
        pathH: h,
        fills: closed ? [{ type: "solid", color: "#D9D9D9" }] : [],
        strokes: [{ ...resolvePenStroke(getPenStyle(), backgroundAt({ ix, containerId: parentId, themeBg: L.themeBg })), align: "center" }],
        closed,
      });
      L.stopCapturing();
      doc.transact(() => {
        insertNodes(doc, [node]);
        refit(doc, node.id);
      }, LOCAL_ORIGIN);
      L.setSelected([node.id]);
      L.draft = emptyDraft();
      setDraft(emptyDraft());
      setBox(null);
      if (exit) clearMode();
      else {
        L.mode = "pen";
        setMode("pen");
      }
    };
    const commitEdit = () => {
      const L = snap.current;
      const id = L.editId;
      const cur = L.draft;
      if (!id) return;
      const doc = L.doc;
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const n = ix.byId[id];
      if (!n || n.locked) {
        clearMode();
        return;
      }
      if (cur.anchors.length < 2) {
        const groups = ancestors(ix, id).filter((a) => ix.byId[a]?.type === "group");
        groups.sort((a, b) => ancestors(ix, b).length - ancestors(ix, a).length);
        L.stopCapturing();
        doc.transact(() => {
          deleteNodes(doc, [id]);
          for (const g of groups) fitGroup(doc, g);
        }, LOCAL_ORIGIN);
        clearMode();
        L.setSelected([]);
        return;
      }
      const b = penBounds(cur);
      if (!b) return;
      const x0 = round6(b.x);
      const y0 = round6(b.y);
      const w = round6(Math.max(1, b.w));
      const h = round6(Math.max(1, b.h));
      const shift: Mat = [1, 0, 0, 1, x0, y0];
      const pos = localFromAbs(ix, mul(absMatrix(ix, id), shift), n.parentId, w, h);
      const rebased: PenDraft = {
        closed: cur.closed,
        anchors: cur.anchors.map((a) => ({ x: a.x - x0, y: a.y - y0, in: a.in, out: a.out })),
      };
      L.stopCapturing();
      doc.transact(() => {
        updateNodes(doc, {
          [id]: { x: pos.x, y: pos.y, rotation: pos.rotation, w, h, path: draftToPath(cur, { x: x0, y: y0 }), pathW: w, pathH: h, closed: cur.closed },
        });
        refit(doc, id);
      }, LOCAL_ORIGIN);
      L.draft = rebased;
      setDraft(rebased);
      previewMatRef.current = absMatrix(buildIndex(docToSnapshot(doc).nodes), id);
    };
    const commitShape = (kind: "polygon" | "star", a: Vec, b: Vec, shift: boolean, parentId: string) => {
      const L = snap.current;
      const doc = L.doc;
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const parent = ix.byId[parentId] ? parentId : L.pageId;
      if (!parent) return;
      const dist = Math.hypot((b.x - a.x) * L.view.scale, (b.y - a.y) * L.view.scale);
      const rect = dist >= 3 ? shapeBox(a, b, shift) : { x: a.x, y: a.y, w: 100, h: 100 };
      const pos = localFromAbs(ix, localMatrix({ ...rect, rotation: 0 }), parent, rect.w, rect.h);
      const node = defaultNode(kind, {
        parentId: parent,
        index: indexBetween(lastChildIndex(ix, parent), null),
        name: kind === "polygon" ? "Многоугольник" : "Звезда",
        x: pos.x,
        y: pos.y,
        rotation: pos.rotation,
        w: round6(rect.w),
        h: round6(rect.h),
        fills: [{ type: "solid", color: "#D9D9D9" }],
        strokes: [{ color: "#111111", width: 1, align: "center" }],
        ...(kind === "polygon" ? { sides: POLYGON_SIDES } : { starPoints: STAR_POINTS, innerRadius: STAR_INNER }),
      });
      L.stopCapturing();
      doc.transact(() => {
        insertNodes(doc, [node]);
        refit(doc, node.id);
      }, LOCAL_ORIGIN);
      L.setSelected([node.id]);
      clearMode();
    };
    const commitPencil = (raw: Vec[]) => {
      const L = snap.current;
      if (raw.length < 2 || !L.pageId) return;
      const doc = L.doc;
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const parentId = containerAt(ix, L.pageId, raw[0]);
      const m = invert(absMatrix(ix, parentId));
      const local = raw.map((pt) => apply(m, pt));
      const made = pencilToPath(local, PENCIL_SCREEN_PX / (L.view.scale || 1));
      if (!made) return;
      const x = round6(made.x);
      const y = round6(made.y);
      const w = round6(made.w);
      const h = round6(made.h);
      const node = defaultNode("vector", {
        parentId,
        index: indexBetween(lastChildIndex(ix, parentId), null),
        name: "Карандаш",
        x, y, w, h, rotation: 0,
        path: made.d,
        pathW: w,
        pathH: h,
        fills: [],
        strokes: [{ ...resolvePenStroke(getPenStyle(), backgroundAt({ ix, containerId: parentId, themeBg: L.themeBg })), align: "center" }],
        closed: false,
      });
      L.stopCapturing();
      doc.transact(() => {
        insertNodes(doc, [node]);
        refit(doc, node.id);
      }, LOCAL_ORIGIN);
      L.setSelected([node.id]);
      L.mode = "pencil";
      setMode("pencil");
    };
    const arm = (next: VectorDrawMode) => {
      const L = snap.current;
      dragRef.current = null;
      pencilRef.current = null;
      setPencilPts(null);
      setBox(null);
      if (L.mode === "edit") commitEdit();
      else if (L.mode === "pen" && L.draft.anchors.length >= 2) commitPen(false);
      L.mode = next;
      L.editId = null;
      L.sel = null;
      L.draft = emptyDraft();
      setMode(next);
      setEditId(null);
      setSel(null);
      setDraft(emptyDraft());
      L.onArm();
    };
    snap.current.arm = (next: VectorDrawMode) => {
      if (snap.current.readOnly) return;
      arm(next);
    };
    snap.current.finishForTool = () => {
      const L = snap.current;
      if (L.mode === "pen" && L.draft.anchors.length >= 2) commitPen(true);
      else clearMode();
    };
    editVectorRef.current = (id: string) => {
      const L = snap.current;
      if (L.readOnly) return;
      const ix = buildIndex(docToSnapshot(L.doc).nodes);
      const n = ix.byId[id];
      if (!n || n.type !== "vector" || n.locked || !n.path) return;
      const loaded = loadNodeDraft(n);
      if (!loaded) return;
      dragRef.current = null;
      previewMatRef.current = null;
      L.mode = "edit";
      L.editId = id;
      L.draft = loaded;
      L.sel = null;
      setMode("edit");
      setEditId(id);
      setDraft(loaded);
      setSel(null);
      setBox(null);
      L.onArm();
      L.setSelected([id]);
    };

    let swallowMouse = false;
    const drawing = () => {
      const L = snap.current;
      return Boolean(L.mode) && !L.readOnly && !L.space && L.tool === "select" && !menuOpen();
    };
    const down = (e: PointerEvent) => {
      if (!drawing() || e.button !== 0 || !onCanvas(e.target)) return;
      releaseTypingFocus();
      const world = worldFrom(e);
      if (!world) return;
      e.preventDefault();
      e.stopPropagation();
      swallowMouse = true;
      const L = snap.current;
      if (L.mode === "pen") {
        const tol = 8 / (L.view.scale || 1);
        if (nearFirst(L.draft, world, tol)) {
          const closed = closeDraft(L.draft);
          L.draft = closed;
          setDraft(closed);
          commitPen(false);
          return;
        }
        const next = addAnchor(L.draft, world);
        L.draft = next;
        setDraft(next);
        dragRef.current = { kind: "new-handle", i: next.anchors.length - 1, moved: false };
        return;
      }
      if (L.mode === "polygon" || L.mode === "star") {
        dragRef.current = { kind: "box", a: world, b: world, shift: e.shiftKey, parentId: containerAt(L.ix, L.pageId, world), moved: false };
        setBox({ a: world, b: world, shift: e.shiftKey });
        return;
      }
      if (L.mode === "pencil") {
        pencilRef.current = [world];
        setPencilPts([world]);
        dragRef.current = { kind: "pencil", moved: false };
        return;
      }
      if (L.mode === "edit" && L.editId) {
        const local = apply(invert(absMatrix(L.ix, L.editId)), world);
        const hit = pickPen(L.draft, local, editTol(L.ix, L.editId, L.view));
        if (!hit) return;
        if (hit.kind === "edge") {
          const next = insertEdge(L.draft, hit.i, hit.t);
          const i = hit.i + 1;
          L.draft = next;
          L.sel = i;
          setDraft(next);
          setSel(i);
          dragRef.current = { kind: "anchor", i, moved: true };
          return;
        }
        if (hit.kind === "anchor") {
          L.sel = hit.i;
          setSel(hit.i);
        }
        dragRef.current = { kind: hit.kind === "anchor" ? "anchor" : hit.kind, i: hit.i, moved: false };
      }
    };
    const move = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag && !drawing()) return;
      if (!drag && !onCanvas(e.target)) return;
      const world = worldFrom(e);
      if (!world) return;
      setCursorPt(world);
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      const L = snap.current;
      if (drag.kind === "new-handle") {
        const a = L.draft.anchors[drag.i];
        if (!a) return;
        if (Math.hypot(world.x - a.x, world.y - a.y) >= 3 / (L.view.scale || 1)) {
          const next = setLastOut(L.draft, world, !e.altKey);
          L.draft = next;
          setDraft(next);
          drag.moved = true;
        }
        return;
      }
      if (drag.kind === "box") {
        drag.b = world;
        drag.shift = e.shiftKey;
        drag.moved = true;
        setBox({ a: drag.a, b: world, shift: e.shiftKey });
        return;
      }
      if (drag.kind === "pencil") {
        const pts = pencilRef.current;
        const last = pts?.[pts.length - 1];
        if (pts && last && Math.hypot(world.x - last.x, world.y - last.y) >= PENCIL_SCREEN_PX / (L.view.scale || 1)) {
          pts.push(world);
          setPencilPts(pts.slice());
        }
        drag.moved = true;
        return;
      }
      if (L.mode === "edit" && L.editId) {
        const local = apply(invert(absMatrix(L.ix, L.editId)), world);
        const next = drag.kind === "anchor" ? moveAnchor(L.draft, drag.i, local) : moveHandle(L.draft, drag.i, drag.kind, local, !e.altKey);
        L.draft = next;
        setDraft(next);
        drag.moved = true;
      }
    };
    const up = (e: PointerEvent) => {
      if (!swallowMouse && !dragRef.current) return;
      swallowMouse = false;
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      const L = snap.current;
      if (drag.kind === "box" && (L.mode === "polygon" || L.mode === "star")) {
        commitShape(L.mode, drag.a, drag.b, drag.shift, drag.parentId);
        return;
      }
      if (drag.kind === "pencil") {
        const pts = pencilRef.current ?? [];
        pencilRef.current = null;
        setPencilPts(null);
        commitPencil(pts);
        return;
      }
      if (drag.kind !== "new-handle" && drag.moved && L.mode === "edit") commitEdit();
    };
    const stopMouse = (e: MouseEvent) => {
      if (!swallowMouse) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const dbl = (e: MouseEvent) => {
      if (!drawing() || !onCanvas(e.target)) return;
      releaseTypingFocus();
      e.preventDefault();
      e.stopPropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceHeld.current = true;
        snap.current.space = true;
      }
      // B1: фокус в поле/ползунке толщины пера — клавиши пера снимают фокус и идут холсту; в обычных полях — не трогаем
      const route = penKeyFocusRoute(focusDesc(e.target), { code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey });
      if (route === "ignore" || menuOpen()) return;
      if (route === "blur-and-handle") (e.target as HTMLElement).blur();
      const L = snap.current;
      if (!e.repeat && e.shiftKey && e.code === "KeyP" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (L.readOnly) return;
        e.preventDefault();
        e.stopPropagation();
        arm("pencil");
        return;
      }
      // волна 1, п.4: Ctrl/Cmd+Z при незавершённом пути снимает последнюю точку, а не откатывает прошлый объект
      // волна 2: P2-02 — точки кончились, Ctrl+Z гасится (историю не трогаем); P2-03 — Ctrl+Shift+Z / Ctrl+Y возвращают точки
      const redo = redoRef.current.for === L.draft ? redoRef.current.stack : [];
      const pk = penDraftKey({
        mode: L.mode,
        anchors: L.draft.anchors.length,
        redo: redo.length,
        key: { code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey },
      });
      if (pk) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (pk === "undo-anchor" || pk === "redo-anchor") {
          const res = (pk === "undo-anchor" ? undoAnchor : redoAnchor)({ draft: L.draft, redo });
          L.draft = res.draft;
          redoRef.current = { for: res.draft, stack: res.redo };
          setDraft(res.draft);
        }
        return;
      }
      if (L.readOnly || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!e.repeat && e.code === "KeyP" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        arm("pen");
        return;
      }
      if (!e.repeat && e.code === "KeyY" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        arm("polygon");
        return;
      }
      // S — «Срез» нижней панели C; звезда — из меню фигур
      if (!L.mode) return;
      if (!e.repeat && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (L.mode === "pen" && L.draft.anchors.length >= 2) commitPen(true);
        else if (L.mode === "edit" && dragRef.current?.moved) {
          commitEdit();
          clearMode();
        } else clearMode();
        return;
      }
      if (!e.repeat && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (L.mode === "pen" && L.draft.anchors.length >= 2) commitPen(false);
        else if (L.mode === "pen") {
          L.draft = emptyDraft();
          setDraft(emptyDraft());
        } else if (L.mode === "edit") {
          if (dragRef.current?.moved) commitEdit();
          clearMode();
        } else clearMode();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (L.mode === "edit" && L.editId) {
          e.preventDefault();
          e.stopPropagation();
          if (L.sel == null) {
            L.draft = { anchors: [], closed: false };
            commitEdit();
            return;
          }
          const next = removeAnchor(L.draft, L.sel);
          L.sel = null;
          L.draft = next;
          setSel(null);
          setDraft(next);
          commitEdit();
          return;
        }
        if (L.mode === "pen" && L.draft.anchors.length) {
          e.preventDefault();
          e.stopPropagation();
          const next = removeAnchor(L.draft, L.draft.anchors.length - 1);
          L.draft = next;
          setDraft(next);
          return;
        }
        if (L.mode === "pencil" && pencilRef.current?.length) {
          e.preventDefault();
          e.stopPropagation();
          pencilRef.current = null;
          dragRef.current = null;
          setPencilPts(null);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceHeld.current = false;
        snap.current.space = false;
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("mousedown", stopMouse, true);
    window.addEventListener("dblclick", dbl, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("mousedown", stopMouse, true);
      window.removeEventListener("dblclick", dbl, true);
    };
  }, [wrapRef, editVectorRef]);

  useEffect(() => {
    if (mode !== "edit" || !editId) return;
    if (dragRef.current) return;
    const n = p.ix.byId[editId];
    if (!n || n.type !== "vector" || !n.path) {
      snap.current.mode = null;
      snap.current.editId = null;
      snap.current.draft = emptyDraft();
      previewMatRef.current = null;
      setMode(null);
      setEditId(null);
      setDraft(emptyDraft());
      setSel(null);
      return;
    }
    const loaded = loadNodeDraft(n);
    if (!loaded) return;
    if (draftToPath(loaded) === draftToPath(snap.current.draft)) return;
    snap.current.draft = loaded;
    setDraft(loaded);
    previewMatRef.current = null;
  }, [p.ix, mode, editId]);

  const toolWas = useRef(p.tool);
  useEffect(() => {
    const prev = toolWas.current;
    toolWas.current = p.tool;
    if (prev === "select" && p.tool !== "select") snap.current.finishForTool();
  }, [p.tool]);

  const active = mode !== null && !p.readOnly && !p.space && p.tool === "select";
  const node = mode === "edit" && editId ? p.ix.byId[editId] : undefined;
  let matrix: Mat | null = null;
  if (node && mode === "edit") {
    const liveM = absMatrix(p.ix, node.id);
    const previewM = previewMatRef.current;
    matrix = previewM && !matsClose(liveM, previewM) ? previewM : liveM;
  }
  const shown = matrix ? worldOf(draft, matrix) : draft;
  const sw = 1 / (p.view.scale || 1);
  // волна 1, п.5: превью рисуется настоящей обводкой (цвет и толщина из панели), поверх — тонкая направляющая
  const penStyle = useSyncExternalStore(subscribePenStyle, getPenStyle, () => DEFAULT_PEN_STYLE);
  const firstPt = mode === "pencil" ? pencilPts?.[0] : draft.anchors[0] ?? cursorPt ?? undefined;
  const liveStroke = resolvePenStroke(
    penStyle,
    firstPt && p.pageId ? backgroundAt({ ix: p.ix, containerId: containerAt(p.ix, p.pageId, firstPt), themeBg: p.themeBg }) : p.themeBg,
  );
  const overlay =
    mode === "polygon" || mode === "star" ? (
      box ? (
        <ShapeGhost box={shapeBox(box.a, box.b, box.shift)} color={p.color} sw={sw} />
      ) : null
    ) : mode === "pencil" && pencilPts && pencilPts.length > 1 ? (
      <Line points={pencilPts.flatMap((pt) => [pt.x, pt.y])} stroke={liveStroke.color} strokeWidth={Math.max(liveStroke.width, sw)} lineCap="round" lineJoin="round" listening={false} />
    ) : mode === "pen" || (mode === "edit" && node) ? (
      <PenOverlay draft={shown} stroke={mode === "pen" ? liveStroke : null} color={p.color} sw={sw} scale={p.view.scale || 1} sel={mode === "edit" ? sel : null} cursor={mode === "pen" ? cursorPt : null} rubber={mode === "pen" && !dragRef.current} />
    ) : null;

  return { cursor: active ? "crosshair" : null, overlay, drawing: mode !== null, mode, arm: (next: VectorDrawMode) => snap.current.arm(next) };
}

function worldOf(draft: PenDraft, m: Mat): PenDraft {
  const lin = (v: Vec | null) => (v ? { x: m[0] * v.x + m[2] * v.y, y: m[1] * v.x + m[3] * v.y } : null);
  return {
    closed: draft.closed,
    anchors: draft.anchors.map((a) => {
      const q = apply(m, a);
      return { x: q.x, y: q.y, in: lin(a.in), out: lin(a.out) };
    }),
  };
}

function ShapeGhost({ box, color, sw }: { box: { x: number; y: number; w: number; h: number }; color: string; sw: number }) {
  return <Rect x={box.x} y={box.y} width={box.w} height={box.h} stroke={color} strokeWidth={sw} listening={false} />;
}

function PenOverlay({
  draft,
  stroke,
  color,
  sw,
  scale,
  sel,
  cursor,
  rubber,
}: {
  draft: PenDraft;
  /** Настоящая обводка черновика (перо); null — режим правки, узел рисуется сам. */
  stroke: { color: string; width: number } | null;
  color: string;
  sw: number;
  scale: number;
  sel: number | null;
  cursor: Vec | null;
  rubber: boolean;
}) {
  const d = draftToPath(draft);
  const r = 4 / scale;
  const last = draft.anchors[draft.anchors.length - 1];
  return (
    <Group listening={false}>
      {d && stroke ? (
        <Path data={d} stroke={stroke.color} strokeWidth={Math.max(stroke.width, sw)} lineCap="round" lineJoin="round" fillEnabled={false} listening={false} />
      ) : null}
      {rubber && last && cursor && stroke ? (
        <Line points={[last.x, last.y, cursor.x, cursor.y]} stroke={stroke.color} strokeWidth={Math.max(stroke.width, sw)} lineCap="round" opacity={0.55} listening={false} />
      ) : null}
      {d ? <Path data={d} stroke={color} strokeWidth={sw} fillEnabled={false} listening={false} /> : null}
      {rubber && last && cursor ? (
        <Line points={[last.x, last.y, cursor.x, cursor.y]} stroke={color} strokeWidth={sw} dash={[4 * sw, 3 * sw]} listening={false} />
      ) : null}
      {draft.anchors.map((a, i) => (
        <Group key={i} listening={false}>
          {a.in ? <Line points={[a.x, a.y, a.x + a.in.x, a.y + a.in.y]} stroke={color} strokeWidth={sw} listening={false} /> : null}
          {a.out ? <Line points={[a.x, a.y, a.x + a.out.x, a.y + a.out.y]} stroke={color} strokeWidth={sw} listening={false} /> : null}
          {a.in ? <Circle x={a.x + a.in.x} y={a.y + a.in.y} radius={r * 0.7} stroke={color} strokeWidth={sw} fill="#fff" listening={false} /> : null}
          {a.out ? <Circle x={a.x + a.out.x} y={a.y + a.out.y} radius={r * 0.7} stroke={color} strokeWidth={sw} fill="#fff" listening={false} /> : null}
          <Circle
            x={a.x}
            y={a.y}
            radius={i === 0 && !draft.closed && draft.anchors.length >= 3 ? r * 1.45 : r}
            stroke={color}
            strokeWidth={sw}
            fill={sel === i ? color : "#fff"}
            listening={false}
          />
        </Group>
      ))}
    </Group>
  );
}
