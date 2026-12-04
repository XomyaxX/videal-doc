"use client";

/** Точка потока C в редакторе: хоткеи и оверлеи, которые не должны раздувать DesignHost. */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type * as Y from "yjs";
import { LOCAL_ORIGIN, absBounds, newId, pageOf, unionBounds, updateNodes, type NodeIndex } from "@/lib/canvas-ydoc";
import { EXPORT_EVENT, type ExportCommand } from "@/lib/canvas-design/view-proto/export-spec";
import {
  addGuide,
  droppedOnRuler,
  moveGuide,
  readGuides,
  registerDragAdjust,
  removeGuide,
  roundGuide,
  type GuideAxis,
  type PageGuide,
} from "@/lib/canvas-design/view-proto/guides";
import { adjustDragScene, setLayoutGridsSnap } from "@/lib/canvas-design/view-proto/layout-grids";
import { resolveAltMeasures } from "@/lib/canvas-design/view-proto/alt-measure";
import { pickMinimapItems, type MiniItem } from "@/lib/canvas-design/view-proto/minimap";
import { buildTransitions, resolveStart } from "@/lib/canvas-design/view-proto/prototype";
import { formatTick } from "@/lib/canvas-design/view-proto/rulers";
import type { View } from "../geom";
import { AltMeasureOverlay } from "./AltMeasureOverlay";
import { GuidesOverlay } from "./GuidesOverlay";
import { LayoutGridsOverlay } from "./LayoutGridsOverlay";
import { Minimap } from "./Minimap";
import { ProtoArrows, type ProtoArrow, type ProtoMark } from "./ProtoArrows";
import { runExportCommand } from "./runExport";
import { Rulers, RulerToggle } from "./Rulers";
import { useEditorMode } from "./EditorMode";
import { ZoomLens } from "./ZoomLens"; // волна 5, п.45
import "./zoom-lens.css";

const RULERS_KEY = "vd-canvas-rulers";
const GRIDS_KEY = "vd-canvas-layout-grids";
const MAP_KEY = "vd-canvas-minimap";

export type ViewProtoApi = {
  onKey: (e: KeyboardEvent) => boolean;
};

type Props = {
  doc: Y.Doc;
  ix: NodeIndex;
  /** Индекс с живым смещением перетаскивания — только для подсветки на линейке. */
  liveIx: NodeIndex;
  pageId: string;
  selected: string[];
  canvasId: string;
  title: string;
  say: (m: string) => void;
  view: View;
  size: { w: number; h: number };
  canEdit: boolean;
  hoverId: string | null;
  /** Вкладка «Прототип»: рисовать стрелки связей. */
  protoMode: boolean;
  /** Сдвиг камеры с мини-карты. Документ не меняется. */
  onView: (view: View) => void;
  /** QA C-1: сохранить документ перед серверным PDF. */
  flush?: () => Promise<void>;
};

type GuideDraft = { session: number; id: string | null; axis: GuideAxis; pos: number };

