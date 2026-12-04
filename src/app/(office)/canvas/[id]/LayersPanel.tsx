"use client";

import "./excalidraw-asset-path";

import { useMemo, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, LockOpen, Pencil } from "lucide-react";
import { isSectionBg } from "@/lib/canvas-moodboard-sections";

const TYPE_RU: Record<string, string> = {
  rectangle: "Прямоугольник",
  ellipse: "Эллипс",
  diamond: "Ромб",
  arrow: "Стрелка",
  line: "Линия",
  freedraw: "Рисунок",
  text: "Текст",
  image: "Фото",
  frame: "Рамка",
  magicframe: "Рамка",
  embeddable: "Встраивание",
  iframe: "Встраивание",
};

type El = ExcalidrawElement & { name?: string | null; text?: string; containerId?: string | null; frameId?: string | null };

function bump<T extends ExcalidrawElement>(el: T, patch: Partial<T>): T {
  return {
    ...el,
    ...patch,
    version: el.version + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
  } as T;
}

function layerName(el: El, all: readonly El[]) {
  const custom = (el.customData as { name?: string } | undefined)?.name;
  if (custom) return custom;
  if ((el.type === "frame" || el.type === "magicframe") && el.name) return el.name;
  const bound = el.boundElements?.find((b) => b.type === "text");
  const text = el.type === "text" ? el.text : bound ? all.find((x) => x.id === bound.id)?.text : "";
  const base = TYPE_RU[el.type] || el.type;
  const backgroundColor = (el as { backgroundColor?: string }).backgroundColor;
  const sticky = el.type === "rectangle" && bound && backgroundColor && backgroundColor !== "transparent";
  const label = sticky ? "Стикер" : base;
  return text ? `${label}: ${text.replace(/\s+/g, " ").slice(0, 40)}` : label;
}

/**
 * Слои (этап 1): список объектов сверху вниз по z-порядку, выделение, переименование (customData.name / name рамки),
 * скрыть (Excalidraw не умеет «visible» — прозрачность 0 + блокировка, прежняя прозрачность хранится в customData),
 * заблокировать (locked), порядок на шаг выше/ниже.
 */
export function LayersPanel({
  api,
  canEdit,
  selected,
  tick,
}: {
  api: ExcalidrawImperativeAPI | null;
  canEdit: boolean;
  selected: string[];
  tick: number;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");

  const layers = useMemo(() => {
    void tick;
    if (!api) return [];
    const all = api.getSceneElements() as readonly El[];
    return [...all]
      .filter((el) => !(el.type === "text" && el.containerId) && !isSectionBg(el))
      .reverse()
      .map((el) => ({
        id: el.id,
        name: layerName(el, all),
        locked: el.locked,
        hidden: Boolean((el.customData as { hidden?: boolean } | undefined)?.hidden),
        inFrame: Boolean(el.frameId),
      }));
  }, [api, tick]);

  if (!api) return null;

  function apply(ids: Set<string>, fn: (el: El) => El) {
    const all = api!.getSceneElementsIncludingDeleted() as readonly El[];
    const next = all.map((el) => (ids.has(el.id) || (el.containerId && ids.has(el.containerId)) ? fn(el) : el));
    api!.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }

  function select(id: string) {
    api!.updateScene({ appState: { selectedElementIds: { [id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
  }

  function rename(id: string, name: string) {
    const clean = name.trim().slice(0, 120);
    const all = api!.getSceneElementsIncludingDeleted() as readonly El[];
    const next = all.map((el) => {
      if (el.id !== id) return el;
      if (el.type === "frame" || el.type === "magicframe") return bump(el, { name: clean || null } as Partial<El>);
      return bump(el, { customData: { ...(el.customData || {}), name: clean || undefined } } as Partial<El>);
    });
    api!.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    setEditing(null);
  }

  function toggleLock(id: string, locked: boolean) {
    apply(new Set([id]), (el) => bump(el, { locked: !locked }));
  }

  function toggleHidden(id: string, hidden: boolean) {
    apply(new Set([id]), (el) => {
      const cd = (el.customData || {}) as { hidden?: boolean; prevOpacity?: number; prevLocked?: boolean };
      if (hidden) {
        const { hidden: _h, prevOpacity, prevLocked, ...rest } = cd;
        void _h;
        return bump(el, { opacity: prevOpacity ?? 100, locked: prevLocked ?? false, customData: rest } as Partial<El>);
      }
      return bump(el, {
        opacity: 0,
        locked: true,
        customData: { ...cd, hidden: true, prevOpacity: el.opacity, prevLocked: el.locked },
      } as Partial<El>);
    });
  }

  /** Шаг по z-порядку: элемент вместе со своим текстом переезжает через соседний видимый слой. */
  function move(id: string, dir: 1 | -1) {
    const all = [...(api!.getSceneElementsIncludingDeleted() as readonly El[])];
    const isTop = (el: El) => !el.isDeleted && !(el.type === "text" && el.containerId);
    const group = (gid: string) => all.filter((el) => el.id === gid || el.containerId === gid);
    const tops = all.filter(isTop);
    const pos = tops.findIndex((el) => el.id === id);
    const neighbor = tops[pos + dir];
    if (pos < 0 || !neighbor) return;
    const moving = group(id);
    const movingIds = new Set(moving.map((el) => el.id));
    const rest = all.filter((el) => !movingIds.has(el.id));
    const nGroup = group(neighbor.id);
    const anchor = dir === 1 ? nGroup[nGroup.length - 1] : nGroup[0];
    const at = rest.findIndex((el) => el.id === anchor.id);
    const insertAt = dir === 1 ? at + 1 : at;
    rest.splice(insertAt, 0, ...moving.map((el) => bump(el, {})));
    api!.updateScene({ elements: rest, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2" data-testid="layers-panel">
      {layers.length === 0 ? <p className="px-1 text-sm text-muted">На холсте пока пусто.</p> : null}
      {layers.map((l, i) => (
        <div
          key={l.id}
          className={
            selected.includes(l.id)
              ? "group flex items-center gap-1 rounded-lg bg-paper px-1.5 py-1 text-sm"
              : "group flex items-center gap-1 rounded-lg px-1.5 py-1 text-sm hover:bg-paper/60"
          }
          style={{ paddingLeft: l.inFrame ? 18 : 6, opacity: l.hidden ? 0.5 : 1 }}
        >
          {editing === l.id ? (
            <input
              autoFocus
              className="min-w-0 flex-1 rounded border border-line px-1 py-0.5"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") rename(l.id, value);
                if (e.key === "Escape") setEditing(null);
                e.stopPropagation();
              }}
              onBlur={() => rename(l.id, value)}
            />
          ) : (
            <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => select(l.id)} title={l.name}>
              {l.name}
            </button>
          )}
          {canEdit ? (
            <span className="flex shrink-0 items-center gap-0.5 text-muted">
              <button type="button" title="Переименовать" onClick={() => { setEditing(l.id); setValue(l.name); }}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button type="button" title={l.hidden ? "Показать" : "Скрыть"} onClick={() => toggleHidden(l.id, l.hidden)}>
                {l.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button type="button" title={l.locked ? "Разблокировать" : "Заблокировать"} onClick={() => toggleLock(l.id, l.locked)}>
                {l.locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
              </button>
              <button type="button" title="Выше" disabled={i === 0} onClick={() => move(l.id, 1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" title="Ниже" disabled={i === layers.length - 1} onClick={() => move(l.id, -1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
