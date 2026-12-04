"use client";

/**
 * Открытие меню на холсте и в панели слоёв.
 * Копирование, вставка Ctrl+V, дубль и удаление — прежние функции хоста.
 * Новые команды меню пишут документ одной транзакцией.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent, RefObject } from "react";
import type Konva from "konva";
import type * as Y from "yjs";
import { absBounds, ancestors, childrenOf, unionBounds, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
import { selectableFor } from "../geom";
import { exportPngBlob, exportSvgBlob } from "../clientExport";
import { layerTopLevel } from "@/lib/canvas-design/layers-vector/layer-tree";
import {
  DESIGN_CLIP_KEY,
  DESIGN_PROPS_KEY,
  buildMenu,
  extensionFlags,
  hotkeyAction,
  invokeExtension,
  layersAtPoint,
  type MenuAction,
  type MenuItem,
  type StackItem,
} from "@/lib/canvas-design/layers-vector/menu";
import { frameSelection, runMenuCommand } from "@/lib/canvas-design/layers-vector/menu-commands";
import { applyFlip } from "@/lib/canvas-design/layers-vector/flip";
import { toggleMask } from "@/lib/canvas-design/layers-vector/mask";
import { applyBoolean, flattenBooleans, type BooleanOp } from "@/lib/canvas-design/layers-vector/boolean";
import { applyOutline } from "@/lib/canvas-design/layers-vector/outline";
import { pasteHere, pasteReplace } from "@/lib/canvas-design/layers-vector/clipboard-edit";
import { applyProperties, encodeProperties, nodeToCss } from "@/lib/canvas-design/layers-vector/props";

type Hit = { id: string | null; label: boolean; anchor: boolean };

type Args = {
  doc: Y.Doc;
  ix: NodeIndex;
  pageId: string;
  canvasId: string;
  readOnly: boolean;
  selected: string[];
  setSelected: (ids: string[]) => void;
  say: (m: string) => void;
  stageRef: RefObject<Konva.Stage | null>;
  hitIdAt: (target: Konva.Node | null) => Hit;
  clientToWorld: (x: number, y: number) => { x: number; y: number };
  zoomFit: () => void;
  setHover: (id: string | null) => void;
  copySelection: () => string | null;
  pastePayload: (text: string) => boolean;
  duplicate: () => void;
  removeSelection: () => void;
};

type Open = { x: number; y: number; ids: string[]; items: MenuItem[]; world: { x: number; y: number } | null };

function typingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
}

function readStore(key: string): string {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function hasStroke(n: NodeData): boolean {
  return (n.strokes ?? []).some((s) => s.visible !== false && s.width > 0);
}

export function useDesignMenu(p: Args) {
  const [menu, setMenu] = useState<Open | null>(null);
  const [uiOn, setUiOn] = useState(true);
  const [renameRequest, setRenameRequest] = useState<{ id: string; n: number } | null>(null);
  const renameN = useRef(0);

  const close = useCallback(() => {
    setMenu(null);
    p.setHover(null);
  }, [p]);

  const onHighlight = useCallback(
    (id: string | null) => {
      p.setHover(id);
    },
    [p],
  );

  const openAt = useCallback(
    (x: number, y: number, hitId: string | null, place: "selection" | "canvas", world: { x: number; y: number } | null) => {
      const curSel = place === "selection" && hitId && !p.selected.includes(hitId) ? [hitId] : place === "canvas" ? [] : p.selected;
      if (place === "selection" && hitId && !p.selected.includes(hitId)) p.setSelected(curSel);
      const ids =
        place === "canvas"
          ? []
          : layerTopLevel(p.ix, curSel).filter((id) => {
              const n = p.ix.byId[id];
              return Boolean(n && n.type !== "page");
            });
      const nodes = ids.map((id) => p.ix.byId[id]).filter((n): n is NodeData => Boolean(n));
      let stack: StackItem[] = [];
      if (place === "selection" && world && p.pageId) stack = layersAtPoint(p.ix, p.pageId, world);
      else if (place === "selection" && hitId && p.ix.byId[hitId]) {
        stack = [hitId, ...ancestors(p.ix, hitId)]
          .filter((id) => p.ix.byId[id] && p.ix.byId[id].type !== "page")
          .map((id) => ({ id, name: p.ix.byId[id].name || p.ix.byId[id].type }));
      }
      const items = buildMenu({
        canEdit: !p.readOnly,
        count: nodes.length,
        sameParent: nodes.length > 0 && nodes.every((n) => n.parentId === nodes[0].parentId),
        hasGroup: nodes.some((n) => n.type === "group"),
        allHidden: nodes.length > 0 && nodes.every((n) => n.visible === false),
        allLocked: nodes.length > 0 && nodes.every((n) => n.locked === true),
        hasPaste: Boolean(readStore(DESIGN_CLIP_KEY)),
        hasProps: Boolean(readStore(DESIGN_PROPS_KEY)),
        hasStroke: nodes.some(hasStroke),
        allMask: nodes.length > 0 && nodes.every((n) => n.type === "mask"),
        allBoolean: nodes.length > 0 && nodes.every((n) => n.type === "boolean"),
        componentKind: nodes.length === 1 && (nodes[0].type === "component" || nodes[0].type === "instance") ? nodes[0].type : null,
        features: { flip: true, mask: true, boolean: true },
        place,
        stack,
        extensions: extensionFlags(),
      });
      if (!items.length) {
        setMenu(null);
        return;
      }
      setMenu({ x, y, ids, items, world });
    },
    [p],
  );

  const onStageContextMenu = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (typingTarget(e.target)) return;
      const stage = p.stageRef.current;
      let hitId: string | null = null;
      if (stage) {
        const box = stage.container().getBoundingClientRect();
        const shape = stage.getIntersection({ x: e.clientX - box.left, y: e.clientY - box.top });
        const hit = p.hitIdAt(shape);
        if (hit.id && !hit.anchor) hitId = hit.label ? hit.id : selectableFor(p.ix, hit.id, e.ctrlKey || e.metaKey);
      }
      const world = p.clientToWorld(e.clientX, e.clientY);
      openAt(e.clientX, e.clientY, hitId, hitId ? "selection" : "canvas", world);
    },
    [openAt, p],
  );

  const onLayerMenu = useCallback(
    (id: string, x: number, y: number) => {
      openAt(x, y, id, "selection", null);
    },
    [openAt],
  );

  const centerOf = useCallback(
    (ids: string[]) => {
      const b = unionBounds(ids.map((id) => absBounds(p.ix, id)));
      return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 };
    },
    [p.ix],
  );

  const run = useCallback(
    (action: MenuAction, ids: string[], targetId?: string, world?: { x: number; y: number } | null) => {
      if (p.readOnly && action !== "copy" && action !== "copyPng" && action !== "copySvg" && action !== "copyCss" && action !== "toggleUi" && action !== "zoomFit" && action !== "selectAll") return;
      if (action === "copy") {
        p.copySelection();
        return;
      }
      if (action === "pasteHere") {
        const raw = readStore(DESIGN_CLIP_KEY);
        const at = world ?? centerOf(ids.length ? ids : p.selected);
        const next = raw ? pasteHere(p.doc, raw, at, p.pageId) : null;
        if (next) p.setSelected(next);
        return;
      }
      if (action === "pasteReplace") {
        const raw = readStore(DESIGN_CLIP_KEY);
        const next = raw ? pasteReplace(p.doc, ids, raw) : null;
        if (next) p.setSelected(next);
        return;
      }
      if (action === "copyPng" || action === "copySvg") {
        const target = ids.length ? ids : p.selected;
        if (!target.length) return;
        void (async () => {
          try {
            if (action === "copySvg") {
              const blob = await exportSvgBlob(p.canvasId, p.doc, { nodeIds: target });
              await navigator.clipboard.writeText(await blob.text());
            } else if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
              const blob = await exportPngBlob(p.canvasId, p.doc, { nodeIds: target }, 1);
              await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            } else {
              p.say("Буфер картинок недоступен");
              return;
            }
            p.say("Скопировано");
          } catch {
            p.say("Не удалось скопировать");
          }
        })();
        return;
      }
      if (action === "copyCss") {
        const text = ids
          .map((id) => p.ix.byId[id])
          .filter((n): n is NodeData => Boolean(n))
          .map((n) => nodeToCss(n))
          .join("\n\n");
        void navigator.clipboard?.writeText(text).catch(() => p.say("Буфер недоступен"));
        return;
      }
      if (action === "copyProps") {
        const n = p.ix.byId[ids[0]];
        if (!n) return;
        const text = encodeProperties(n);
        try {
          localStorage.setItem(DESIGN_PROPS_KEY, text);
        } catch {
          /* квота */
        }
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        return;
      }
      if (action === "pasteProps") {
        const text = readStore(DESIGN_PROPS_KEY);
        if (!text || !applyProperties(p.doc, ids, text)) p.say("Нет скопированных свойств");
        return;
      }
      if (action === "selectLayer" && targetId) {
        p.setSelected([targetId]);
        return;
      }
      if (action === "selectAll") {
        const cur = p.ix;
        const sel = ids.length ? ids : p.selected;
        const parent = sel.length ? (cur.byId[sel[0]]?.parentId ?? p.pageId) : p.pageId;
        p.setSelected(childrenOf(cur, parent).filter((n) => n.visible !== false && !n.locked).map((n) => n.id));
        return;
      }
      if (action === "zoomFit") {
        p.zoomFit();
        return;
      }
      if (action === "toggleUi") {
        setUiOn((v) => !v);
        return;
      }
      if (action === "duplicate") {
        p.duplicate();
        return;
      }
      if (action === "delete") {
        p.removeSelection();
        return;
      }
      if (action === "rename") {
        if (ids.length === 1) {
          renameN.current += 1;
          setRenameRequest({ id: ids[0], n: renameN.current });
        }
        return;
      }
      if (action === "flipH" || action === "flipV") {
        applyFlip(p.doc, ids.length ? ids : p.selected, action === "flipH" ? "h" : "v");
        return;
      }
      if (action === "mask") {
        const use = ids.length ? ids : p.selected;
        const res = toggleMask(p.doc, use);
        if (res == null && use.length >= 2) p.say("Маску можно из объектов одного родителя");
        else if (typeof res === "string") p.setSelected([res]);
        else if (Array.isArray(res)) p.setSelected(res);
        return;
      }
      if (action === "outline") {
        const next = applyOutline(p.doc, ids.length ? ids : p.selected);
        if (next) p.setSelected(next);
        else p.say("Нет обводки");
        return;
      }
      if (action === "frame") {
        const id = frameSelection(p.doc, ids.length ? ids : p.selected);
        if (id) p.setSelected([id]);
        else p.say("Фрейм можно из объектов одного родителя");
        return;
      }
      if (action === "autoLayout") {
        if (extensionFlags().autoLayout) invokeExtension("auto-layout", ids);
        return;
      }
      if (action === "component") {
        if (extensionFlags().component) invokeExtension("component", ids);
        return;
      }
      if ((action === "plugin" || action === "componentOp") && targetId) {
        invokeExtension(targetId, ids);
        return;
      }
      const boolOp: BooleanOp | null =
        action === "bool-union" ? "union" : action === "bool-subtract" ? "subtract" : action === "bool-intersect" ? "intersect" : action === "bool-exclude" ? "exclude" : null;
      if (boolOp) {
        const id = applyBoolean(p.doc, ids, boolOp);
        if (!id && ids.length >= 2) p.say("Булеву операцию можно из объектов одного родителя");
        else if (id) p.setSelected([id]);
        return;
      }
      if (action === "flatten") {
        const next = flattenBooleans(p.doc, ids.length ? ids : p.selected);
        if (next.length) p.setSelected(next);
        return;
      }
      if (action === "group" || action === "ungroup" || action === "front" || action === "back" || action === "forward" || action === "backward" || action === "hide" || action === "lock") {
        const use = ids.length ? ids : p.selected;
        const next = runMenuCommand(p.doc, action, use);
        if (action === "group" && !next) p.say("Группировать можно объекты одного родителя");
        if (next && (action === "group" || action === "ungroup")) p.setSelected(next);
      }
    },
    [centerOf, p],
  );

  const onAction = useCallback(
    (action: MenuAction, targetId?: string) => {
      const ids = menu?.ids ?? [];
      const world = menu?.world ?? null;
      setMenu(null);
      p.setHover(null);
      run(action, ids, targetId, world);
    },
    [menu, p, run],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingTarget(e.target)) return;
      if (e.repeat) return;
      const action = hotkeyAction(e);
      if (!action) return;
      // Shift+A и Ctrl+Alt+K обрабатывает поток B (layoutHotkey); меню их не дублирует — иначе двойное переключение
      if (action === "autoLayout" || action === "component") return;
      if (p.readOnly && action !== "toggleUi") return;
      if (action !== "toggleUi" && !p.selected.length) return;
      e.preventDefault();
      e.stopPropagation();
      if (action === "toggleUi") {
        setUiOn((v) => !v);
        return;
      }
      run(action, p.selected, undefined, null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [p.readOnly, p.selected, run]);

  return { onStageContextMenu, onLayerMenu, renameRequest, open: menu, onAction, onHighlight, close, uiOn };
}