export const ViewProtoBridge = forwardRef<ViewProtoApi, Props>(function ViewProtoBridge(props, ref) {
  const live = useRef(props);
  live.current = props;
  const busy = useRef(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef(0);
  const [rulersOn, setRulersOn] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(RULERS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const rulersOnRef = useRef(rulersOn);
  rulersOnRef.current = rulersOn;
  const [gridsOn, setGridsOn] = useState(() => {
    let on = true;
    if (typeof window !== "undefined") {
      try {
        on = localStorage.getItem(GRIDS_KEY) !== "0";
      } catch {
        on = true;
      }
    }
    setLayoutGridsSnap(on);
    return on;
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;
  const [draft, setDraft] = useState<GuideDraft | null>(null);
  const [altDown, setAltDown] = useState(false);
  const [mapOn, setMapOn] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      return localStorage.getItem(MAP_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const draftRef = useRef<GuideDraft | null>(null);
  draftRef.current = draft;

  useEffect(() => {
    try {
      localStorage.setItem(RULERS_KEY, rulersOn ? "1" : "0");
    } catch {
      /* приватный режим — линейки просто не запоминаются */
    }
  }, [rulersOn]);

  useEffect(() => {
    registerDragAdjust(adjustDragScene);
    return () => registerDragAdjust(null);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_KEY, mapOn ? "1" : "0");
    } catch {
      /* приватный режим */
    }
  }, [mapOn]);

  useEffect(() => {
    setLayoutGridsSnap(gridsOn);
    try {
      localStorage.setItem(GRIDS_KEY, gridsOn ? "1" : "0");
    } catch {
      /* приватный режим */
    }
  }, [gridsOn]);

  useEffect(() => {
    const typing = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el || !el.tagName) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
    };
    const sync = (e: KeyboardEvent) => setAltDown(typing(e.target) ? false : e.altKey);
    const blur = () => setAltDown(false);
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest("[data-guide]")) return;
      activeRef.current = null;
      setActiveId((id) => (id ? null : id));
    };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  }, []);

  const bounds = useMemo(() => {
    const boxes = props.selected
      .filter((id) => pageOf(props.liveIx, id) === props.pageId)
      .map((id) => absBounds(props.liveIx, id));
    return unionBounds(boxes);
  }, [props.liveIx, props.pageId, props.selected]);

  const guides = useMemo(() => readGuides(props.ix.byId[props.pageId]?.guides), [props.ix, props.pageId]);

  const miniFrames = useMemo(() => {
    const out: MiniItem[] = [];
    for (const item of pickMinimapItems(Object.values(props.liveIx.byId), props.pageId)) {
      const box = absBounds(props.liveIx, item.id);
      if (!box) continue;
      out.push({ id: item.id, ...box, selected: props.selected.includes(item.id) });
    }
    return out;
  }, [props.liveIx, props.pageId, props.selected]);

  const altLines = useMemo(() => {
    if (!altDown) return [];
    const ids = props.selected.filter((id) => pageOf(props.liveIx, id) === props.pageId && props.liveIx.byId[id]);
    if (!ids.length) return [];
    const selection = unionBounds(ids.map((id) => absBounds(props.liveIx, id)));
    const parentIds = ids.map((id) => props.liveIx.byId[id]?.parentId ?? null);
    const parentId = parentIds.every((id) => id === parentIds[0]) ? parentIds[0] : null;
    const parentNode = parentId ? props.liveIx.byId[parentId] : undefined;
    const parent = parentNode && parentNode.type !== "page" ? absBounds(props.liveIx, parentId as string) : null;
    const hoverId = props.hoverId;
    const hoverOnPage = Boolean(hoverId && !ids.includes(hoverId) && pageOf(props.liveIx, hoverId) === props.pageId);
    const hover = hoverOnPage && hoverId ? absBounds(props.liveIx, hoverId) : null;
    return resolveAltMeasures({
      selection,
      parent,
      hover,
      hoverIsParent: Boolean(hoverOnPage && hoverId === parentId),
    });
  }, [altDown, props.hoverId, props.liveIx, props.pageId, props.selected]);

  const protoDraw = useMemo(() => {
    const arrows: ProtoArrow[] = [];
    const marks: ProtoMark[] = [];
    if (!props.protoMode) return { arrows, marks };
    const nodes = Object.values(props.liveIx.byId);
    for (const t of buildTransitions(nodes, props.pageId)) {
      const from = absBounds(props.liveIx, t.fromId);
      if (!from) continue;
      if (t.action === "navigate" && t.targetId) {
        const to = absBounds(props.liveIx, t.targetId);
        if (!to) continue;
        arrows.push({
          key: t.fromId,
          x1: from.x + from.w / 2,
          y1: from.y + from.h / 2,
          x2: to.x + to.w / 2,
          y2: to.y + to.h / 2,
          label: "По клику",
        });
      } else if (t.action === "back") {
        marks.push({ key: t.fromId, x: from.x + from.w, y: from.y, label: "Назад", kind: "note" });
      } else if (t.action === "url" && t.url) {
        marks.push({ key: t.fromId, x: from.x + from.w, y: from.y, label: "Ссылка", kind: "note" });
      }
    }
    const start = resolveStart(nodes, props.pageId, props.liveIx.byId[props.pageId]?.prototypeStart);
    if (start) {
      const box = absBounds(props.liveIx, start);
      if (box) marks.push({ key: `start-${start}`, x: box.x, y: box.y, label: "Старт", kind: "start" });
    }
    return { arrows, marks };
  }, [props.liveIx, props.pageId, props.protoMode]);

  const shown = useMemo(() => {
    if (!draft) return guides;
    if (!draft.id || !guides.some((g) => g.id === draft.id)) {
      return [...guides, { id: draft.id ?? "draft", axis: draft.axis, pos: draft.pos }];
    }
    return guides.map((g) => (g.id === draft.id ? { ...g, pos: draft.pos } : g));
  }, [guides, draft]);

  const go = useCallback((kind: ExportCommand) => {
    if (busy.current) return;
    busy.current = true;
    const p = live.current;
    void runExportCommand({
      kind,
      canvasId: p.canvasId,
      title: p.title,
      doc: p.doc,
      ix: p.ix,
      pageId: p.pageId,
      selected: p.selected,
      say: p.say,
      flush: p.flush,
    }).finally(() => {
      busy.current = false;
    });
  }, []);

  const writeGuides = useCallback((next: PageGuide[]) => {
    const p = live.current;
    if (!p.canEdit || !p.pageId || !p.ix.byId[p.pageId]) return;
    updateNodes(p.doc, { [p.pageId]: { guides: next } }, LOCAL_ORIGIN);
  }, []);

  const posFromClient = useCallback((clientX: number, clientY: number, axis: GuideAxis) => {
    const el = hostRef.current;
    const v = live.current.view;
    if (!el || !(v.scale > 0)) return null;
    const r = el.getBoundingClientRect();
    const local = axis === "x" ? clientX - r.left : clientY - r.top;
    const offset = axis === "x" ? v.x : v.y;
    return (local - offset) / v.scale;
  }, []);

  const applyGuideDrop = useCallback((d: GuideDraft, pos: number, remove: boolean) => {
    const p = live.current;
    if (!p.canEdit || !p.pageId) return;
    const cur = readGuides(p.ix.byId[p.pageId]?.guides);
    if (remove) {
      if (!d.id) return;
      writeGuides(removeGuide(cur, d.id));
      activeRef.current = null;
      setActiveId(null);
      return;
    }
    const rounded = roundGuide(pos);
    if (d.id) {
      writeGuides(moveGuide(cur, d.id, rounded));
      activeRef.current = d.id;
      setActiveId(d.id);
      return;
    }
    const created = { id: newId(), axis: d.axis, pos: rounded };
    writeGuides(addGuide(cur, created));
    activeRef.current = created.id;
    setActiveId(created.id);
  }, [writeGuides]);

  const session = draft?.session ?? 0;
  useEffect(() => {
    if (!session) return;
    const move = (e: PointerEvent) => {
      const d = draftRef.current;
      if (!d || d.session !== session) return;
      const pos = posFromClient(e.clientX, e.clientY, d.axis);
      if (pos === null) return;
      const rounded = roundGuide(pos);
      setDraft((cur) => (cur && cur.session === session ? { ...cur, pos: rounded } : cur));
    };
    const up = (e: PointerEvent) => {
      const d = draftRef.current;
      setDraft(null);
      if (!d || d.session !== session) return;
      const el = hostRef.current;
      const rect = el?.getBoundingClientRect();
      const localX = rect ? e.clientX - rect.left : 0;
      const localY = rect ? e.clientY - rect.top : 0;
      const pos = posFromClient(e.clientX, e.clientY, d.axis);
      if (pos === null) return;
      applyGuideDrop(d, pos, droppedOnRuler(d.axis, localX, localY, rulersOnRef.current));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [session, posFromClient, applyGuideDrop]);

  useImperativeHandle(ref, () => ({
    onKey(e) {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.code === "KeyE") {
        e.preventDefault();
        if (!e.repeat) go("settings");
        return true;
      }
      // Shift+R — линейки. Ctrl+Shift+R не берём: это обновление страницы.
      if (!mod && !e.altKey && e.shiftKey && e.code === "KeyR") {
        e.preventDefault();
        if (!e.repeat) setRulersOn((v) => !v);
        return true;
      }
      // Ctrl+Shift+4 — показ сеток. Ctrl+G не трогаем: это группировка.
      if (mod && e.shiftKey && !e.altKey && e.code === "Digit4") {
        e.preventDefault();
        if (!e.repeat) setGridsOn((v) => !v);
        return true;
      }
      if (!mod && !e.altKey && e.shiftKey && e.code === "KeyM") {
        e.preventDefault();
        if (!e.repeat) setMapOn((v) => !v);
        return true;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && activeRef.current && live.current.canEdit && !mod) {
        e.preventDefault();
        if (!e.repeat) {
          const id = activeRef.current;
          const p = live.current;
          const cur = readGuides(p.ix.byId[p.pageId]?.guides);
          writeGuides(removeGuide(cur, id));
          activeRef.current = null;
          setActiveId(null);
        }
        return true;
      }
      return false;
    },
  }), [go, writeGuides]);

  useEffect(() => {
    const onCmd = (e: Event) => {
      const detail = (e as CustomEvent<ExportCommand>).detail;
      if (detail === "settings" || detail === "copy-png" || detail === "copy-svg") go(detail);
    };
    window.addEventListener(EXPORT_EVENT, onCmd);
    return () => window.removeEventListener(EXPORT_EVENT, onCmd);
  }, [go]);

  const toggle = useCallback(() => setRulersOn((v) => !v), []);
  const onPull = useCallback((axis: GuideAxis, e: ReactPointerEvent<HTMLDivElement>) => {
    if (!live.current.canEdit || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pos = posFromClient(e.clientX, e.clientY, axis);
    if (pos === null) return;
    setDraft({ session: ++sessionRef.current, id: null, axis, pos: roundGuide(pos) });
  }, [posFromClient]);
  const onGuidePointerDown = useCallback((id: string, e: ReactPointerEvent<SVGLineElement>) => {
    if (!live.current.canEdit || e.button !== 0 || id === "draft") return;
    const g = readGuides(live.current.ix.byId[live.current.pageId]?.guides).find((item) => item.id === id);
    if (!g) return;
    e.preventDefault();
    e.stopPropagation();
    activeRef.current = id;
    setActiveId(id);
    setDraft({ session: ++sessionRef.current, id, axis: g.axis, pos: g.pos });
  }, []);

  const editorMode = useEditorMode();
  const labelStyle = draft
    ? draft.axis === "x"
      ? { left: draft.pos * props.view.scale + props.view.x, top: 22 }
      : { top: draft.pos * props.view.scale + props.view.y, left: 22 }
    : null;

  return (
    <div className="cv-viewproto" ref={hostRef} data-testid="view-proto">
      {editorMode === "draw" ? <span className="cv-draw-note" data-testid="draw-note">Рисование — те же инструменты</span> : null}
      <LayoutGridsOverlay ix={props.liveIx} pageId={props.pageId} view={props.view} shown={gridsOn} />
      <AltMeasureOverlay lines={altLines} view={props.view} />
      <GuidesOverlay
        guides={shown}
        view={props.view}
        size={props.size}
        activeId={activeId}
        canEdit={props.canEdit}
        onPointerDown={onGuidePointerDown}
      />
      <ProtoArrows arrows={protoDraw.arrows} marks={protoDraw.marks} view={props.view} />
      {draft && labelStyle ? (
        <span className="cv-guide-label" style={labelStyle} data-testid="guide-label">
          {formatTick(draft.pos)}
        </span>
      ) : null}
      {rulersOn ? (
        <Rulers view={props.view} size={props.size} bounds={bounds} canEdit={props.canEdit} onToggle={toggle} onPull={onPull} />
      ) : (
        <RulerToggle onToggle={toggle} />
      )}
      <ZoomLens view={props.view} size={props.size} onView={props.onView} />
      <Minimap
        frames={miniFrames}
        view={props.view}
        viewport={props.size}
        open={mapOn}
        onToggle={() => setMapOn((v) => !v)}
        onView={props.onView}
      />
    </div>
  );
});
