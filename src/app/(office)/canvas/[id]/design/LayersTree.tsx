"use client";

/** Левая панель: страницы и дерево слоёв (верхний в списке = верхний на холсте, как в Figma). */
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, Plus, Trash2, Unlock } from "lucide-react";
import { childrenOf, isContainer, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
// [grok-A] begin
import { ancestors } from "@/lib/canvas-ydoc";
import { layerIcon } from "./layers-vector/layerIcons";
import { layerMatchSet } from "@/lib/canvas-design/layers-vector/layer-tree";
// [grok-A] end
// [grok-E] begin
import { FontLayerMark } from "./fonts/FontLayerMark";
// [grok-E] end

export type DropPos = "above" | "below" | "inside";

type Props = {
  ix: NodeIndex;
  pageId: string;
  selected: string[];
  canEdit: boolean;
  onSelectPage: (id: string) => void;
  onAddPage: () => void;
  onDeletePage: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onSelect: (id: string, additive: boolean) => void;
  onToggle: (id: string, key: "visible" | "locked") => void;
  onDrop: (dragIds: string[], targetId: string, pos: DropPos) => void;
  // [grok-A] begin
  onLayerMenu?: (id: string, x: number, y: number) => void;
  renameRequest?: { id: string; n: number } | null;
  // [grok-A] end
};

function Rename({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      autoFocus
      className="w-full rounded-[var(--cv-r-1)] border border-[var(--cv-accent)] bg-[var(--cv-bg-panel)] px-1 text-[length:var(--cv-fs-12)] outline-none"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") onDone(v);
        if (e.key === "Escape") onDone(null);
      }}
      aria-label="Новое имя"
    />
  );
}

