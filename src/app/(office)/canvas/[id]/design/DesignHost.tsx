"use client";

/**
 * Дизайн-редактор (этап 2): react-konva + Yjs (SCHEMA §2 / §2.1 / §2.3).
 * Документ — Y.Doc; все правки — транзакции с origin LOCAL (Y.UndoManager), подтянутые — REMOTE (вне undo).
 * Рисование: узел = Konva.Group (центр + offset + поворот), дети внутри (x/y относительно родителя), frame обрезает.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Konva from "konva";
import { Group, Layer, Rect, Stage, Text as KText, Transformer, Line as KLine } from "react-konva";
import * as Y from "yjs";
import {
  ArrowLeft, Check, Cloud, CloudOff, Frame, History,
} from "lucide-react";
import {
  LOCAL_ORIGIN, absBounds, absMatrix, ancestors, apply, buildIndex, childrenOf, cloneSubtrees, defaultNode, deleteNodes,
  descendants, docToSnapshot, fitGroup, groupNodes, indexBetween, indicesBetween, insertNodes, lastChildIndex, localFromAbs,
  localMatrix, matRotation, moveNode, newUndoManager, nodesMap, normDeg, reorder, ungroupNode, unionBounds, updateNodes,
  type NodeData, type NodeIndex, type NodeType, type Point,
} from "@/lib/canvas-ydoc";
import { DesignSync, type DragState, type SaveState } from "./sync";
import { NodeView, konvaTextProps, textStyleOf } from "./NodeView";
import { LayersTree, type DropPos } from "./LayersTree";
// [grok-A] begin
import { planLayerDrop } from "@/lib/canvas-design/layers-vector/layer-tree";
import { useDesignMenu } from "./layers-vector/useDesignMenu";
import { ContextMenu } from "./layers-vector/ContextMenu";
import { useVectorDraw } from "./layers-vector/useVectorDraw";
import { useShapeHandles } from "./layers-vector/useShapeHandles";
import { useEllipseArc } from "./layers-vector/useEllipseArc";
import { useRadiusHandles } from "./layers-vector/useRadiusHandles";
import { applyFlip } from "@/lib/canvas-design/layers-vector/flip";
// [grok-A] end
import { Inspector } from "./Inspector";
// [grok-B] begin
import type { LayoutApi } from "./layout-system/api";
import { layoutHotkey } from "./layout-system/hotkeys";
import { LayoutBridge } from "./layout-system/LayoutBridge";
import { AssetsPanel } from "./layout-system/AssetsPanel";
import { addVariant, createComponent, createInstance, detachInstance, masterIdOf, resetOverrides } from "@/lib/canvas-design/layout-system/components";
import { toggleAutoLayout } from "@/lib/canvas-design/layout-system/auto-doc";
import { TEXT_REFIT_ORIGIN, recentIds, textRefitPatches, touchedNodeIds } from "@/lib/canvas-design/text-refit";
import { subscribeFonts } from "./fonts/fontStatus";
import { registerComponentOps, registerMenuAction } from "@/lib/canvas-design/layers-vector/menu";
import { bindScrubUndo } from "@/lib/canvas-design/layout-system/number-field";
import { pageBackgroundColor } from "@/lib/canvas-design/layout-system/page-background";
// [grok-B] end
// [grok-F] begin
import { ImageEditHost } from "./image-edit/ImageEditHost";
import { ImageCropOverlay } from "./image-edit/ImageCropOverlay";
import { canOpenImageEdit } from "@/lib/canvas-design/image-edit/edit-doc";
// [grok-F] end
import { containerAt, deltaToParent, marqueeHits, marqueeModeFor, pendingBecomesMarquee, pendingDragAction, selectOnDown, selectableFor, toScreen, toWorld, type View } from "./geom";
import { applyMoveAndReparent, liftIdsFromDrags, planDragEnd, planDragMove } from "@/lib/canvas-design-reparent";
import {
  GAP_GUIDE_COLOR,
  GUIDE_COLOR,
  aabbFromRotated,
  applySnappedAabb,
  buildSnapIndex,
  guidePrimitives,
  isSnapDebugEnabled,
  measureBetween,
  snapMove,
  snapResize,
  unionBoxes as unionSnapBoxes,
  viewportWorld,
  type ExtraSnapLine,
  type Guide,
  type SnapIndex,
} from "@/lib/canvas-design-snap";
import { download, exportPngBlob, exportSvgBlob } from "./clientExport";
import { applyTextStyle, styleOverRange } from "@/lib/canvas-design/fonts/range";
import { lineHeightRatio, measureTextBox } from "@/lib/canvas-design/fonts/metrics";
import { blockLayout, hasBasics } from "@/lib/canvas-design/fonts/basics";
import { hasDetails } from "@/lib/canvas-design/fonts/details";
import { applyHotkeyPatch, hotkeyDir, hotkeyFocus, textHotkeyKind } from "@/lib/canvas-design/fonts/hotkeys";
import { getTextCaret, setTextCaret } from "./fonts/caret";
// [grok-C] begin
import { Play } from "lucide-react";
import { clickFrameSize, FRAME_PRESET_KEY } from "@/lib/canvas-design/view-proto/frame-presets";
import { sectionCreateParent } from "@/lib/canvas-design/view-proto/section-props";
import { isSliceNode, regionNode } from "@/lib/canvas-design/view-proto/region-tool";
import { registerAction, toggleActionsPalette } from "@/lib/canvas-design/view-proto/actions-search";
import { coreActions } from "@/lib/canvas-design/view-proto/core-actions";
import { presentHref } from "@/lib/canvas-design/view-proto/prototype";
import { subscribeFontWarnings } from "./fonts/embedClient";
import { getEditorMode, setEditorMode, toggleDevMode } from "@/lib/canvas-design/view-proto/editor-mode";
import { toggleResourcesPanel } from "@/lib/canvas-design/view-proto/resources-panel";
import { isHostDrawTool, registerToolbarItem, type ToolbarItem } from "@/lib/canvas-design/view-proto/toolbar-api";
import { PenStylePanel } from "./layers-vector/PenStylePanel";
import { duplicateInPlace } from "@/lib/canvas-design/alt-duplicate";
import { ActionsPalette } from "./view-proto/ActionsPalette";
import { ResourcesPanel } from "./view-proto/ResourcesPanel";
import { PrototypePanel } from "./view-proto/PrototypePanel";
import { DesignToolbar } from "./view-proto/Toolbar";
import { DevPanel } from "./view-proto/DevPanel";
import { ModeSide } from "./view-proto/EditorMode";
import { ViewProtoBridge, type ViewProtoApi } from "./view-proto/ViewProtoBridge";
import { ZoomMenu } from "./view-proto/ZoomMenu";
import { useDesignField } from "./view-proto/useDesignField";
import { FIELD_LIGHT, contrastDefaults, hasDarkInkOnBareField } from "@/lib/canvas-design/view-proto/design-field";
// [grok-C] end
import { VersionsPanel } from "./VersionsPanel";
// [grok-D] begin — панель «Плагины»
import { PluginsDock } from "./plugins/PluginsDock";
// [grok-D] end
import "../canvas.css";
import "@videal-doc/canvas-fonts/fonts.css"; // @font-face → /fonts/<Family>/*.woff2 (public/fonts), без CDN
import { formatMb, isCanvasImageFile, isCanvasVideoFile, type CanvasLimits } from "@/lib/canvas-media";
import type { CanvasAssetMeta } from "@/lib/canvas-video-assets";
import { useCanvasAssets } from "@/lib/canvas-video-assets";
import { VideoControls } from "./VideoControls";
import { postCanvasUpload } from "@/lib/canvas-upload-client";
// 2.1b: HEIC → JPEG в Web Worker и постер видео в браузере (CSP: wasm-unsafe-eval и worker-src blob: уже есть).
import { heicToJpegInWorker, sniffMedia, videoPoster } from "@videal-doc/canvas-assets/browser";
// 2.1-a «Облик и доступ»: «Поделиться» и комментарии — отдельные компоненты, здесь только точки встраивания.
import type { CanvasRole } from "@/lib/canvas-access";
import { AccessButtons } from "../../access/AccessButtons";
import { CommentLayer } from "../../access/CommentLayer";
import { CommentsPanel } from "../../access/CommentsPanel";
import { useCanvasComments } from "../../access/useCanvasComments";
// п.5 (13.11): курсоры, аватары, «следовать» — awareness той же doc-комнаты (вендор @videal-doc/canvas-presence 0.1.1)
import { viewportFromStage, stageFromViewport, type AwarenessLike } from "@/lib/canvas-presence";
import { usePresence, usePeers, useFollow, useCursorPositions, PresenceAvatars, FollowBanner } from "@/lib/canvas-presence/react";
import { PeerCursors, PeerSelections } from "@/lib/canvas-presence/konva";
import "../../access/presence.css";
// [grok-E] begin
import { useOrgFontsBoot } from "./fonts/OrgFontsBoot";
import { useEnsureFont } from "./fonts/useEnsureFont";
// [grok-E] end

export type DesignProps = {
  canvasId: string;
  title: string;
  initialVersion: number;
  canEdit: boolean;
  meId: string;
  wsUrl?: string | null;
  /** Лимиты загрузки с сервера (canvasLimits): типы фото и размер из CANVAS_MAX_IMAGE_MB. */
  limits: CanvasLimits;
  /** 2.1-a: роль на файл (SCHEMA v1.3 §3.6) и видимость — для «Поделиться» и комментариев. */
  role?: CanvasRole;
  visibility?: string;
  /** kind ассетов (без миграции Yjs видео остаётся type=image). */
  assets?: CanvasAssetMeta[];
};

type Tool = "select" | "frame" | "section" | "slice" | "rect" | "ellipse" | "line" | "arrow" | "text" | "hand";
type Gesture =
  | { kind: "pan"; s: Point; v0: View }
  | { kind: "move"; s: Point; ix: NodeIndex; starts: Record<string, { x: number; y: number; parentId: string | null }>; moved: boolean; dx: number; dy: number; dup?: boolean }
  | { kind: "marquee"; a: Point; b: Point; container: string; base: string[] }
  | { kind: "pending"; a: Point; hitId: string; viaLabel: boolean; base: string[]; next: string[]; pageId: string }
  | { kind: "create"; tool: Tool; a: Point; b: Point; parentId: string };

const CLIP_KEY = "vd-design-clipboard";
const DEFAULT_PAGE_BG = "#F1F1F3";
const r1 = (v: number) => Math.round(v * 10) / 10;

const STATE_LABEL: Record<SaveState, string> = {
  loading: "Загружаю…",
  saved: "Сохранено",
  saving: "Сохраняю…",
  error: "Ошибка сохранения",
  readonly: "Только просмотр",
  revoked: "Доступ отозван",
};

function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
}

