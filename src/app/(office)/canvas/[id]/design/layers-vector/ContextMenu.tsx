"use client";

/** Меню холста: пункты из buildMenu, Esc и стрелки через menuKey. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { initialFocus, menuKey, type MenuAction, type MenuFocus, type MenuItem } from "@/lib/canvas-design/layers-vector/menu";

type Props = {
  x: number;
  y: number;
  items: MenuItem[];
  onAction: (action: MenuAction, targetId?: string) => void;
  onClose: () => void;
  onHighlight?: (id: string | null) => void;
};

function typingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
}

/**
 * QA P2-7: меню прокручивается (overflow), поэтому подменю — position: fixed от строки-родителя,
 * иначе прокрутка обрезала бы его.
 */
function SubMenu({ left, children }: { left: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const row = el?.parentElement;
    if (!el || !row) return;
    const rr = row.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    let x = left ? rr.left - r.width + 4 : rr.right - 4;
    if (x + r.width > window.innerWidth - 8) x = rr.left - r.width + 4;
    x = Math.max(8, x);
    let y = rr.top;
    if (y + r.height > window.innerHeight - 8) y = window.innerHeight - 8 - r.height;
    y = Math.max(8, y);
    setAt({ left: x, top: y });
  }, [left]);
  return (
    <div
      ref={ref}
      className={`cv-pop cv-menu-sub${left ? " is-left" : ""}`}
      style={{ position: "fixed", left: at?.left ?? -9999, top: at?.top ?? 0, right: "auto", visibility: at ? undefined : "hidden" }}
      role="menu"
      data-testid="design-context-submenu"
    >
      {children}
    </div>
  );
}

export function ContextMenu({ x, y, items, onAction, onClose, onHighlight }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [focus, setFocus] = useState<MenuFocus>(() => initialFocus(items));
  const [pos, setPos] = useState({ x, y });
  const flip = pos.x > (typeof window !== "undefined" ? window.innerWidth - 460 : 9999);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // fixed внутри .cv-root может считаться не от окна (предок с transform/contain) — учитываем фактический сдвиг,
    // иначе на 1366×768 низ меню уходил за экран на ~15 px (QA P2-7)
    const offX = r.left - (parseFloat(el.style.left) || 0);
    const offY = r.top - (parseFloat(el.style.top) || 0);
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) - offX,
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) - offY,
    });
  }, [x, y, items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingTarget(e.target)) return;
      const res = menuKey(items, focus, e.key);
      if (res.kind === "none") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (res.kind === "close") onClose();
      else if (res.kind === "focus") setFocus(res.focus);
      else onAction(res.action, res.targetId);
    };
    const onPointer = (e: PointerEvent) => {
      if (e.button === 2) return;
      const node = e.target;
      if (node instanceof Node && ref.current?.contains(node)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [items, focus, onAction, onClose]);

  useEffect(() => {
    const row = items[focus.row];
    const child = focus.sub !== null ? row?.children?.[focus.sub] : undefined;
    onHighlight?.(child?.action === "selectLayer" ? (child.targetId ?? null) : null);
  }, [items, focus, onHighlight]);

  // QA P2-7: стрелками по длинному меню — активная строка остаётся в видимой части
  useEffect(() => {
    const row = ref.current?.querySelectorAll<HTMLElement>(":scope > .cv-menu-row")[focus.row];
    row?.scrollIntoView?.({ block: "nearest" });
  }, [focus.row]);

  const menu = (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      className="cv-pop cv-menu-pop"
      style={{ left: pos.x, top: pos.y }}
      data-testid="design-context-menu"
      onScroll={() => setFocus((f) => (f.sub === null ? f : { row: f.row, sub: null }))}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) => (
        <div key={it.id} className="cv-menu-row">
          {it.separatorBefore ? <div className="cv-menu-sep" role="separator" /> : null}
          <button
            type="button"
            role="menuitem"
            className={`cv-menu-item${it.danger ? " is-danger" : ""}${focus.row === i ? " is-active" : ""}`}
            disabled={!it.enabled}
            aria-haspopup={it.children ? "menu" : undefined}
            data-menu-id={it.id}
            onMouseEnter={() => {
              onHighlight?.(null);
              if (it.children && it.enabled) {
                const sub = it.children.findIndex((c) => c.enabled);
                setFocus({ row: i, sub: sub < 0 ? 0 : sub });
              } else setFocus({ row: i, sub: null });
            }}
            onClick={() => {
              if (it.enabled && it.action) onAction(it.action, it.targetId);
            }}
          >
            <span>{it.label}</span>
            {it.shortcut ? <span className="cv-menu-k">{it.shortcut}</span> : null}
            {it.children ? <span className="cv-menu-k" aria-hidden>›</span> : null}
          </button>
          {it.children && focus.row === i && focus.sub !== null ? (
            <SubMenu left={flip}>
              {it.children.map((c, j) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  className={`cv-menu-item${focus.sub === j ? " is-active" : ""}`}
                  disabled={!c.enabled}
                  data-menu-id={c.id}
                  onMouseEnter={() => {
                    setFocus({ row: i, sub: j });
                    onHighlight?.(c.action === "selectLayer" ? (c.targetId ?? null) : null);
                  }}
                  onClick={() => {
                    if (c.enabled && c.action) onAction(c.action, c.targetId);
                  }}
                >
                  <span>{c.label}</span>
                  {c.shortcut ? <span className="cv-menu-k">{c.shortcut}</span> : null}
                </button>
              ))}
            </SubMenu>
          ) : null}
        </div>
      ))}
    </div>
  );

  // Портал внутрь .cv-root редактора: токены --cv-* (фон, z-index) объявлены только там; в body меню прозрачное и под холстом.
  const host = ref.current?.closest(".cv-root") ?? document.querySelector<HTMLElement>("[data-testid=design-editor]") ?? document.body;
  return createPortal(menu, host);
}