export function LayersTree(p: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<string[] | null>(null);
  const [over, setOver] = useState<{ id: string; pos: DropPos } | null>(null);
  // [grok-A] begin
  const [query, setQuery] = useState("");
  const shown = useMemo(() => layerMatchSet(p.ix, p.pageId, query), [p.ix, p.pageId, query]);
  const [renameTok, setRenameTok] = useState<number | null>(null);
  if (p.renameRequest && p.renameRequest.n !== renameTok) {
    setRenameTok(p.renameRequest.n);
    setRenaming(p.renameRequest.id);
    const id = p.renameRequest.id;
    setCollapsed((c) => {
      const next = new Set(c);
      let changed = false;
      for (const a of ancestors(p.ix, id)) if (next.delete(a)) changed = true;
      return changed ? next : c;
    });
  }
  // [grok-A] end
  const sel = new Set(p.selected);

  const row = (n: NodeData, depth: number): React.ReactNode => {
    // [grok-A] begin
    if (shown && !shown.has(n.id)) return null;
    const Icon = layerIcon(n.type);
    // [grok-A] end
    const kids = [...childrenOf(p.ix, n.id)].reverse();
    const open = shown ? true : !collapsed.has(n.id);
    const isOver = over?.id === n.id;
    return (
      <div key={n.id}>
        <div
          data-testid="layer-row"
          data-node-id={n.id}
          draggable={p.canEdit && renaming !== n.id}
          onDragStart={(e) => {
            const ids = sel.has(n.id) ? p.selected : [n.id];
            setDrag(ids);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", ids.join(","));
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            const f = (e.clientY - r.top) / r.height;
            const pos: DropPos = isContainer(n) && f > 0.25 && f < 0.75 ? "inside" : f < 0.5 ? "above" : "below";
            setOver({ id: n.id, pos });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (drag && over) p.onDrop(drag, n.id, over.pos);
            setDrag(null);
            setOver(null);
          }}
          onClick={(e) => p.onSelect(n.id, e.shiftKey || e.ctrlKey || e.metaKey)}
          onDoubleClick={() => p.canEdit && setRenaming(n.id)}
          onContextMenu={(e) => {
            // [grok-A] begin
            if (!p.onLayerMenu) return;
            e.preventDefault();
            e.stopPropagation();
            p.onLayerMenu(n.id, e.clientX, e.clientY);
            // [grok-A] end
          }}
          tabIndex={0}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={sel.has(n.id)}
          aria-expanded={kids.length ? open : undefined}
          aria-label={`${n.name || n.type}${n.visible === false ? ", скрыт" : ""}${n.locked ? ", закреплён" : ""}`}
          onKeyDown={(e) => {
            if (renaming === n.id || e.target !== e.currentTarget) return;
            // клавиатура панели слоёв (UX-смоук P2-03): ↑/↓ — соседняя строка, Enter/Пробел — выделить, F2 — переименовать,
            // ←/→ — свернуть/развернуть. Стрелки не уходят в холст (там они двигают объект).
            const rows = [...(e.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
            const i = rows.indexOf(e.currentTarget);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              p.onSelect(n.id, e.shiftKey || e.ctrlKey || e.metaKey);
            } else if (e.key === "F2" && p.canEdit) {
              e.preventDefault();
              e.stopPropagation();
              setRenaming(n.id);
            } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && kids.length) {
              e.preventDefault();
              e.stopPropagation();
              const s2 = new Set(collapsed);
              if (e.key === "ArrowLeft") s2.add(n.id);
              else s2.delete(n.id);
              setCollapsed(s2);
            }
          }}
          className={[
            "group mx-2 flex cursor-default items-center gap-1 pr-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cv-focus)]",
            // выделенная строка (BUG-P2-03): токены --cv-row-sel / --cv-accent-text, контраст ≥ 4.5 в обеих темах (canvas-tokens.test)
            sel.has(n.id) ? "vd-layer-sel" : "hover:bg-paper",
            isOver && over?.pos === "inside" ? "outline outline-1 outline-[var(--cv-accent)]" : "",
            isOver && over?.pos === "above" ? "border-t-2 border-[var(--cv-accent)]" : "",
            isOver && over?.pos === "below" ? "border-b-2 border-[var(--cv-accent)]" : "",
            n.visible === false ? "opacity-50" : "",
          ].join(" ")}
          style={{ paddingLeft: 4 + depth * 16 }}
        >
          {kids.length ? (
            <button
              type="button"
              aria-label={open ? "Свернуть" : "Развернуть"}
              onClick={(e) => {
                e.stopPropagation();
                const s = new Set(collapsed);
                if (open) s.add(n.id);
                else s.delete(n.id);
                setCollapsed(s);
              }}
            >
              {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </button>
          ) : (
            <span className="w-3" />
          )}
          <Icon className="vd-layer-ic h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {renaming === n.id ? (
              <Rename
                value={n.name}
                onDone={(v) => {
                  setRenaming(null);
                  if (v !== null && v.trim() && v !== n.name) p.onRename(n.id, v.trim().slice(0, 200));
                }}
              />
            ) : (
              n.name || n.type
            )}
          </span>
          {/* [grok-E] begin */}
          <FontLayerMark n={n} />
          {/* [grok-E] end */}
          {p.canEdit ? (
            <>
              <button
                type="button"
                title={n.locked ? "Разблокировать" : "Заблокировать"}
                aria-label={n.locked ? "Разблокировать" : "Заблокировать"}
                className={`cv-icon-btn cv-icon-btn-sm ${n.locked ? "" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onToggle(n.id, "locked");
                }}
              >
                {n.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              </button>
              <button
                type="button"
                title={n.visible === false ? "Показать" : "Скрыть"}
                aria-label={n.visible === false ? "Показать" : "Скрыть"}
                className={`cv-icon-btn cv-icon-btn-sm ${n.visible === false ? "" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onToggle(n.id, "visible");
                }}
              >
                {n.visible === false ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              </button>
            </>
          ) : null}
        </div>
        {open ? kids.map((c) => row(c, depth + 1)) : null}
      </div>
    );
  };

  const top = [...childrenOf(p.ix, p.pageId)].reverse();
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="layers-panel" onContextMenu={(e) => e.preventDefault()}>
      <div className="cv-sec-h px-4 pt-3">
        <span>Страницы</span>
        {p.canEdit ? (
          <button type="button" className="cv-icon-btn cv-icon-btn-sm" onClick={p.onAddPage} title="Добавить страницу" aria-label="Добавить страницу">
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <div className="max-h-40 overflow-auto border-b border-line pb-2">
        {p.ix.pages.map((pg) => (
          <div
            key={pg.id}
            data-testid="page-row"
            className={`vd-page-row group mx-2 flex items-center gap-1 px-2 ${pg.id === p.pageId ? "is-current" : "hover:bg-paper"}`}
            onClick={() => p.onSelectPage(pg.id)}
            onDoubleClick={() => p.canEdit && setRenaming(pg.id)}
          >
            <span className="flex-1 truncate">
              {renaming === pg.id ? (
                <Rename
                  value={pg.name}
                  onDone={(v) => {
                    setRenaming(null);
                    if (v !== null && v.trim() && v !== pg.name) p.onRename(pg.id, v.trim().slice(0, 200));
                  }}
                />
              ) : (
                pg.name
              )}
            </span>
            {p.canEdit && p.ix.pages.length > 1 ? (
              <button
                type="button"
                className="cv-icon-btn cv-icon-btn-sm invisible group-hover:visible"
                title="Удалить страницу"
                aria-label="Удалить страницу"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onDeletePage(pg.id);
                }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="cv-sec-h mb-1 px-4 pt-3">Слои</div>
      {/* [grok-A] begin */}
      <input
        className="mx-2 mb-1 rounded-[var(--cv-r-2)] border border-line bg-[var(--cv-bg-input)] px-2 py-1 text-[length:var(--cv-fs-12)] outline-none focus:border-[var(--cv-accent)]"
        placeholder="Поиск слоёв"
        aria-label="Поиск слоёв"
        data-testid="layer-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      {/* [grok-A] end */}
      <div
        role="tree"
        aria-label="Слои"
        data-testid="layers-scroll"
        className="min-h-0 flex-1 overflow-auto overscroll-contain pb-6"
        onDragOver={(e) => drag && e.preventDefault()}
        onDrop={(e) => {
          // бросили ниже всех строк — на страницу, в самый низ
          if (e.target !== e.currentTarget || !drag) return;
          e.preventDefault();
          p.onDrop(drag, p.pageId, "inside");
          setDrag(null);
        }}
      >
        {top.length ? top.map((n) => row(n, 0)) : <p className="cv-faint px-4 text-[length:var(--cv-fs-12)]">Пусто. Нарисуйте фрейм (F) или прямоугольник (R).</p>}
        {/* [grok-A] begin */}
        {shown && shown.size === 0 ? <p className="cv-faint px-4 text-[length:var(--cv-fs-12)]">Ничего не найдено</p> : null}
        {/* [grok-A] end */}
      </div>
    </div>
  );
}