/** Размер текста по его режиму (§2.3 п.6): width — по содержимому, height — по ширине, fixed — как есть. */
function measureText(n: NodeData): { w: number; h: number } | null {
  const mode = n.textAutoResize ?? "width";
  if (mode === "fixed") return null;
  if (n.runs?.length || hasBasics(n) || hasDetails(n)) {
    const box = hasBasics(n) || hasDetails(n) ? blockLayout(n) : measureTextBox(n);
    const w = "width" in box ? box.width : box.w;
    const h = "height" in box ? box.height : box.h;
    return { w: mode === "width" ? Math.max(1, Math.ceil(w)) : n.w, h: Math.max(1, Math.ceil(h)) };
  }
  const t = new Konva.Text({ ...konvaTextProps(n), text: n.text || " " });
  const h = Math.ceil(t.height());
  const w = mode === "width" ? Math.ceil(t.width()) : n.w;
  t.destroy();
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

function pageOfSafe(ix: NodeIndex, id: string) {
  let cur: NodeData | undefined = ix.byId[id];
  let guard = 0;
  while (cur && cur.type !== "page" && guard++ < 1000) cur = cur.parentId ? ix.byId[cur.parentId] : undefined;
  return cur?.id ?? null;
}

export function DesignHost(props: DesignProps) {
  const { canvasId, canEdit, limits } = props;
  const canvasAssets = useCanvasAssets();
  const docRef = useRef<Y.Doc | null>(null);
  if (!docRef.current) docRef.current = new Y.Doc();
  const doc = docRef.current;
  const syncRef = useRef<DesignSync | null>(null);
  const umRef = useRef<Y.UndoManager | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const overlayRef = useRef<Konva.Layer | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // цвета оверлея Konva — из токенов .cv-root (--cv-sel, --cv-text-3), перечитываются при смене темы
  const [ink, setInk] = useState({ sel: "#2b5fe8", label: "#6b6e77" });
  useEffect(() => {
    const read = () => {
      const el = wrapRef.current;
      if (!el) return;
      const cs = getComputedStyle(el);
      const sel = cs.getPropertyValue("--cv-sel").trim();
      const label = cs.getPropertyValue("--cv-text-3").trim();
      if (sel && label) setInk((o) => (o.sel === sel && o.label === label ? o : { sel, label }));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  // [grok-E] begin
  useOrgFontsBoot(canvasId);
  // [grok-E] end
  const fileInput = useRef<HTMLInputElement | null>(null);
  const importInput = useRef<HTMLInputElement | null>(null);

  const [nodes, setNodes] = useState<Record<string, NodeData>>({});
  const ix = useMemo(() => buildIndex(nodes), [nodes]);
  const ixRef = useRef(ix);
  ixRef.current = ix;
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  // п.54: тёмное поле в тёмной теме; старый документ с тёмными текстами на голом поле остаётся светлым (решается один раз, когда документ загружен)
  const [legacyLight, setLegacyLight] = useState(false);
  const legacyChecked = useRef(false);
  useEffect(() => {
    if (legacyChecked.current || !loaded) return;
    legacyChecked.current = true;
    setLegacyLight(hasDarkInkOnBareField(ix));
  }, [loaded, ix]);
  const field = useDesignField(true, legacyLight);
  const fieldBgRef = useRef(FIELD_LIGHT);
  fieldBgRef.current = field.bg;
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [saveDetail, setSaveDetail] = useState("");
  const [live, setLive] = useState<{ connected: boolean; readOnly: boolean }>({ connected: false, readOnly: !canEdit });
  const [localDrag, setLocalDrag] = useState<DragState | null>(null);
  const [peerDrags, setPeerDrags] = useState<DragState[]>([]);
  const [sizeWarn, setSizeWarn] = useState<{ docSize: number; warnAt: number; hidden?: boolean } | null>(null);
  const [pageId, setPageId] = useState("");
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const [selected, setSelectedRaw] = useState<string[]>([]);
  const selRef = useRef<string[]>([]);
  const textHotkeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const hoverRef = useRef<string | null>(null);
  const setSelected = useCallback((ids: string[]) => {
    selRef.current = ids;
    setSelectedRaw(ids);
  }, []);
  const [tool, setTool] = useState<Tool>("select");
  const [view, setView] = useState<View>({ x: 120, y: 80, scale: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [space, setSpace] = useState(false);
  const spaceRef = useRef(space);
  spaceRef.current = space;
  const [dropParentId, setDropParentId] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [altHeld, setAltHeld] = useState(false);
  const altHeldRef = useRef(false);
  const ctrlHeldRef = useRef(false);
  const snapIndexRef = useRef<SnapIndex | null>(null);
  const snapStartBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Точка расширения: линейки потока Grok Build C допишут сюда линии. Пока пусто. */
  const extraSnapLinesRef = useRef<ExtraSnapLine[]>([]);
  const snapDebugRef = useRef(false);
  const [snapDebug, setSnapDebug] = useState(false);
  const [snapMs, setSnapMs] = useState<number | null>(null);
  useEffect(() => {
    // один раз при монтировании: без флага бейдж и setSnapMs не используются
    const on = isSnapDebugEnabled(window.location.search, window.localStorage);
    snapDebugRef.current = on;
    if (on) setSnapDebug(true);
  }, []);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const [preview, setPreview] = useState<{ a: Point; b: Point; kind: "marquee" | "create"; tool?: Tool } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // [grok-B] begin
  const [leftTab, setLeftTab] = useState<"layers" | "assets">("layers");
  // [grok-B] end
  const [undoState, setUndoState] = useState({ undo: false, redo: false });
  const gesture = useRef<Gesture | null>(null);
  // [grok-C] begin
  const viewProtoRef = useRef<ViewProtoApi | null>(null);
  const [protoTab, setProtoTab] = useState(false);
  // [grok-C] end
  const pasteCount = useRef(0);
  const fitted = useRef(false);

  const readOnly = !canEdit || saveState === "readonly" || saveState === "revoked" || live.readOnly;
  const comments = useCanvasComments(canvasId, props.role ?? (canEdit ? "editor" : "viewer"), props.meId);
  const commentsReloadRef = useRef(comments.reload);
  useEffect(() => {
    commentsReloadRef.current = comments.reload;
  }, [comments.reload]);
  const [awareness, setAwareness] = useState<AwarenessLike | null>(null);
  const roRef = useRef(readOnly);
  roRef.current = readOnly;
  // [grok-F] begin
  const imageEditRef = useRef<string | null>(null);
  const [imageEditId, setImageEditId] = useState<string | null>(null);
  const openImageEdit = useCallback((id: string) => { imageEditRef.current = id; setImageEditId(id); }, []);
  const closeImageEdit = useCallback(() => { imageEditRef.current = null; setImageEditId(null); }, []);
  useEffect(() => { if (readOnly) closeImageEdit(); }, [readOnly, closeImageEdit]);
  // [grok-F] end

  // ---------- загрузка и синхронизация ----------
  useEffect(() => {
    let raf = 0;
    const refresh = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setNodes(docToSnapshot(doc).nodes));
    };
    doc.on("update", refresh);
    const sync = new DesignSync({
      fileId: canvasId,
      doc,
      canEdit,
      wsUrl: props.wsUrl,
      onState: (s, d) => {
        setSaveState(s);
        setSaveDetail(d ?? "");
      },
      onLive: setLive,
      onPeerDrags: setPeerDrags,
      onAwarenessReady: () => setAwareness(syncRef.current?.awareness ?? null),
      onCommentsChanged: () => void commentsReloadRef.current(),
      onSizeWarning: (w) => setSizeWarn((prev) => (prev?.hidden ? { ...w, hidden: true } : w)),
    });
    syncRef.current = sync;
    sync
      .load()
      .then(() => {
        const um = newUndoManager(doc);
        const upd = () => setUndoState({ undo: um.undoStack.length > 0, redo: um.redoStack.length > 0 });
        um.on("stack-item-added", upd);
        um.on("stack-item-popped", upd);
        um.on("stack-cleared", upd);
        umRef.current = um;
        // [grok-B] begin — жест числа держит один пункт undo
        bindScrubUndo(um);
        // [grok-B] end
        setNodes(docToSnapshot(doc).nodes);
        setLoaded(true);
      })
      .catch((e: Error) => setLoadError(e.message));
    return () => {
      cancelAnimationFrame(raf);
      doc.off("update", refresh);
      sync.destroy();
      setAwareness(null);
      // [grok-B] begin
      bindScrubUndo(null);
      // [grok-B] end
      umRef.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId]);

  // ---------- п.5: присутствие (курсоры, выделения, вьюпорт, «следовать») ----------
  // awareness — от DesignSync после подключения (onAwarenessReady); user {id,name,avatar,color} ставит сайдкар из ws-auth.
  const presence = usePresence(awareness, { room: "doc" });
  const peers = usePeers(presence);
  const positions = useCursorPositions(peers);
  useEffect(() => {
    presence?.setSelection(selected);
  }, [presence, selected]);
  useEffect(() => {
    presence?.setViewport(viewportFromStage(view, size, pageId || undefined));
  }, [presence, view, size, pageId]);
  const follow = useFollow(
    presence,
    (vp) => {
      if (vp.pageId && vp.pageId !== pageId && ixRef.current.byId[vp.pageId]) setPageId(vp.pageId);
      setView(stageFromViewport(vp, size));
    },
    // выход из «следовать»: Esc / колесо / pointerdown / стрелки в окне (bindFollowExit)
  );
  const leaderPeer = follow.following ? (presence?.users().find((u) => u.user.id === follow.following)?.user ?? null) : null;
  const pagePeers = useMemo(() => peers.filter((p) => !p.cursor?.pageId || p.cursor.pageId === pageId), [peers, pageId]);

  // страница по умолчанию; пропавшие узлы — из выделения вон
  useEffect(() => {
    if (!loaded) return;
    if (!ix.pages.length) {
      if (!roRef.current) insertNodes(doc, [defaultNode("page", { name: "Страница 1", index: "a0" })], "init");
      return;
    }
    if (!pageId || !ix.byId[pageId]) setPageId(ix.pages[0].id);
    const keep = selRef.current.filter((id) => ix.byId[id] && ix.byId[id].type !== "page");
    if (keep.length !== selRef.current.length) setSelected(keep);
    // Узел только что создан и ещё не попал в индекс (обновление — в следующем кадре): редактор не закрываем (BUG-P2-01).
    if (editingId && !ix.byId[editingId] && !nodesMap(doc).has(editingId)) setEditingId(null);
  }, [ix, loaded, pageId, doc, editingId, setSelected]);

  // Закрыли редактор текста любым путём (blur, клик по холсту, Esc, смена инструмента) — пустой текст удаляем.
  const prevEditing = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevEditing.current;
    prevEditing.current = editingId;
    if (!prev || prev === editingId || roRef.current) return;
    const m = nodesMap(doc).get(prev);
    if (!m || m.get("type") !== "text") return;
    const t = m.get("text");
    if (!String(t instanceof Y.Text ? t.toString() : (t ?? "")).trim()) {
      deleteNodes(doc, [prev], LOCAL_ORIGIN);
      setSelected(selRef.current.filter((id) => id !== prev));
    }
  }, [editingId, doc, setSelected]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ---------- правки ----------
  const say = useCallback((m: string) => {
    setNotice(m);
    if (m) setTimeout(() => setNotice((cur) => (cur === m ? "" : cur)), /не |ошибк/i.test(m) ? 9000 : 5000);
  }, []);

  /** Патчи узлов + авто-размер текста в той же транзакции (одним шагом undo). */
  const patchNodes = useCallback(
    (patches: Record<string, Partial<NodeData>>) => {
      if (roRef.current) return;
      const cur = buildIndex(docToSnapshot(doc).nodes);
      const out: Record<string, Partial<NodeData>> = {};
      for (const [id, p] of Object.entries(patches)) {
        const n = cur.byId[id];
        if (!n) continue;
        const q: Partial<NodeData> = { ...p };
        if (n.type === "text" && ("text" in p || "style" in p || "textAutoResize" in p || "w" in p)) {
          const m = measureText({ ...n, ...q } as NodeData);
          if (m) {
            if ((q.textAutoResize ?? n.textAutoResize ?? "width") === "width") q.w = m.w;
            q.h = m.h;
          }
        }
        out[id] = q;
      }
      updateNodes(doc, out, LOCAL_ORIGIN);
    },
    [doc],
  );

  // QA P2-12: рамка текста после плагинов, undo и догрузки шрифта. Только свои правки (LOCAL/undo), не fixed.
  useEffect(() => {
    if (readOnly) return;
    const map = nodesMap(doc);
    const dirty = new Set<string>();
    const stamps = new Map<string, number>();
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (roRef.current || !dirty.size) return;
      const cur = docToSnapshot(doc).nodes;
      const patches = textRefitPatches([...dirty].map((id) => cur[id]), measureText);
      dirty.clear();
      if (Object.keys(patches).length) doc.transact(() => updateNodes(doc, patches, TEXT_REFIT_ORIGIN), TEXT_REFIT_ORIGIN);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction) => {
      if (tr.origin !== LOCAL_ORIGIN && !(tr.origin instanceof Y.UndoManager)) return;
      const now = Date.now();
      for (const id of touchedNodeIds(events as never)) {
        dirty.add(id);
        stamps.set(id, now);
      }
      schedule();
    };
    const onFonts = () => {
      for (const id of recentIds(stamps, Date.now())) dirty.add(id);
      schedule();
    };
    map.observeDeep(onDeep);
    const offFonts = subscribeFonts(onFonts);
    const fs = typeof document !== "undefined" ? document.fonts : undefined;
    fs?.addEventListener?.("loadingdone", onFonts);
    return () => {
      map.unobserveDeep(onDeep);
      offFonts();
      fs?.removeEventListener?.("loadingdone", onFonts);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [doc, readOnly]);

  /** После перемещений/ресайза детей — группы-предки подгоняются под содержимое (глубже — раньше). */
  const refitGroups = useCallback(
    (ids: string[]) => {
      const cur = buildIndex(docToSnapshot(doc).nodes);
      const groups = new Set<string>();
      for (const id of ids) for (const a of ancestors(cur, id)) if (cur.byId[a]?.type === "group") groups.add(a);
      const order = [...groups].sort((a, b) => ancestors(cur, b).length - ancestors(cur, a).length);
      for (const g of order) fitGroup(doc, g, LOCAL_ORIGIN);
    },
    [doc],
  );

  const topLevel = useCallback((ids: string[]) => {
    const s = new Set(ids);
    return ids.filter((id) => !ancestors(ixRef.current, id).some((a) => s.has(a)));
  }, []);

  // ---------- координаты ----------
  const pointer = useCallback((e: { clientX: number; clientY: number }): Point => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }, []);

  const fitTo = useCallback(
    (b: { x: number; y: number; w: number; h: number } | null) => {
      if (!b) return;
      const pad = 60;
      const scale = Math.max(0.02, Math.min(8, Math.min((size.w - pad * 2) / Math.max(1, b.w), (size.h - pad * 2) / Math.max(1, b.h))));
      setView({ scale, x: size.w / 2 - (b.x + b.w / 2) * scale, y: size.h / 2 - (b.y + b.h / 2) * scale });
    },
    [size],
  );

  const pageBounds = useCallback(
    () => unionBounds(childrenOf(ixRef.current, pageId).filter((n) => n.visible !== false).map((n) => absBounds(ixRef.current, n.id))),
    [pageId],
  );

  const zoomAt = useCallback((factor: number, at?: Point) => {
    const v = viewRef.current;
    const p = at ?? { x: (wrapRef.current?.clientWidth ?? 800) / 2, y: (wrapRef.current?.clientHeight ?? 600) / 2 };
    const scale = Math.max(0.02, Math.min(256, v.scale * factor));
    const w = toWorld(v, p);
    setView({ scale, x: p.x - w.x * scale, y: p.y - w.y * scale });
  }, []);

  // первое открытие страницы — вписать всё
  useEffect(() => {
    if (!loaded || fitted.current || !pageId || size.w < 50) return;
    fitted.current = true;
    const b = pageBounds();
    if (b) fitTo(b);
  }, [loaded, pageId, pageBounds, fitTo, size]);

  // ---------- создание ----------
  const viewportCenterWorld = useCallback(() => toWorld(viewRef.current, { x: size.w / 2, y: size.h / 2 }), [size]);

  const createAt = useCallback(
    (type: NodeType, absBox: { x: number; y: number; w: number; h: number }, parentId: string, extra: Partial<NodeData> = {}) => {
      const cur = buildIndex(docToSnapshot(doc).nodes);
      const pos = localFromAbs(cur, localMatrix({ ...absBox, rotation: 0 }), parentId, absBox.w, absBox.h);
      const n = defaultNode(type, {
        ...contrastDefaults(type, cur, parentId, fieldBgRef.current),
        parentId,
        index: indexBetween(lastChildIndex(cur, parentId), null),
        x: r1(pos.x),
        y: r1(pos.y),
        rotation: pos.rotation,
        w: r1(absBox.w),
        h: r1(absBox.h),
        ...extra,
      });
      if (type === "frame") n.name = `Фрейм ${Object.values(cur.byId).filter((x) => x.type === "frame").length + 1}`;
      insertNodes(doc, [n], LOCAL_ORIGIN);
      return n;
    },
    [doc],
  );

  const insertImages = useCallback(
    async (files: File[], at?: Point) => {
      if (roRef.current) return;
      const isHeic = (f: File) => /\.(heic|heif)$/i.test(f.name) || /^image\/hei[cf]$/i.test(f.type);
      const isVideo = (f: File) => isCanvasVideoFile(f);
      const imgs = files.filter((f) => (isCanvasImageFile(f) && (!f.type || limits.imageMimes.includes(f.type))) || (limits.heic?.enabled && isHeic(f)) || (limits.video?.enabled && isVideo(f)) || (limits.svg?.enabled && (/\.svg$/i.test(f.name) || f.type === "image/svg+xml")));
      if (!imgs.length) return say(`Подходят ${limits.label}`);
      let p = at ?? viewportCenterWorld();
      const ids: string[] = [];
      for (const f of imgs) {
        const kind = sniffMedia(new Uint8Array(await f.slice(0, 4096).arrayBuffer()), f.name).kind;
        const max = kind === "heic" ? limits.heic?.maxBytes ?? 0 : kind === "video" ? limits.video?.maxBytes ?? 0 : kind === "svg" ? limits.svg?.maxBytes ?? 0 : limits.maxImageBytes;
        if (f.size > max) {
          say(`«${f.name}» больше ${formatMb(max)}`);
          continue;
        }
        say(`Загружаю «${f.name}»…`);
        const extra: Record<string, Blob> = {};
        let upload: Blob = f;
        let uploadName = f.name;
        try {
          if (kind === "heic" && limits.heic?.browserConvert) {
            say(`Конвертирую «${f.name}» из HEIC…`);
            const j = await heicToJpegInWorker(f, { maxBytes: max });
            upload = j.jpeg;
            uploadName = f.name.replace(/\.[^.]+$/, "") + ".jpg"; // при ошибке воркера — отправим HEIC, сервер сконвертирует сам
          } else if (kind === "video") {
            const p = await videoPoster(f, { maxBytes: max });
            extra.poster = p.png;
          }
        } catch (e) {
          if (kind === "video") { say((e as Error).message || "Не удалось открыть видео"); continue; }
        }
        const res = await postCanvasUpload(`/api/canvas/${canvasId}/assets`, upload, uploadName, extra, (pct) => say(`Загружаю «${f.name}»… ${pct}%`));
        const j = (await res.json().catch(() => ({}))) as { id?: string; key?: string; width?: number; height?: number; mime?: string; kind?: string; error?: string };
        if (!res.ok || !j.id) {
          say(j.error || "Фото не загрузилось");
          continue;
        }
        const iw = j.width || 400;
        const ih = j.height || 300;
        const k = Math.min(1, 800 / Math.max(iw, ih));
        const w = Math.round(iw * k);
        const h = Math.round(ih * k);
        // [grok-C] begin
        const parent = sectionCreateParent(ixRef.current, pageId, p, containerAt(ixRef.current, pageId, p));
        // [grok-C] end
        const n = createAt("image", { x: p.x - w / 2, y: p.y - h / 2, w, h }, parent, {
          assetId: j.id,
          fit: "fill",
          name: f.name.replace(/\.[^.]+$/, "").slice(0, 80) || (kind === "video" || j.kind === "video" ? "Видео" : kind === "gif" || j.kind === "gif" ? "GIF" : "Фото"),
          ...(kind === "video" || j.kind === "video" ? { assetKind: "video" } : kind === "gif" || j.kind === "gif" || (j.mime || f.type || "").includes("gif") ? { assetKind: "gif" } : {}),
        });
        canvasAssets.register({
          id: j.id,
          assetKey: (j as { key?: string }).key || j.id,
          mime: (j as { mime?: string }).mime || "",
          kind: (j as { kind?: string }).kind || (kind === "video" ? "video" : kind === "gif" || (j.mime || f.type || "").includes("gif") ? "gif" : "image"),
          width: iw,
          height: ih,
        });
        ids.push(n.id);
        p = { x: p.x + 24, y: p.y + 24 };
      }
      if (ids.length) {
        setSelected(ids);
        say("");
      }
    },
    [canvasId, canvasAssets, createAt, limits, pageId, say, setSelected, viewportCenterWorld],
  );

  const importFile = useCallback(
    async (f: File) => {
      if (roRef.current) return;
      const c = viewportCenterWorld();
      const parentId = pageId;
      say(`Импортирую «${f.name}»…`);
      const fd = new FormData();
      fd.append("file", f);
      fd.append("parentId", parentId);
      fd.append("x", String(Math.round(c.x)));
      fd.append("y", String(Math.round(c.y)));
      const res = await fetch(`/api/canvas/${canvasId}/import`, { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as { nodes?: Record<string, NodeData>; rootIds?: string[]; warnings?: string[]; error?: string };
      if (!res.ok || !j.nodes || !j.rootIds) return say(j.error || "Импорт не удался. Проверьте файл и попробуйте ещё раз.");
      const list = Object.values(j.nodes);
      // корни — поверх соседей текущего Y.Doc
      const keys = indicesBetween(lastChildIndex(buildIndex(docToSnapshot(doc).nodes), parentId), null, j.rootIds.length);
      j.rootIds.forEach((rid, i) => {
        const n = j.nodes![rid];
        if (n) Object.assign(n, { parentId, index: keys[i] });
      });
      insertNodes(doc, list, LOCAL_ORIGIN);
      setSelected(j.rootIds);
      say(j.warnings?.length ? `Импорт: ${list.length} узл.; замечания: ${j.warnings.slice(0, 3).join("; ")}` : `Импорт: ${list.length} узл.`);
    },
    [canvasId, doc, pageId, say, setSelected, viewportCenterWorld],
  );

  // ---------- буфер ----------
  const copySelection = useCallback(() => {
    const cur = ixRef.current;
    const roots = topLevel(selRef.current);
    if (!roots.length) return null;
    const all: Record<string, NodeData> = {};
    const absRoots: Record<string, { x: number; y: number; rotation: number }> = {};
    for (const r of roots) {
      for (const id of [r, ...descendants(cur, r)]) all[id] = cur.byId[id];
      const n = cur.byId[r];
      absRoots[r] = localFromAbs(cur, absMatrix(cur, r), null, n.w, n.h);
    }
    const payload = JSON.stringify({ vdDesign: 1, fileId: canvasId, roots, absRoots, nodes: all });
    try {
      localStorage.setItem(CLIP_KEY, payload);
    } catch {
      /* квота */
    }
    pasteCount.current = 0;
    return payload;
  }, [canvasId, topLevel]);

  const pastePayload = useCallback(
    (text: string) => {
      if (roRef.current) return false;
      type Clip = { vdDesign?: number; fileId?: string; roots: string[]; absRoots: Record<string, { x: number; y: number; rotation: number }>; nodes: Record<string, NodeData> };
      let data: Clip;
      try {
        data = JSON.parse(text) as Clip;
      } catch {
        return false;
      }
      if (data?.vdDesign !== 1 || !Array.isArray(data.roots) || !data.nodes) return false;
      const cur = ixRef.current;
      const sel = selRef.current;
      const target = sel.length === 1 && cur.byId[sel[0]]?.type === "frame" && !data.roots.includes(sel[0]) ? sel[0] : pageId;
      pasteCount.current += 1;
      const off = data.roots.some((r) => cur.byId[r]) ? 10 * pasteCount.current : 0;
      const roots = data.roots.filter((r) => data.nodes[r]);
      const { nodes: copies, rootIds } = cloneSubtrees(buildIndex(data.nodes), roots, { parentId: target });
      const keys = indicesBetween(lastChildIndex(cur, target), null, rootIds.length);
      rootIds.forEach((rid, i) => {
        const c = copies.find((n) => n.id === rid)!;
        const a = data.absRoots[roots[i]] ?? { x: c.x, y: c.y, rotation: c.rotation };
        const pos = localFromAbs(cur, localMatrix({ x: a.x + off, y: a.y + off, w: c.w, h: c.h, rotation: a.rotation }), target, c.w, c.h);
        Object.assign(c, { index: keys[i], x: r1(pos.x), y: r1(pos.y), rotation: pos.rotation });
      });
      if (data.fileId && data.fileId !== canvasId && copies.some((n) => n.type === "image")) say("Фото из другого файла здесь не откроются: вложения привязаны к своему файлу");
      insertNodes(doc, copies, LOCAL_ORIGIN);
      setSelected(rootIds);
      return true;
    },
    [canvasId, doc, pageId, say, setSelected],
  );

  const duplicate = useCallback(() => {
    if (roRef.current) return;
    const cur = ixRef.current;
    const roots = topLevel(selRef.current);
    if (!roots.length) return;
    // копия — сразу над оригиналом, со сдвигом 10/10
    const { nodes: all, rootIds: newRoots } = duplicateInPlace(cur, roots, { dx: 10, dy: 10 });
    insertNodes(doc, all, LOCAL_ORIGIN);
    setSelected(newRoots);
  }, [doc, setSelected, topLevel]);

  const removeSelection = useCallback(() => {
    if (roRef.current || !selRef.current.length) return;
    const parents = selRef.current.map((id) => ixRef.current.byId[id]?.parentId).filter(Boolean) as string[];
    doc.transact(() => {
      deleteNodes(doc, selRef.current, LOCAL_ORIGIN);
      const after = buildIndex(docToSnapshot(doc).nodes);
      for (const p of new Set(parents)) if (after.byId[p]?.type === "group") fitGroup(doc, p, LOCAL_ORIGIN);
    }, LOCAL_ORIGIN);
    setSelected([]);
  }, [doc, setSelected]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      if (roRef.current) return;
      const cur = ixRef.current;
      const roots = topLevel(selRef.current).filter((id) => !cur.byId[id]?.locked);
      if (!roots.length) return;
      const patches: Record<string, Partial<NodeData>> = {};
      for (const id of roots) {
        const n = cur.byId[id];
        const d = deltaToParent(cur, n.parentId, { x: dx, y: dy });
        patches[id] = { x: r1(n.x + d.x), y: r1(n.y + d.y) };
      }
      doc.transact(() => {
        updateNodes(doc, patches, LOCAL_ORIGIN);
        refitGroups(roots);
      }, LOCAL_ORIGIN);
    },
    [doc, refitGroups, topLevel],
  );

  // ---------- экспорт ----------
  const exportTarget = useCallback(() => {
    const cur = ixRef.current;
    const sel = topLevel(selRef.current);
    if (sel.length === 1 && cur.byId[sel[0]]?.type === "frame") return { t: { rootId: sel[0] }, label: `Фрейм «${cur.byId[sel[0]].name}»`, frames: [sel[0]] };
    // [grok-C] begin
    if (sel.length === 1 && isSliceNode(cur.byId[sel[0]])) {
      const n = cur.byId[sel[0]];
      return { t: { rootId: n.id }, label: `Срез «${n.name}»`, frames: [] as string[] };
    }
    // [grok-C] end
    if (sel.length)
      return { t: { nodeIds: sel }, label: `Выделение (${sel.length})`, frames: sel.filter((id) => cur.byId[id]?.type === "frame" && cur.byId[id]?.parentId === pageId) };
    return { t: { rootId: pageId }, label: `Страница «${cur.byId[pageId]?.name ?? ""}»`, frames: [] as string[] };
  }, [pageId, topLevel]);

  const doExport = useCallback(
    async (kind: "png1" | "png2" | "svg" | "pdf") => {
      const { t } = exportTarget();
      // имя файла: «Название — Фрейм» при выделенном фрейме (UX-смоук P2-12)
      const fr = t.rootId && t.rootId !== pageId ? ixRef.current.byId[t.rootId]?.name : "";
      const base = `${props.title || "design"}${fr ? ` — ${fr}` : ""}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120);
      try {
        if (kind === "svg") {
          download(await exportSvgBlob(canvasId, doc, t), `${base}.svg`);
        } else if (kind === "png1" || kind === "png2") {
          const s = kind === "png2" ? 2 : 1;
          download(await exportPngBlob(canvasId, doc, t, s), `${base}${s > 1 ? "@2x" : ""}.png`);
        } else {
          say("Готовлю PDF…");
          await syncRef.current?.flush();
          // при живом WS doc.bin пишет сайдкар с debounce 2 с (макс. 10 с)
          if (syncRef.current?.live) await new Promise((r) => setTimeout(r, 2500));
          const res = await fetch(`/api/canvas/${canvasId}/export/pdf`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // QA P1-1: та же цель, что у SVG/PNG — страница/фрейм ({rootId}) или выделение ({nodeIds})
            body: JSON.stringify(t),
          });
          if (!res.ok) {
            const j = (await res.json().catch(() => ({}))) as { error?: string };
            return say(j.error || "PDF не получился");
          }
          download(await res.blob(), `${base}.pdf`);
          const warn = res.headers.get("X-Export-Warning");
          say(warn ? decodeURIComponent(warn) : "");
        }
      } catch (e) {
        say(`Экспорт не удался: ${(e as Error).message}`);
      }
    },
    [canvasId, doc, exportTarget, pageId, props.title, say],
  );

  // QA: палитра Ctrl+K — команды ядра (плагины D добавляет PluginsDock)
  const actionHost = useRef({ doExport, comments, readOnly: !canEdit, pageId });
  useEffect(() => {
    actionHost.current = { doExport, comments, readOnly: !canEdit, pageId };
  });
  useEffect(() => {
    const items = coreActions({
      tool: (id) => setTool(id),
      exportAs: (kind) => void actionHost.current.doExport(kind),
      present: () => window.open(presentHref(canvasId, actionHost.current.pageId), "_blank", "noopener"),
      comments: () => actionHost.current.comments.setOpen(!actionHost.current.comments.open),
      resources: () => toggleResourcesPanel(),
      devMode: () => setEditorMode(toggleDevMode(getEditorMode())),
      readOnly: actionHost.current.readOnly,
    });
    const offs = items.map((item) => registerAction(item));
    return () => offs.forEach((off) => off());
  }, [canvasId, canEdit]);

  // QA C-8: замена шрифта в клиентском SVG/PNG — то же предупреждение, что X-Export-Warning у PDF
  useEffect(() => subscribeFontWarnings((m) => say(m)), [say]);

  // ---------- превью в списке (не чаще раза в 30 с) ----------
  const lastThumb = useRef(0);
  useEffect(() => {
    // во время правки текста не снимаем (оверлей скрывается на время снимка)
    if (readOnly || saveState !== "saved" || !loaded || !pageId || editingId) return;
    const since = Date.now() - lastThumb.current;
    const t = setTimeout(async () => {
      const stage = stageRef.current;
      const b = pageBounds();
      if (!stage || !b) return;
      lastThumb.current = Date.now();
      const v = viewRef.current;
      const k = Math.min(2, 640 / Math.max(1, Math.max(b.w, b.h) * v.scale));
      overlayRef.current?.visible(false);
      try {
        // P2-06: Blob напрямую из Konva (fetch(data:) режется CSP connect-src — превью не сохранялись)
        const blob = (await stage.toBlob({ x: b.x * v.scale + v.x, y: b.y * v.scale + v.y, width: b.w * v.scale, height: b.h * v.scale, pixelRatio: k, mimeType: "image/png" })) as Blob | null;
        if (blob && blob.size < 1024 * 1024) await fetch(`/api/canvas/${canvasId}/thumb`, { method: "POST", body: blob, headers: { "Content-Type": "image/png" } });
      } catch {
        /* превью необязательно */
      } finally {
        overlayRef.current?.visible(true);
      }
    }, Math.max(4000, 30_000 - since));
    return () => clearTimeout(t);
  }, [canvasId, loaded, pageBounds, pageId, readOnly, saveState, nodes, editingId]);

  // ---------- мышь ----------
  const hitIdAt = useCallback((target: Konva.Node | null): { id: string | null; label: boolean; anchor: boolean } => {
    if (!target || target === stageRef.current) return { id: null, label: false, anchor: false };
    if (target.findAncestor("Transformer")) return { id: null, label: false, anchor: true };
    const lbl = target.getAttr("vdLabelFor") as string | undefined;
    if (lbl) return { id: lbl, label: true, anchor: false };
    const g = target.hasName("vd-node") ? target : target.findAncestor(".vd-node");
    return { id: g ? g.id() : null, label: false, anchor: false };
  }, []);

  // QA P2-9: пункты ПКМ «Добавить автолейаут», «Создать компонент», «Экземпляр», «К мастеру», «Отвязать», «Сбросить»
  // делают то же, что кнопки инспектора B (раньше никто не регистрировал обработчики — пункты были серыми)
  useEffect(() => {
    if (readOnly) return;
    const run = (res: { selected: string[] } | { error: string }) => {
      if ("error" in res) say(res.error);
      else setSelected(res.selected);
    };
    const offs = [
      registerMenuAction("auto-layout", ({ ids }) => run(toggleAutoLayout(doc, ids))),
      registerMenuAction("component", ({ ids }) => run(createComponent(doc, ids))),
      registerComponentOps(({ ids, op }) => {
        const id = ids[0];
        if (!id) return;
        if (op === "instance") run(createInstance(doc, id));
        else if (op === "variant") run(addVariant(doc, id));
        else if (op === "detach") run(detachInstance(doc, id));
        else if (op === "reset") run(resetOverrides(doc, id));
        else if (op === "master") {
          const cur = ixRef.current;
          const m = masterIdOf(cur.byId[id]);
          if (!m || !cur.byId[m]) return say("Мастер не найден");
          const page = pageOfSafe(cur, m);
          if (page) setPageId(page);
          setSelected([m]);
        }
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [doc, readOnly, say, setSelected]);

  // [grok-A] begin
  const layerMenu = useDesignMenu({
    doc, ix, pageId: pageId || "", canvasId, readOnly, selected, setSelected, say, stageRef, hitIdAt,
    clientToWorld: (x, y) => {
      const el = wrapRef.current;
      if (!el) return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      return toWorld(viewRef.current, { x: x - r.left, y: y - r.top });
    },
    zoomFit: () => fitTo(pageBounds()),
    setHover: (id) => {
      hoverRef.current = id;
      setHoverId(id);
    },
    copySelection, pastePayload, duplicate, removeSelection,
  });
  const editVectorRef = useRef<(id: string) => void>(() => {});
  const vectors = useVectorDraw({
    doc, ix, pageId, readOnly, view, tool, space, wrapRef, setSelected, editVectorRef,
    stopCapturing: () => umRef.current?.stopCapturing(),
    onArm: () => setTool("select"),
    color: ink.sel,
    themeBg: field.bg,
  });
  // [grok-A+C] begin — перо, карандаш, многоугольник и звезда A в нижней панели C (registerToolbarItem).
  // Хоткеи P / Shift+P / Y остаются у useVectorDraw; S теперь «Срез» C, у звезды хоткея нет.
  const armVector = useRef(vectors.arm);
  useEffect(() => {
    armVector.current = vectors.arm;
  });
  useEffect(() => {
    const items: ToolbarItem[] = [
      { id: "pen", group: "pen", menu: "pen", label: "Перо", hint: "P", order: 10, editOnly: true, icon: "pen", kind: "tool", run: () => armVector.current("pen") },
      { id: "pencil", group: "pen", menu: "pen", label: "Карандаш", hint: "Shift+P", order: 20, editOnly: true, icon: "pencil", kind: "tool", run: () => armVector.current("pencil") },
      { id: "polygon", group: "shape", menu: "shape", label: "Многоугольник", hint: "Y", order: 50, editOnly: true, icon: "polygon", kind: "tool", run: () => armVector.current("polygon") },
      { id: "star", group: "shape", menu: "shape", label: "Звезда", order: 60, editOnly: true, icon: "star", kind: "tool", run: () => armVector.current("star") },
    ];
    const offs = items.map(registerToolbarItem);
    return () => offs.forEach((off) => off());
  }, []);
  // [grok-A+C] end
  const shapes = useShapeHandles({
    doc, ix, pageId: pageId || "", selected, readOnly, view, tool, space, wrapRef,
    suspended: vectors.drawing,
    color: ink.sel,
    holdUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.stopCapturing();
      um.captureTimeout = 60_000;
    },
    releaseUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.captureTimeout = 400;
      um.stopCapturing();
    },
  });
  const arcs = useEllipseArc({
    doc, ix, pageId: pageId || "", selected, readOnly, view, tool, space, wrapRef,
    suspended: vectors.drawing,
    color: ink.sel,
    holdUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.stopCapturing();
      um.captureTimeout = 60_000;
    },
    releaseUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.captureTimeout = 400;
      um.stopCapturing();
    },
  });
  const radii = useRadiusHandles({
    doc, ix, pageId: pageId || "", selected, readOnly, view, tool, space, wrapRef,
    suspended: vectors.drawing,
    color: ink.sel,
    holdUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.stopCapturing();
      um.captureTimeout = 60_000;
    },
    releaseUndo: () => {
      const um = umRef.current;
      if (!um) return;
      um.captureTimeout = 400;
      um.stopCapturing();
    },
  });
  // [grok-A] end

  // Начало перетаскивания выделенного: снимок позиций, индекс прилипания. Общий для нажатия на выделенный
  // объект и для волны 1 п.2 (нажали на невыделенный и потянули — сразу едет).
  // opts.dup: ids — уже корни копий Alt-дубля (их ещё нет в ixRef), undo-группу не закрываем — вставка и сдвиг одним шагом.
  const beginMoveRef = useRef<(cur: NodeIndex, ids: string[], s: Point, opts?: { dup?: boolean }) => Gesture | null>(() => null);
  useEffect(() => {
  beginMoveRef.current = (cur, ids, s, opts) => {
    const roots = (opts?.dup ? ids : topLevel(ids)).filter((id) => !cur.byId[id]?.locked);
    if (!roots.length) return null;
    const starts: Record<string, { x: number; y: number; parentId: string | null }> = {};
    for (const id of roots) starts[id] = { x: cur.byId[id].x, y: cur.byId[id].y, parentId: cur.byId[id].parentId };
    snapIndexRef.current = buildSnapIndex({
      ix: cur,
      movingIds: roots,
      viewport: viewportWorld(viewRef.current, sizeRef.current),
      zoom: viewRef.current.scale,
      extraSnapLines: extraSnapLinesRef.current,
    });
    snapStartBoxRef.current = unionSnapBoxes(roots.map((id) => absBounds(cur, id)));
    if (!opts?.dup) umRef.current?.stopCapturing();
    return { kind: "move", s, ix: cur, starts, moved: false, dx: 0, dy: 0, dup: opts?.dup };
  };
  });

  const onMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const ev = e.evt;
      const sp = pointer(ev);
      const w = toWorld(viewRef.current, sp);
      if (editingId) setEditingId(null);
      if (ev.button === 1 || space || tool === "hand") {
        ev.preventDefault();
        gesture.current = { kind: "pan", s: sp, v0: viewRef.current };
        return;
      }
      if (ev.button !== 0) return;
      const cur = ixRef.current;
      if (tool !== "select") {
        if (roRef.current) return;
        // [grok-C] begin
        gesture.current = { kind: "create", tool, a: w, b: w, parentId: sectionCreateParent(cur, pageId, w, containerAt(cur, pageId, w)) };
        // [grok-C] end
        setPreview({ a: w, b: w, kind: "create", tool });
        return;
      }
      const hit = hitIdAt(e.target);
      if (hit.anchor) return; // ручки трансформера
      const deep = ev.ctrlKey || ev.metaKey;
      const hitId = hit.id ? (hit.label ? hit.id : selectableFor(cur, hit.id, deep)) : null;
      hoverRef.current = null;
      setHoverId(null);
      const decision = selectOnDown({ hitId, selected: selRef.current, shift: ev.shiftKey });
      if (decision.action === "toggle-off") {
        setSelected(decision.next);
        return;
      }
      if (decision.action === "marquee") {
        if (!ev.shiftKey) setSelected([]);
        gesture.current = { kind: "marquee", a: w, b: w, container: pageId, base: decision.base };
        setPreview({ a: w, b: w, kind: "marquee" });
        return;
      }
      if (decision.action === "pending") {
        setSelected(decision.next);
        gesture.current = { kind: "pending", a: w, hitId: decision.hitId, viaLabel: Boolean(hit.label), base: decision.base, next: decision.next, pageId };
        return;
      }
      setSelected(decision.next);
      if (roRef.current) return;
      gesture.current = beginMoveRef.current(cur, decision.next, w);
    },
    [editingId, hitIdAt, pageId, pointer, setSelected, space, tool],
  );

  useEffect(() => {
    let raf = 0;
    let last: MouseEvent | null = null;
    const step = () => {
      raf = 0;
      const g = gesture.current;
      const ev = last;
      if (!g || !ev || !wrapRef.current) return;
      const sp = pointer(ev);
      const w = toWorld(viewRef.current, sp);
      if (g.kind === "pan") {
        setView({ ...g.v0, x: g.v0.x + sp.x - g.s.x, y: g.v0.y + sp.y - g.s.y });
      } else if (g.kind === "move") {
        const planned = planDragMove({
          start: g.s,
          world: w,
          scale: viewRef.current.scale,
          alreadyMoved: g.moved,
          shiftKey: ev.shiftKey,
          altKey: ev.altKey,
          ctrlKey: ev.ctrlKey || ev.metaKey,
          spaceHeld: spaceRef.current,
          ix: ixRef.current,
          pageId: pageIdRef.current,
          nodeIds: Object.keys(g.starts),
          snap: (input) => {
            const index = snapIndexRef.current;
            const startBox = snapStartBoxRef.current;
            if (!index || !startBox) return { dx: input.dx, dy: input.dy };
            const r = snapMove({ index, startBox, dx: input.dx, dy: input.dy, ctrlKey: input.ctrlKey });
            setGuides(r.guides);
            if (snapDebugRef.current) setSnapMs(r.ms);
            return { dx: r.dx, dy: r.dy };
          },
        });
        if (planned.ignore) return;
        // волна 2 п.1: Alt в начале перетаскивания — дубль на месте, тянется копия, оригинал остаётся.
        // Вставка и итоговый сдвиг — один шаг отмены (captureTimeout держим до pointerup).
        if (!g.moved && !g.dup && ev.altKey && !roRef.current) {
          const um = umRef.current;
          const { nodes, rootIds } = duplicateInPlace(ixRef.current, Object.keys(g.starts));
          if (rootIds.length) {
            if (um) {
              um.stopCapturing();
              um.captureTimeout = 60_000;
            }
            insertNodes(doc, nodes, LOCAL_ORIGIN);
            const after = buildIndex(docToSnapshot(doc).nodes);
            const mv = beginMoveRef.current(after, rootIds, g.s, { dup: true });
            if (mv && mv.kind === "move") {
              g.starts = mv.starts;
              g.ix = mv.ix;
              g.dup = true;
              setSelected(rootIds);
              step();
              return;
            }
          }
        }
        g.moved = true;
        g.dx = planned.dx;
        g.dy = planned.dy;
        // SCHEMA v1.1.3: во время перетаскивания Y.Doc не трогаем — только локальная отрисовка и awareness `drag`
        const d0: DragState = { nodeIds: Object.keys(g.starts), dx: planned.dx, dy: planned.dy };
        setLocalDrag(d0);
        syncRef.current?.setDrag(d0);
        setDropParentId(planned.dropParentId);
      } else if (g.kind === "pending") {
        const dist = Math.hypot(w.x - g.a.x, w.y - g.a.y) * viewRef.current.scale;
        if (!pendingBecomesMarquee(dist)) return;
        if (!roRef.current && pendingDragAction({ ix: ixRef.current, hitId: g.hitId, viaLabel: g.viaLabel }) === "move") {
          const mv = beginMoveRef.current(ixRef.current, g.next, g.a);
          if (mv) {
            gesture.current = mv;
            step();
            return;
          }
        }
        setSelected(g.base);
        gesture.current = { kind: "marquee", a: g.a, b: w, container: g.pageId, base: g.base };
        setPreview({ a: g.a, b: w, kind: "marquee" });
      } else if (g.kind === "marquee") {
        g.b = w;
        setPreview({ a: g.a, b: w, kind: "marquee" });
      } else if (g.kind === "create") {
        let b = w;
        if (ev.shiftKey && g.tool !== "line" && g.tool !== "arrow" && g.tool !== "text") {
          const s = Math.max(Math.abs(w.x - g.a.x), Math.abs(w.y - g.a.y));
          b = { x: g.a.x + Math.sign(w.x - g.a.x || 1) * s, y: g.a.y + Math.sign(w.y - g.a.y || 1) * s };
        }
        g.b = b;
        setPreview({ a: g.a, b, kind: "create", tool: g.tool });
      }
    };
    const move = (ev: MouseEvent) => {
      if (!gesture.current) return;
      last = ev;
      if (!raf) raf = requestAnimationFrame(step);
    };
    const up = (ev: MouseEvent) => {
      const g = gesture.current;
      if (!g) return;
      if (raf) cancelAnimationFrame(raf);
      last = ev;
      step();
      gesture.current = null;
      setPreview(null);
      const cur = buildIndex(docToSnapshot(doc).nodes);
      if (g.kind === "move") {
        if (g.moved) {
          // итог — одной транзакцией на pointerup (один шаг undo: сдвиг + смена родителя)
          const curPt = toWorld(viewRef.current, pointer(ev));
          const { patches, roots, newParent } = planDragEnd({
            starts: g.starts,
            dx: g.dx,
            dy: g.dy,
            ix: g.ix,
            pageId: pageIdRef.current,
            cursor: curPt,
            spaceHeld: spaceRef.current,
          });
          if (!g.dup) umRef.current?.stopCapturing();
          applyMoveAndReparent(doc, patches, roots, newParent, LOCAL_ORIGIN, () => refitGroups(roots));
          umRef.current?.stopCapturing();
        }
        if (g.dup && umRef.current) {
          umRef.current.stopCapturing();
          umRef.current.captureTimeout = 400;
        }
        setLocalDrag(null);
        setDropParentId(null);
        setGuides([]);
        if (snapDebugRef.current) setSnapMs(null);
        snapIndexRef.current = null;
        snapStartBoxRef.current = null;
        syncRef.current?.setDrag(null);
      } else if (g.kind === "marquee") {
        const box = { x: Math.min(g.a.x, g.b.x), y: Math.min(g.a.y, g.b.y), w: Math.abs(g.b.x - g.a.x), h: Math.abs(g.b.y - g.a.y) };
        if (box.w * viewRef.current.scale < 2 && box.h * viewRef.current.scale < 2) return;
        // волна 2 п.2: «только целиком» — Ctrl/⌘ (решение владельца 24.11); Alt на рамку не влияет
        const hits = marqueeHits(cur, g.container, box, { mode: marqueeModeFor(ev) });
        setSelected([...new Set([...g.base, ...hits])]);
      } else if (g.kind === "create") {
        const a = g.a;
        const b = g.b;
        const dragged = Math.hypot(b.x - a.x, b.y - a.y) * viewRef.current.scale > 4;
        umRef.current?.stopCapturing();
        let n: NodeData;
        if (g.tool === "line" || g.tool === "arrow") {
          const end = dragged ? b : { x: a.x + 100, y: a.y };
          const x = Math.min(a.x, end.x);
          const y = Math.min(a.y, end.y);
          n = createAt(g.tool, { x, y, w: Math.max(1, Math.abs(end.x - a.x)), h: Math.abs(end.y - a.y) }, g.parentId, {
            points: [
              { x: r1(a.x - x), y: r1(a.y - y) },
              { x: r1(end.x - x), y: r1(end.y - y) },
            ],
            ...(g.tool === "arrow" ? { endHead: "triangle" } : {}),
          });
        } else if (g.tool === "text") {
          const box = dragged
            ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(b.x - a.x)), h: Math.max(1, Math.abs(b.y - a.y)) }
            : { x: a.x, y: a.y, w: 1, h: 30 };
          n = createAt("text", box, g.parentId, { text: "", textAutoResize: dragged ? "height" : "width" });
          const m = measureText(n);
          if (m) updateNodes(doc, { [n.id]: { w: dragged ? n.w : m.w, h: m.h } }, LOCAL_ORIGIN);
          setEditingId(n.id);
        } else {
          let box = dragged
            ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
            : { x: a.x, y: a.y, w: 100, h: 100 };
          // [grok-C] begin
          if (g.tool === "frame" && !dragged) {
            let stored: string | null = null;
            try {
              stored = localStorage.getItem(FRAME_PRESET_KEY);
            } catch {
              stored = null;
            }
            const size = clickFrameSize(stored);
            box = { ...box, w: size.w, h: size.h };
          }
          // [grok-C] end
          if (g.tool === "section" || g.tool === "slice") {
            const drawn = regionNode(g.tool, Object.values(cur.byId));
            n = createAt(drawn.type, box, g.parentId, drawn.extra);
          } else {
            const type: NodeType = g.tool === "frame" ? "frame" : g.tool === "ellipse" ? "ellipse" : "rect";
            n = createAt(type, box, g.parentId);
          }
        }
        setSelected([n.id]);
        setTool("select");
      }
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [createAt, doc, pointer, refitGroups, setSelected]);

  const onDblClick = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const hit = hitIdAt(e.target);
      if (!hit.id) return;
      const cur = ixRef.current;
      const sel = selRef.current;
      // двойной клик по группе — на уровень внутрь
      if (sel.length === 1 && cur.byId[sel[0]]?.type === "group") {
        const chain = [hit.id, ...ancestors(cur, hit.id)];
        const idx = chain.indexOf(sel[0]);
        if (idx > 0) {
          setSelected([chain[idx - 1]]);
          return;
        }
      }
      const n = cur.byId[hit.id];
      // [grok-A] begin — точки вектора после погружения в группу
      if (n?.type === "vector" && n.path && !roRef.current && !n.locked) {
        editVectorRef.current(n.id);
        return;
      }
      // [grok-A] end
      // [grok-F] begin
      if (n && canOpenImageEdit(n, !roRef.current)) { setSelected([n.id]); openImageEdit(n.id); return; }
      // [grok-F] end
      if (n?.type === "text" && !roRef.current && !n.locked) {
        setSelected([n.id]);
        setEditingId(n.id);
      }
    },
    [hitIdAt, setSelected, openImageEdit],
  );

  // настройка «колесо = зум» для привыкших (localStorage, по умолчанию — пан)
  const [wheelZoom, setWheelZoom] = useState(false);
  useEffect(() => {
    try {
      setWheelZoom(localStorage.getItem("vd-canvas-wheel") === "zoom");
    } catch {
      /* без localStorage — пан */
    }
  }, []);
  const toggleWheel = useCallback(() => {
    setWheelZoom((w) => {
      try {
        localStorage.setItem("vd-canvas-wheel", w ? "pan" : "zoom");
      } catch {
        /* ignore */
      }
      return !w;
    });
  }, []);

  const onWheel = useCallback(
    (e: Konva.KonvaEventObject<WheelEvent>) => {
      const ev = e.evt;
      ev.preventDefault();
      const v = viewRef.current;
      const zoom = ev.ctrlKey || ev.metaKey || wheelZoom;
      if (!zoom || (ev.shiftKey && !ev.ctrlKey && !ev.metaKey)) {
        // 2.1-a (R3): колесо = пан (Shift — по горизонтали); Ctrl/⌘ + колесо и щипок — зум
        const dx = ev.shiftKey ? ev.deltaY || ev.deltaX : ev.deltaX;
        const dy = ev.shiftKey ? 0 : ev.deltaY;
        setView({ ...v, x: v.x - dx, y: v.y - dy });
        return;
      }
      zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey || ev.metaKey ? 0.01 : 0.0015)), pointer(ev));
    },
    [pointer, zoomAt, wheelZoom],
  );

  // ---------- трансформер ----------
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const list = editingId
      ? []
      : selected
          .filter((id) => ix.byId[id] && !ix.byId[id].locked && ix.byId[id].visible !== false && pageOfSafe(ix, id) === pageId)
          .map((id) => stage.findOne(`#${id}`))
          .filter((n): n is Konva.Node => Boolean(n));
    tr.nodes(list);
    tr.getLayer()?.batchDraw();
  }, [selected, ix, editingId, pageId]);

  const boundBoxFunc = useCallback((oldBox: { x: number; y: number; width: number; height: number; rotation: number }, newBox: { x: number; y: number; width: number; height: number; rotation: number }) => {
    if (Math.abs(newBox.width) < 1 || Math.abs(newBox.height) < 1) return oldBox;
    const rotOnly =
      Math.abs(oldBox.rotation - newBox.rotation) > 1e-3 &&
      Math.abs(oldBox.width - newBox.width) < 1e-3 &&
      Math.abs(oldBox.height - newBox.height) < 1e-3;
    if (rotOnly) return newBox;
    const index = snapIndexRef.current;
    if (!index) return newBox;
    const r = snapResize({
      index,
      startBox: aabbFromRotated(oldBox),
      nextBox: aabbFromRotated(newBox),
      ctrlKey: ctrlHeldRef.current,
    });
    setGuides(r.guides);
    if (snapDebugRef.current) setSnapMs(r.ms);
    return applySnappedAabb(newBox, r.box);
  }, []);

  const onTransformStart = useCallback(() => {
    umRef.current?.stopCapturing();
    const tr = trRef.current;
    const cur = ixRef.current;
    const ids = (tr?.nodes() ?? []).map((n) => n.id()).filter((id) => cur.byId[id]);
    snapIndexRef.current = buildSnapIndex({
      ix: cur,
      movingIds: ids,
      viewport: viewportWorld(viewRef.current, sizeRef.current),
      zoom: viewRef.current.scale,
      extraSnapLines: extraSnapLinesRef.current,
    });
    setGuides([]);
  }, []);

  const onTransformEnd = useCallback(() => {
    setGuides([]);
    if (snapDebugRef.current) setSnapMs(null);
    snapIndexRef.current = null;
    const tr = trRef.current;
    if (!tr || roRef.current) return;
    const cur = ixRef.current;
    const patches: Record<string, Partial<NodeData>> = {};
    const scaleKids = (id: string, sx: number, sy: number) => {
      for (const d of descendants(cur, id)) {
        const c = cur.byId[d];
        const p: Partial<NodeData> = { x: r1(c.x * sx), y: r1(c.y * sy), w: r1(c.w * sx), h: r1(c.h * sy) };
        if (c.points) p.points = c.points.map((q) => ({ x: r1(q.x * sx), y: r1(q.y * sy) }));
        patches[d] = p;
      }
    };
    for (const node of tr.nodes()) {
      const id = node.id();
      const n = cur.byId[id];
      if (!n) continue;
      const sx = Math.abs(node.scaleX());
      const sy = Math.abs(node.scaleY());
      const w = n.w * sx;
      const h = n.h * sy;
      // позиция Konva-группы — центр узла в координатах родителя
      const p: Partial<NodeData> = {
        x: r1(node.x() - w / 2),
        y: r1(node.y() - h / 2),
        w: r1(w),
        h: r1(h),
        rotation: Math.round(normDeg(node.rotation()) * 100) / 100,
      };
      if (n.points) p.points = n.points.map((q) => ({ x: r1(q.x * sx), y: r1(q.y * sy) }));
      // frame детей не масштабирует (constraints left/top), group — масштабирует
      if (n.type === "group" && (sx !== 1 || sy !== 1)) scaleKids(id, sx, sy);
      if (n.type === "text" && (Math.abs(sx - 1) > 1e-3 || Math.abs(sy - 1) > 1e-3)) {
        p.textAutoResize = Math.abs(sy - 1) > 1e-3 ? "fixed" : "height";
      }
      node.scale({ x: 1, y: 1 });
      patches[id] = p;
    }
    umRef.current?.stopCapturing();
    doc.transact(() => {
      patchNodes(patches);
      refitGroups(Object.keys(patches));
    }, LOCAL_ORIGIN);
    umRef.current?.stopCapturing();
  }, [doc, patchNodes, refitGroups]);

  // ---------- слои ----------
  const onLayerDrop = useCallback(
    (dragIds: string[], targetId: string, pos: DropPos) => {
      if (roRef.current) return;
      const cur = buildIndex(docToSnapshot(doc).nodes);
      // [grok-A] begin — тот же порядок, что раньше, через planLayerDrop (тест перестановки)
      const plan = planLayerDrop(cur, dragIds, targetId, pos);
      if (!plan) return;
      const { parentId, ordered } = plan;
      const keys = indicesBetween(plan.lo, plan.hi, ordered.length);
      // [grok-A] end
      const oldParents = ordered.map((id) => cur.byId[id].parentId!).filter(Boolean);
      doc.transact(() => {
        ordered.forEach((id, i) => moveNode(doc, id, parentId, keys[i], LOCAL_ORIGIN, cur));
        const after = buildIndex(docToSnapshot(doc).nodes);
        for (const p of new Set([...oldParents, parentId])) if (after.byId[p]?.type === "group") fitGroup(doc, p, LOCAL_ORIGIN);
      }, LOCAL_ORIGIN);
      setSelected(ordered);
    },
    [doc, setSelected],
  );

  const addPage = useCallback(() => {
    if (roRef.current) return;
    const cur = ixRef.current;
    const last = cur.pages[cur.pages.length - 1];
    const p = defaultNode("page", { name: `Страница ${cur.pages.length + 1}`, index: indexBetween(last?.index ?? null, null) });
    insertNodes(doc, [p], LOCAL_ORIGIN);
    setPageId(p.id);
    setSelected([]);
  }, [doc, setSelected]);

  // ---------- клавиатура и буфер ----------
  useEffect(() => {
    const doReorder = (up: boolean, far: boolean) => {
      if (roRef.current || !selRef.current.length) return;
      reorder(doc, selRef.current, up ? (far ? "front" : "forward") : far ? "back" : "backward", LOCAL_ORIGIN);
    };
    const tryTextHotkey = (e: KeyboardEvent) => {
      const kind = textHotkeyKind(e);
      if (!kind) return false;
      const editor = document.activeElement instanceof HTMLTextAreaElement && document.activeElement.dataset.testid === "text-editor";
      const typingElsewhere = isTypingTarget(e.target) && !editor;
      const sel = selRef.current;
      const selected = sel.length === 1 ? ixRef.current.byId[sel[0]] : undefined;
      const textSelected = Boolean(selected && selected.type === "text");
      if (!hotkeyFocus({ editor, textSelected, typingElsewhere })) return false;
      if (roRef.current) return false;
      const caret = getTextCaret();
      const id = editor && caret?.id ? caret.id : selected?.id;
      const node = id ? ixRef.current.byId[id] : undefined;
      if (!id || !node || node.type !== "text") return false;
      e.preventDefault();
      const range = editor && caret && caret.id === id ? { start: caret.start, end: caret.end } : null;
      const view = styleOverRange(node, range && range.start !== range.end ? range : null).style;
      applyTextStyle(doc, id, applyHotkeyPatch(view, kind, hotkeyDir(e.code)), range);
      return true;
    };
    textHotkeyRef.current = tryTextHotkey;
    const down = (e: KeyboardEvent) => {
      ctrlHeldRef.current = e.ctrlKey || e.metaKey;
      if (e.key === "Alt" || e.code === "AltLeft" || e.code === "AltRight") {
        altHeldRef.current = true;
        setAltHeld(true);
      }
      // [grok-F] begin
      if (imageEditRef.current) return;
      // [grok-F] end
      if (tryTextHotkey(e)) return;
      if (isTypingTarget(e.target)) return;
      // [grok-B] begin
      if (
        layoutHotkey(e, {
          doc,
          ix: ixRef.current,
          ids: selRef.current,
          readOnly: roRef.current,
          setSelected,
          say,
          onPatchMany: (patches) => {
            doc.transact(() => {
              patchNodes(patches);
              refitGroups(Object.keys(patches));
            }, LOCAL_ORIGIN);
          },
        })
      )
        return;
      // [grok-B] end
      // [grok-C] begin
      if (viewProtoRef.current?.onKey(e)) return;
      // [grok-C] end
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      const code = e.code;
      const um = umRef.current;
      if (code === "Space" || k === " ") {
        if (!e.repeat) setSpace(true);
        e.preventDefault();
        return;
      }
      if (mod && code === "KeyZ") {
        e.preventDefault();
        if (roRef.current || !um) return;
        if (e.shiftKey) um.redo();
        else um.undo();
        return;
      }
      if (mod && code === "KeyY") {
        e.preventDefault();
        if (!roRef.current) um?.redo();
        return;
      }
      if (mod && code === "KeyD") {
        e.preventDefault();
        duplicate();
        return;
      }
      if (mod && code === "KeyA") {
        e.preventDefault();
        const cur = ixRef.current;
        const sel = selRef.current;
        const parent = sel.length ? (cur.byId[sel[0]]?.parentId ?? pageId) : pageId;
        setSelected(childrenOf(cur, parent).filter((n) => n.visible !== false && !n.locked).map((n) => n.id));
        return;
      }
      if (mod && code === "KeyG") {
        e.preventDefault();
        if (roRef.current) return;
        const cur = ixRef.current;
        if (e.shiftKey) {
          const out: string[] = [];
          doc.transact(() => {
            for (const id of selRef.current) if (cur.byId[id]?.type === "group") out.push(...ungroupNode(doc, id, LOCAL_ORIGIN));
          }, LOCAL_ORIGIN);
          if (out.length) setSelected(out);
        } else {
          const roots = topLevel(selRef.current);
          if (!roots.length) return;
          const parent = cur.byId[roots[0]].parentId;
          if (roots.some((id) => cur.byId[id].parentId !== parent)) return say("Группировать можно объекты одного родителя");
          const g = groupNodes(doc, roots, LOCAL_ORIGIN);
          if (g) setSelected([g]);
        }
        return;
      }
      if (mod && (code === "Equal" || code === "NumpadAdd" || k === "=" || k === "+")) {
        e.preventDefault();
        zoomAt(1.25);
        return;
      }
      if (mod && (code === "Minus" || code === "NumpadSubtract" || k === "-")) {
        e.preventDefault();
        zoomAt(0.8);
        return;
      }
      if (mod && (code === "BracketRight" || code === "BracketLeft")) {
        e.preventDefault();
        doReorder(code === "BracketRight", e.shiftKey);
        return;
      }
      if (mod || e.altKey) return; // Ctrl+C/V/X — через события copy/paste/cut
      if (e.shiftKey && code === "Digit0") {
        e.preventDefault();
        zoomAt(1 / viewRef.current.scale);
        return;
      }
      if (e.shiftKey && code === "Digit1") {
        e.preventDefault();
        fitTo(pageBounds());
        return;
      }
      if (e.shiftKey && code === "Digit2") {
        e.preventDefault();
        fitTo(unionBounds(selRef.current.map((id) => absBounds(ixRef.current, id))));
        return;
      }
      if (k === "Delete" || k === "Backspace") {
        e.preventDefault();
        removeSelection();
        return;
      }
      if (k === "Escape") {
        const cur = ixRef.current;
        const sel = selRef.current;
        const parent = sel.length === 1 ? cur.byId[sel[0]]?.parentId : null;
        setSelected(parent && cur.byId[parent]?.type !== "page" ? [parent] : []);
        setTool("select");
        return;
      }
      if (k === "Enter") {
        const cur = ixRef.current;
        const sel = selRef.current;
        if (sel.length === 1 && cur.byId[sel[0]]?.type === "text" && !roRef.current) {
          e.preventDefault();
          setEditingId(sel[0]);
        } else if (sel.length === 1 && childrenOf(cur, sel[0]).length) {
          e.preventDefault();
          setSelected(childrenOf(cur, sel[0]).map((n) => n.id));
        }
        return;
      }
      if (k.startsWith("Arrow")) {
        if (!selRef.current.length) return;
        e.preventDefault();
        const s = e.shiftKey ? 10 : 1;
        nudge(k === "ArrowLeft" ? -s : k === "ArrowRight" ? s : 0, k === "ArrowUp" ? -s : k === "ArrowDown" ? s : 0);
        return;
      }
      if (code === "BracketRight" || code === "BracketLeft") {
        e.preventDefault();
        doReorder(code === "BracketRight", e.shiftKey);
        return;
      }
      const map: Record<string, Tool> = { KeyV: "select", KeyF: "frame", KeyA: "frame", KeyR: "rect", KeyO: "ellipse", KeyL: "line", KeyT: "text", KeyH: "hand" };
      const t = map[code];
      if (t && !e.shiftKey) {
        if (t !== "select" && t !== "hand" && roRef.current) return;
        setTool(t);
      }
    };
    const up = (e: KeyboardEvent) => {
      ctrlHeldRef.current = e.ctrlKey || e.metaKey;
      if (e.key === "Alt" || e.code === "AltLeft" || e.code === "AltRight") {
        altHeldRef.current = false;
        setAltHeld(false);
      }
      if (e.code === "Space" || e.key === " ") setSpace(false);
    };
    const onCopy = (e: ClipboardEvent) => {
      // [grok-F] begin
      if (imageEditRef.current) return;
      // [grok-F] end
      if (isTypingTarget(e.target) || !selRef.current.length) return;
      const payload = copySelection();
      if (payload && e.clipboardData) {
        e.clipboardData.setData("text/plain", payload);
        e.preventDefault();
      }
    };
    const onCut = (e: ClipboardEvent) => {
      // [grok-F] begin
      if (imageEditRef.current) return;
      // [grok-F] end
      if (isTypingTarget(e.target) || !selRef.current.length || roRef.current) return;
      onCopy(e);
      removeSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      // [grok-F] begin
      if (imageEditRef.current) return;
      // [grok-F] end
      if (isTypingTarget(e.target) || roRef.current) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        void insertImages(files);
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text && pastePayload(text)) {
        e.preventDefault();
        return;
      }
      if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) {
        e.preventDefault();
        void importFile(new File([text], "Вставка.svg", { type: "image/svg+xml" }));
        return;
      }
      if (!text) {
        const ls = localStorage.getItem(CLIP_KEY);
        if (ls && pastePayload(ls)) e.preventDefault();
      }
    };
    const blur = () => {
      setSpace(false);
      altHeldRef.current = false;
      setAltHeld(false);
      ctrlHeldRef.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [copySelection, doc, duplicate, fitTo, importFile, insertImages, nudge, pageBounds, pageId, pastePayload, patchNodes, refitGroups, removeSelection, say, setSelected, topLevel, zoomAt]);

  // ---------- рендер ----------
  // Отрисовка: документ + живые смещения (своё перетаскивание и чужие из awareness). Хит-тесты — по ix документа.
  const renderIx = useMemo(() => {
    const list = [...(localDrag ? [localDrag] : []), ...peerDrags];
    if (!list.length) return ix;
    const byId: Record<string, NodeData> = { ...ix.byId };
    for (const d of list) {
      for (const id of d.nodeIds) {
        const n = ix.byId[id];
        if (!n || n.type === "page") continue;
        const dd = deltaToParent(ix, n.parentId, { x: d.dx, y: d.dy });
        byId[id] = { ...byId[id], x: byId[id].x + dd.x, y: byId[id].y + dd.y };
      }
    }
    return buildIndex(byId);
  }, [ix, localDrag, peerDrags]);
  const pageKids = pageId ? childrenOf(renderIx, pageId) : [];
  const liftIds = useMemo(() => liftIdsFromDrags([...(localDrag ? [localDrag] : []), ...peerDrags]), [localDrag, peerDrags]);
  const liftNodes = useMemo(() => [...liftIds].map((id) => renderIx.byId[id]).filter((n): n is NodeData => Boolean(n && n.type !== "page")), [liftIds, renderIx]);
  const selNodes = selected.map((id) => ix.byId[id]).filter(Boolean) as NodeData[];
  const editing = editingId ? ix.byId[editingId] : null;
  const cursor = vectors.cursor ?? (space || tool === "hand" ? "grab" : tool === "select" ? "default" : "crosshair");
  // [grok-B] begin — пустой fills страницы оставляет цвет темы
  const pageBg = pageBackgroundColor(pageId ? ix.byId[pageId] : undefined);
  // [grok-B] end

  if (loadError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
        <p>Не удалось открыть файл: {loadError}</p>
        <Link href="/canvas" className="text-navy underline">
          К списку
        </Link>
      </div>
    );
  }

  const sw = 1 / view.scale;
  const measureGuides: Guide[] = (() => {
    if (!altHeld || !hoverId || localDrag || preview) return [];
    if (selected.includes(hoverId)) return [];
    if (pageOfSafe(ix, hoverId) !== pageId) return [];
    const a = unionSnapBoxes(selected.map((id) => absBounds(ix, id)));
    const b = absBounds(ix, hoverId);
    if (!a || !b) return [];
    return measureBetween(a, b);
  })();
  // размер у рамки выделения (W × H, как в Figma)
  const selBox = (() => {
    if (editingId) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of selNodes) {
      if (pageOfSafe(ix, n.id) !== pageId) continue;
      const bb = absBounds(ix, n.id);
      if (!bb) continue;
      x0 = Math.min(x0, bb.x);
      y0 = Math.min(y0, bb.y);
      x1 = Math.max(x1, bb.x + bb.w);
      y1 = Math.max(y1, bb.y + bb.h);
    }
    if (!Number.isFinite(x0)) return null;
    const at = toScreen(view, { x: (x0 + x1) / 2, y: y1 });
    return { x: at.x, y: at.y + 10, label: `${Math.round(x1 - x0)} × ${Math.round(y1 - y0)}` };
  })();
  const ws = props.wsUrl && saveState !== "revoked";

  return (
    <div className="vd-canvas cv-root cv-full flex flex-col overflow-hidden" data-testid="design-editor" data-ui={layerMenu.uiOn ? "on" : "off"}>
      {/* [grok-B] begin */}
      <LayoutBridge doc={doc} />
      {/* [grok-B] end */}
      <header className="vd-canvas-bar cv-topbar">
        <Link href="/canvas" className="cv-icon-btn cv-has-tip" aria-label="К списку холстов">
          <ArrowLeft />
          <span className="cv-tip cv-tip-below" style={{ left: "100%" }}>К списку холстов</span>
        </Link>
        <span className="cv-logo" aria-hidden>
          <Frame className="h-4 w-4" />
        </span>
        <nav className="cv-crumb" aria-label="Путь">
          <Link href="/canvas" className="cv-muted hidden hover:text-[color:var(--cv-text)] md:inline">
            Холст
          </Link>
          <span className="cv-sep hidden md:inline">/</span>
          <span className="min-w-0 max-w-[14rem] shrink truncate font-semibold xl:max-w-[24rem]" title={props.title} data-testid="file-title">
            {props.title}
          </span>
        </nav>
        <span className="cv-badge">Дизайн</span>
        <span
          data-testid="save-state"
          title={saveDetail}
          className="cv-badge"
          style={saveState === "error" || saveState === "revoked" ? { background: "var(--cv-danger-soft)", color: "var(--cv-danger)" } : { background: "transparent", color: "var(--cv-text-3)" }}
        >
          {saveState === "saved" ? <Check className="h-3.5 w-3.5" /> : null}
          {STATE_LABEL[saveState]}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {presence ? (
            <span data-testid="presence-avatars" className="mr-1 inline-flex items-center">
              <PresenceAvatars users={presence.users()} meId={props.meId} following={follow.following} onFollow={(id) => presence.follow(id === follow.following ? null : id)} />
            </span>
          ) : null}
          {ws ? (
            <span data-testid="live-state" className="cv-icon-btn cv-has-tip" tabIndex={0} aria-label={live.connected ? "совместно" : "без связи — сохраняю через сервер"}>
              {live.connected ? <Cloud style={{ color: "var(--cv-success)" }} /> : <CloudOff />}
              <span className="cv-sr">{live.connected ? "совместно" : "без связи — сохраняю через сервер"}</span>
              <span className="cv-tip cv-tip-below" aria-hidden>
                {live.connected ? "Совместная правка: изменения видны всем сразу" : "Без связи — сохраняю через сервер"}
              </span>
            </span>
          ) : null}
          {/* [grok-C] begin */}
          <ZoomMenu
            scale={view.scale}
            canFit={Boolean(pageBounds())}
            canFitSelection={selected.length > 0}
            onZoom100={() => zoomAt(1 / viewRef.current.scale)}
            onFit={() => fitTo(pageBounds())}
            onSelection={() => fitTo(unionBounds(selRef.current.map((id) => absBounds(ixRef.current, id))))}
            onScale={(next) => zoomAt(next / viewRef.current.scale)}
          />
          {/* [grok-C] end */}
          {/* [grok-C] begin */}
          <Link href={presentHref(canvasId, pageId)} className="cv-icon-btn cv-has-tip" aria-label="Презентация" data-testid="present-play">
            <Play />
            <span className="cv-tip cv-tip-below">Презентация. Выход — Esc</span>
          </Link>
          {/* [grok-C] end */}
          <button
            type="button"
            className={`cv-btn cv-btn-ghost cv-btn-sm ${wheelZoom ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={wheelZoom}
            title={wheelZoom ? "Колесо: зум (Ctrl/⌘ не нужен). Нажмите — колесо = пан" : "Колесо: пан, Ctrl/⌘ + колесо — зум. Нажмите — колесо = зум"}
            onClick={toggleWheel}
            data-testid="wheel-mode"
          >
            {wheelZoom ? "Колесо: зум" : "Колесо: пан"}
          </button>
          <span className="cv-dock-sep" />
          <button type="button" className={`cv-icon-btn cv-has-tip ${historyOpen ? "is-on" : ""}`} aria-label="Версии" onClick={() => setHistoryOpen((v) => !v)} data-testid="versions-btn">
            <History />
            <span className="cv-tip cv-tip-below" style={{ left: "auto", right: 0, transform: "none" }}>Версии</span>
          </button>
          <AccessButtons ctl={comments} visibility={props.visibility ?? "private"} />
        </div>
        <input
          ref={fileInput}
          type="file"
          accept={limits.accept}
          multiple
          hidden
          data-testid="image-input"
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = "";
            void insertImages(f);
          }}
        />
        <input
          ref={importInput}
          type="file"
          accept=".svg,image/svg+xml,.pdf,application/pdf"
          hidden
          data-testid="import-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
      </header>
      {saveState === "revoked" || (canEdit && readOnly && saveDetail) ? (
        <div className="border-b border-line px-3 py-1 text-[length:var(--cv-fs-12)]" style={{ background: "var(--cv-warning-soft)", color: "var(--cv-warning)" }} data-testid="revoked-banner">
          {saveDetail || "Только просмотр"}. Правки больше не сохраняются — обновите страницу.
        </div>
      ) : null}
      {sizeWarn && !sizeWarn.hidden ? (
        <div role="status" className="flex items-center gap-2 border-b border-line px-3 py-1 text-[length:var(--cv-fs-12)]" style={{ background: "var(--cv-warning-soft)", color: "var(--cv-warning)" }} data-testid="size-warning">
          <span>
            Файл большой ({(sizeWarn.docSize / 1048576).toFixed(1)} МБ, порог {Math.round(sizeWarn.warnAt / 1048576)} МБ), лучше разбить на несколько.
          </span>
          <button type="button" className="ml-auto underline" onClick={() => setSizeWarn((w) => (w ? { ...w, hidden: true } : w))} data-testid="size-warning-close">
            Скрыть
          </button>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="cv-panel w-[248px] shrink-0 overflow-hidden border-r border-line">
          <div className="cv-tabs" role="tablist" aria-label="Левая панель">
            <button type="button" role="tab" className="cv-tab" aria-selected={leftTab !== "assets"} onClick={() => setLeftTab("layers")}>
              Слои
            </button>
            {/* [grok-B] begin */}
            <button type="button" role="tab" className="cv-tab" aria-selected={leftTab === "assets"} disabled={readOnly} title="Компоненты документа" data-testid="assets-tab" onClick={() => setLeftTab("assets")}>
              Ассеты
            </button>
            {/* [grok-B] end */}
          </div>
          {/* [grok-B] begin */}
          {leftTab === "assets" && !readOnly ? (
            <AssetsPanel
              nodes={ix.byId}
              onCreate={(id) => {
                const res = createInstance(doc, id);
                if ("error" in res) say(res.error);
                else setSelected(res.selected);
              }}
            />
          ) : null}
          {/* [grok-B] end */}
          {loaded && pageId && (leftTab !== "assets" || readOnly) ? (
            <LayersTree
              ix={ix}
              pageId={pageId}
              selected={selected}
              canEdit={!readOnly}
              onSelectPage={(id) => {
                setPageId(id);
                setSelected([]);
                fitted.current = false;
              }}
              onAddPage={addPage}
              onDeletePage={(id) => {
                if (!confirm(`Удалить страницу «${ix.byId[id]?.name}» со всем содержимым?`)) return;
                deleteNodes(doc, [id], LOCAL_ORIGIN);
                if (id === pageId) setPageId("");
              }}
              onRename={(id, name) => updateNodes(doc, { [id]: { name } }, LOCAL_ORIGIN)}
              onSelect={(id, add) => setSelected(add ? (selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]) : [id])}
              onToggle={(id, key) => {
                const n = ix.byId[id];
                if (n) updateNodes(doc, { [id]: key === "visible" ? { visible: n.visible === false } : { locked: !n.locked } }, LOCAL_ORIGIN);
              }}
              onDrop={onLayerDrop}
              // [grok-A] begin
              onLayerMenu={layerMenu.onLayerMenu}
              renameRequest={layerMenu.renameRequest}
              // [grok-A] end
            />
          ) : null}
        </aside>
        <div
          ref={wrapRef}
          tabIndex={-1}
          aria-label="Холст дизайна"
          className="cv-stage relative min-w-0 flex-1 overflow-hidden outline-none"
          style={{
            cursor,
            // [grok-B] begin — заданный фон страницы перекрывает цвет темы
            background: pageBg ?? `var(--cv-design-field, ${DEFAULT_PAGE_BG})`,
            // [grok-B] end
          }}
          data-testid="design-stage"
          data-peer-drag={peerDrags.map((d) => d.nodeIds.join(",")).join(";") || undefined}
          onDragOver={(e) => {
            if (!readOnly && (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("application/x-videal-component"))) e.preventDefault();
          }}
          onDrop={(e) => {
            if (readOnly) return;
            // [grok-B] begin
            const compId = e.dataTransfer.getData("application/x-videal-component");
            if (compId && pageId) {
              e.preventDefault();
              const at = toWorld(viewRef.current, pointer(e));
              const res = createInstance(doc, compId, { parentId: pageId, x: at.x, y: at.y });
              if ("error" in res) say(res.error);
              else setSelected(res.selected);
              return;
            }
            // [grok-B] end
            const files = [...e.dataTransfer.files];
            if (!files.length) return;
            e.preventDefault();
            const at = toWorld(viewRef.current, pointer(e));
            const vec = files.find((f) => /\.(svg|pdf)$/i.test(f.name) || f.type === "image/svg+xml" || f.type === "application/pdf");
            if (vec) void importFile(vec);
            else void insertImages(files, at);
          }}
          onContextMenu={layerMenu.onStageContextMenu}
          onMouseMove={(e) => presence?.setCursor({ ...toWorld(viewRef.current, pointer(e)), pageId: pageId || undefined })}
          onMouseLeave={() => presence?.setCursor(null)}
        >
          {!loaded ? <div className="cv-muted absolute inset-0 flex items-center justify-center">Загружаю дизайн…</div> : null}
          {leaderPeer ? <FollowBanner leader={leaderPeer} onStop={follow.stop} /> : null}
          <Stage
            ref={stageRef}
            width={size.w}
            height={size.h}
            x={view.x}
            y={view.y}
            scaleX={view.scale}
            scaleY={view.scale}
            onMouseDown={onMouseDown}
            onMouseMove={(e) => {
              if (gesture.current || tool !== "select" || space) {
                if (hoverRef.current) {
                  hoverRef.current = null;
                  setHoverId(null);
                }
                return;
              }
              const hit = hitIdAt(e.target);
              let id: string | null = null;
              if (hit.label) id = hit.id;
              else if (hit.id && !hit.anchor) id = selectableFor(ixRef.current, hit.id, e.evt.ctrlKey || e.evt.metaKey);
              if (id !== hoverRef.current) {
                hoverRef.current = id;
                setHoverId(id);
              }
            }}
            onMouseLeave={() => {
              if (hoverRef.current) {
                hoverRef.current = null;
                setHoverId(null);
              }
            }}
            onDblClick={onDblClick}
            onWheel={onWheel}
          >
            <Layer>
              {pageKids.map((n) => (
                <NodeView key={n.id} n={n} ix={renderIx} canvasId={canvasId} editingId={editingId} liftIds={liftIds} />
              ))}
            </Layer>
            <Layer ref={overlayRef}>
              {liftNodes.map((n) => {
                const pm = absMatrix(renderIx, n.parentId);
                return (
                  <Group key={`lift-${n.id}`} x={pm[4]} y={pm[5]} rotation={matRotation(pm)} listening={false} name="vd-lift">
                    <NodeView n={n} ix={renderIx} canvasId={canvasId} editingId={editingId} />
                  </Group>
                );
              })}
              {dropParentId && renderIx.byId[dropParentId]
                ? (() => {
                    const n = renderIx.byId[dropParentId]!;
                    const m = absMatrix(renderIx, dropParentId);
                    const c = apply(m, { x: n.w / 2, y: n.h / 2 });
                    return (
                      <Rect
                        key="drop-target"
                        x={c.x}
                        y={c.y}
                        offsetX={n.w / 2}
                        offsetY={n.h / 2}
                        width={n.w}
                        height={n.h}
                        rotation={matRotation(m)}
                        stroke={ink.sel}
                        strokeWidth={sw * 2}
                        fill={ink.sel}
                        opacity={0.2}
                        listening={false}
                        name="vd-drop-target"
                      />
                    );
                  })()
                : null}
              {pageKids
                .filter((n) => n.type === "frame" && n.visible !== false)
                .map((n) => {
                  const m = absMatrix(renderIx, n.id);
                  const p = apply(m, { x: 0, y: -16 / view.scale });
                  return (
                    <KText
                      key={`lbl-${n.id}`}
                      x={p.x}
                      y={p.y}
                      rotation={matRotation(m)}
                      text={n.name}
                      fontSize={11 / view.scale}
                      fontFamily="Inter, DejaVu Sans, Arial, sans-serif"
                      fill={selected.includes(n.id) ? ink.sel : ink.label}
                      vdLabelFor={n.id}
                      name="vd-label"
                    />
                  );
                })}
              {hoverId && !selected.includes(hoverId) && pageOfSafe(renderIx, hoverId) === pageId
                ? (() => {
                    const b = absBounds(renderIx, hoverId);
                    return b ? (
                      <Rect
                        key="hover"
                        x={b.x}
                        y={b.y}
                        width={b.w}
                        height={b.h}
                        stroke={ink.sel}
                        strokeWidth={sw}
                        dash={[4 * sw, 3 * sw]}
                        opacity={0.65}
                        listening={false}
                        name="vd-hover-box"
                      />
                    ) : null;
                  })()
                : null}
              {selNodes
                .filter((n) => pageOfSafe(renderIx, n.id) === pageId)
                .map((n) => {
                  const b = absBounds(renderIx, n.id);
                  return b ? (
                    <Rect
                      key={`sel-${n.id}`}
                      x={b.x}
                      y={b.y}
                      width={b.w}
                      height={b.h}
                      stroke={ink.sel}
                      strokeWidth={sw}
                      dash={n.locked ? [4 * sw, 4 * sw] : undefined}
                      listening={false}
                      name="vd-sel-box"
                    />
                  ) : null;
                })}
              {preview ? (
                preview.kind === "create" && (preview.tool === "line" || preview.tool === "arrow") ? (
                  <KLine points={[preview.a.x, preview.a.y, preview.b.x, preview.b.y]} stroke={ink.sel} strokeWidth={sw} listening={false} />
                ) : (
                  <Rect
                    x={Math.min(preview.a.x, preview.b.x)}
                    y={Math.min(preview.a.y, preview.b.y)}
                    width={Math.abs(preview.b.x - preview.a.x)}
                    height={Math.abs(preview.b.y - preview.a.y)}
                    cornerRadius={preview.tool === "ellipse" ? Math.min(Math.abs(preview.b.x - preview.a.x), Math.abs(preview.b.y - preview.a.y)) / 2 : 0}
                    stroke={ink.sel}
                    strokeWidth={sw}
                    fill={preview.kind === "marquee" ? ink.sel : undefined}
                    opacity={preview.kind === "marquee" ? 0.5 : 1}
                    listening={false}
                  />
                )
              ) : null}
              {(() => {
                const shown = guides.length ? guides : measureGuides;
                if (!shown.length) return null;
                const prims = guidePrimitives(shown, view.scale);
                return (
                  <Group listening={false} name="vd-guides">
                    {prims.map((p, i) => {
                      if (p.t === "line") {
                        return <KLine key={`gl-${i}`} points={p.points} stroke={p.tone === "gap" ? GAP_GUIDE_COLOR : GUIDE_COLOR} strokeWidth={sw} listening={false} />;
                      }
                      const fs = 11 / view.scale;
                      const padX = 4 / view.scale;
                      const padY = 1 / view.scale;
                      const tw = p.text.length * fs * 0.62 + padX * 2;
                      const th = fs + padY * 2;
                      return (
                        <Group key={`gt-${i}`} x={p.x} y={p.y} listening={false}>
                          <Rect offsetX={tw / 2} offsetY={th / 2} width={tw} height={th} fill={p.tone === "gap" ? GAP_GUIDE_COLOR : GUIDE_COLOR} cornerRadius={2 / view.scale} listening={false} />
                          <KText
                            offsetX={tw / 2 - padX}
                            offsetY={th / 2 - padY}
                            text={p.text}
                            fontSize={fs}
                            fontFamily="Inter, DejaVu Sans, Arial, sans-serif"
                            fill="#ffffff"
                            listening={false}
                          />
                        </Group>
                      );
                    })}
                  </Group>
                );
              })()}
              {/* [grok-A] begin */}
              {vectors.overlay}
              {shapes.overlay}
              {arcs.overlay}
              {radii.overlay}
              {/* [grok-A] end */}
              <Transformer
                ref={trRef}
                rotateEnabled={!readOnly}
                resizeEnabled={!readOnly}
                enabledAnchors={readOnly ? [] : ["top-left", "top-center", "top-right", "middle-right", "bottom-right", "bottom-center", "bottom-left", "middle-left"]}
                keepRatio={false}
                flipEnabled={false}
                ignoreStroke
                rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
                rotationSnapTolerance={3}
                anchorSize={8}
                anchorCornerRadius={2}
                borderStroke={ink.sel}
                anchorStroke={ink.sel}
                boundBoxFunc={boundBoxFunc}
                onTransformStart={onTransformStart}
                onTransformEnd={onTransformEnd}
              />
            </Layer>
            {presence ? (
              <Layer listening={false}>
                <PeerSelections
                  peers={pagePeers}
                  view={view}
                  ownSelection={selected}
                  getBounds={(id) => (ixRef.current.byId[id] && pageOfSafe(ixRef.current, id) === pageId ? absBounds(ixRef.current, id) : null)}
                />
                <PeerCursors peers={peers} positions={positions} view={view} size={size} pageId={pageId || undefined} />
              </Layer>
            ) : null}
          </Stage>
          {!readOnly && (vectors.mode === "pen" || vectors.mode === "pencil") ? <PenStylePanel mode={vectors.mode} /> : null}
          <VideoControls canvasId={canvasId} selected={selected} ix={ix} view={view} pageId={pageId} />
          {snapDebug && snapMs != null ? (
            <div
              data-testid="vd-snap-ms"
              className="pointer-events-none absolute right-3 top-3 rounded px-2 py-1 text-[11px] font-medium text-white"
              style={{ background: "rgba(0,0,0,0.62)" }}
            >
              snap {snapMs < 0.1 ? snapMs.toFixed(3) : snapMs.toFixed(2)} мс · {snapIndexRef.current?.targets.length} соседей
            </div>
          ) : null}
          {/* [grok-F] begin */}
          {(() => {
            const id = selected.length === 1 ? selected[0] : null;
            const n = id && !readOnly && !imageEditId ? ix.byId[id] : undefined;
            if (!n || n.type !== "image" || n.fit !== "crop" || n.locked || !pageId) return null;
            return (
              <ImageCropOverlay
                node={n}
                ix={ix}
                view={view}
                canvasId={canvasId}
                pageId={pageId}
                onCommit={(patch) => patchNodes({ [n.id]: patch })}
              />
            );
          })()}
          {/* [grok-F] end */}
          {selBox && !preview ? (
            <span
              className="cv-num pointer-events-none absolute -translate-x-1/2 rounded-[var(--cv-r-1)] px-1.5 text-[length:var(--cv-fs-11)] font-medium leading-[18px]"
              style={{ left: selBox.x, top: selBox.y, background: "var(--cv-sel)", color: "var(--cv-text-on-accent)" }}
              data-testid="selection-size"
            >
              {selBox.label}
            </span>
          ) : null}
          {loaded && pageId ? <CommentLayer ctl={comments} ix={ix} pageId={pageId} view={view} /> : null}
          {editing ? (
            <TextEditor
              key={editing.id}
              n={editing}
              ix={ix}
              view={view}
              onHotkey={(e) => textHotkeyRef.current(e)}
              onChange={(text) => patchNodes({ [editing.id]: { text } })}
              onDone={() => {
                // пустой текст удалит эффект на смену editingId (тот же путь для клика мимо и Esc)
                setEditingId(null);
                umRef.current?.stopCapturing();
                wrapRef.current?.focus();
              }}
            />
          ) : null}
          {/* [grok-C] begin */}
          <DesignToolbar
            active={vectors.mode && vectors.mode !== "edit" ? vectors.mode : tool}
            readOnly={readOnly}
            onTool={(id) => {
              if (isHostDrawTool(id)) setTool(id);
            }}
            onAction={(id) => {
              if (id === "image") fileInput.current?.click();
              if (id === "comment") comments.setOpen(!comments.open);
              if (id === "actions") toggleActionsPalette();
              if (id === "resources") toggleResourcesPanel();
            }}
            pressedActions={comments.open ? ["comment"] : undefined}
            extra={
              readOnly ? null : (
                // [grok-D] begin — плагины D открываются из «Ресурсов» C (Shift+I, вкладка «Плагины»); своя кнопка не нужна
                <PluginsDock
                  bare
                  doc={doc}
                  ix={ix}
                  selected={selected}
                  pageId={pageId}
                  canvasId={canvasId}
                  setSelected={setSelected}
                  say={say}
                  stopUndo={() => umRef.current?.stopCapturing()}
                />
                // [grok-D] end
              )
            }
            trailing={readOnly ? [] : [
              { testId: "tool-import", label: "Импорт SVG / PDF", icon: "import", onClick: () => importInput.current?.click() },
              { testId: "undo", label: "Отменить", hint: "Ctrl+Z", icon: "undo", sep: true, disabled: !undoState.undo, onClick: () => umRef.current?.undo() },
              { testId: "redo", label: "Повторить", hint: "Ctrl+Shift+Z", icon: "redo", disabled: !undoState.redo, onClick: () => umRef.current?.redo() },
            ]}
          />
          <ActionsPalette />
          <ResourcesPanel />
          {/* [grok-C] end */}
          {notice ? (
            <div className="pointer-events-none absolute bottom-[88px] left-1/2 max-w-[80%] -translate-x-1/2 px-3 py-1.5" data-testid="notice" role="status" aria-live="polite">
              {notice}
            </div>
          ) : null}
          {historyOpen ? (
            <VersionsPanel canvasId={canvasId} live={live.connected} canEdit={!readOnly} onClose={() => {
                setHistoryOpen(false);
                wrapRef.current?.focus();
              }} beforeAction={async () => syncRef.current?.flush()} say={say} />
          ) : null}
          {/* [grok-C] begin */}
          <ViewProtoBridge
            ref={viewProtoRef}
            doc={doc}
            ix={ix}
            liveIx={renderIx}
            pageId={pageId}
            selected={selected}
            canvasId={canvasId}
            title={props.title}
            say={say}
            view={view}
            size={size}
            canEdit={!readOnly}
            hoverId={hoverId}
            protoMode={protoTab}
            onView={setView}
            flush={async () => {
              await syncRef.current?.flush();
              if (syncRef.current?.live) await new Promise((r) => setTimeout(r, 2500));
            }}
          />
          {/* [grok-C] end */}
        </div>
        {comments.open ? (
          <aside className="cv-panel w-[300px] shrink-0 overflow-hidden border-l border-line">
            <CommentsPanel ctl={comments} ix={ix} onClose={() => comments.setOpen(false)} />
          </aside>
        ) : null}
        <aside className={`cv-panel w-[272px] shrink-0 overflow-hidden border-l border-line ${comments.open ? "hidden" : ""}`}>
          {/* [grok-C] begin */}
          <ModeSide
            dev={
              <DevPanel
                ix={ix}
                pageId={pageId}
                nodes={selNodes}
                canEdit={!readOnly}
                onSelect={(id) => setSelected([id])}
                onPatch={(id, p) =>
                  doc.transact(() => {
                    patchNodes({ [id]: p });
                    refitGroups([id]);
                  }, LOCAL_ORIGIN)
                }
              />
            }
          >
          <div className="cv-tabs" role="tablist" aria-label="Инспектор">
            <button type="button" role="tab" className="cv-tab" aria-selected={!protoTab} onClick={() => setProtoTab(false)}>
              Дизайн
            </button>
            <button type="button" role="tab" className="cv-tab" data-testid="tab-prototype" aria-selected={protoTab} title="Связи по клику" onClick={() => setProtoTab(true)}>
              Прототип
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {protoTab ? (
              <PrototypePanel
                ix={ix}
                pageId={pageId}
                nodes={selNodes}
                canEdit={!readOnly}
                onPatch={(id, p) =>
                  doc.transact(() => {
                    patchNodes({ [id]: p });
                    refitGroups([id]);
                  }, LOCAL_ORIGIN)
                }
              />
            ) : (
            <Inspector
              nodes={selNodes}
              canEdit={!readOnly}
              canvasId={canvasId}
              exportLabel={exportTarget().label}
              onExport={(k) => void doExport(k)}
              assetIdOf={(id) => {
                const m = nodesMap(doc).get(id);
                return m instanceof Y.Map ? (m.get("assetId") as string | undefined) : undefined;
              }}
              onPatch={(id, p) =>
                doc.transact(() => {
                  patchNodes({ [id]: p });
                  refitGroups([id]);
                }, LOCAL_ORIGIN)
              }
              // [grok-A] begin
              onFlip={(axis) => applyFlip(doc, selected, axis)}
              // [grok-A] end
              // [grok-B] begin
              layout={{
                doc,
                ix,
                readOnly,
                setSelected,
                say,
                focusNode: (id) => {
                  const page = pageOfSafe(ix, id);
                  if (page) setPageId(page);
                  setSelected([id]);
                },
                onPatchMany: (patches) => {
                  doc.transact(() => {
                    patchNodes(patches);
                    refitGroups(Object.keys(patches));
                  }, LOCAL_ORIGIN);
                },
                pageId,
              } satisfies LayoutApi}
              // [grok-B] end
              onTextStyle={(id, p) => {
                const c = getTextCaret();
                applyTextStyle(doc, id, p, c && c.id === id ? { start: c.start, end: c.end } : null);
              }}
              onEditImage={openImageEdit}
            />
            )}
          </div>
          </ModeSide>
          {/* [grok-C] end */}
        </aside>
      </div>
      {/* [grok-A] begin */}
      {layerMenu.open ? (
        <ContextMenu x={layerMenu.open.x} y={layerMenu.open.y} items={layerMenu.open.items} onAction={layerMenu.onAction} onHighlight={layerMenu.onHighlight} onClose={layerMenu.close} />
      ) : null}
      {/* [grok-A] end */}
      {/* [grok-F] begin */}
      {imageEditId && !readOnly && ix.byId[imageEditId]?.type === "image" ? (
        <ImageEditHost key={imageEditId} canvasId={canvasId} node={ix.byId[imageEditId]} onCancel={closeImageEdit} onCommit={(patch) => {
          const id = imageEditRef.current;
          if (id) patchNodes({ [id]: patch });
          closeImageEdit();
        }} />
      ) : null}
      {/* [grok-F] end */}
    </div>
  );
}

/** Правка текста поверх холста: textarea в абсолютной позиции узла (поворот — CSS). Пишет в Y.Text сразу. */
function TextEditor({ n, ix, view, onChange, onDone, onHotkey }: { n: NodeData; ix: NodeIndex; view: View; onChange: (t: string) => void; onDone: () => void; onHotkey: (e: KeyboardEvent) => boolean }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
    setTextCaret({ id: n.id, start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
    return () => setTextCaret(null);
  }, [n.id]);
  const m = absMatrix(ix, n.id);
  const p = toScreen(view, apply(m, { x: 0, y: 0 }));
  const st = textStyleOf(n);
  const mode = n.textAutoResize ?? "width";
  const lh = lineHeightRatio(st);
  // [grok-E] begin
  const ensured = useEnsureFont(st.fontFamily, st.fontWeight || 400, Boolean(st.italic));
  const fontStack = `"${(ensured.ready ? ensured.family : st.fontFamily).replace(/"/g, "")}", "DejaVu Sans", sans-serif`;
  // [grok-E] end
  return (
    <textarea
      ref={ref}
      data-testid="text-editor"
      aria-label="Текст"
      defaultValue={String(n.text ?? "")}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onSelect={(e) => {
        const el = e.currentTarget;
        setTextCaret({ id: n.id, start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
      }}
      onBlur={(e) => {
        const stay = (node: EventTarget | null) => node instanceof Element && Boolean(node.closest("[data-grok-e-type]"));
        if (stay(e.relatedTarget)) return;
        const el = e.currentTarget;
        setTimeout(() => {
          if (stay(document.activeElement) || document.activeElement === el) return;
          setTextCaret(null);
          onDone();
        }, 0);
      }}
      onKeyDown={(e) => {
        if (onHotkey(e.nativeEvent)) {
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      style={{
        position: "absolute",
        left: p.x,
        top: p.y,
        width: Math.max(20, (mode === "width" ? n.w + st.fontSize : n.w) * view.scale),
        height: Math.max(st.fontSize * lh, n.h) * view.scale + 4,
        transformOrigin: "0 0",
        transform: `rotate(${matRotation(m)}deg)`,
        font: `${st.italic ? "italic " : ""}${st.fontWeight} ${st.fontSize * view.scale}px/${lh} ${fontStack}`,
        letterSpacing: `${(st.letterSpacing || 0) * view.scale}px`,
        color: st.color,
        textAlign: st.align,
        whiteSpace: mode === "width" ? "pre" : "pre-wrap",
        background: "transparent",
        border: "none",
        outline: "1px solid #2563eb",
        padding: 0,
        margin: 0,
        resize: "none",
        overflow: "hidden",
      }}
    />
  );
}
