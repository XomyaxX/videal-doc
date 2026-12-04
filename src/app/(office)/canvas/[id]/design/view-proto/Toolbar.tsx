"use client";

/** Нижний док. Чужие пункты приходят из toolbar-api, ядро панели не правят. */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { Check, ChevronDown, Square, type LucideIcon } from "lucide-react";
import { TOOLBAR_ICONS } from "./toolbarIcons";
import { availableEditorMode, devHotkey, DRAW_MODE_READY, getEditorMode, setEditorMode, toggleDevMode } from "@/lib/canvas-design/view-proto/editor-mode";
import { useEditorMode } from "./EditorMode";
import {
  assembleToolbar,
  isHostDrawTool,
  layoutToolbarGroup,
  listToolbarExtras,
  matchToolbarHotkey,
  shownMenuTool,
  subscribeToolbar,
  toolbarOwnHotkeys,
  type ToolbarItem,
} from "@/lib/canvas-design/view-proto/toolbar-api";
import { actionsPaletteSnapshot, subscribeActionsPalette } from "@/lib/canvas-design/view-proto/actions-search";
import { resourcesPanelSnapshot, subscribeResourcesPanel } from "@/lib/canvas-design/view-proto/resources-panel";
import "./toolbar.css";

const ICONS: Record<string, LucideIcon> = TOOLBAR_ICONS;

export type ToolbarTrailing = {
  testId: string;
  label: string;
  hint?: string;
  icon: string;
  disabled?: boolean;
  onClick: () => void;
  /** Разделитель перед этой кнопкой. */
  sep?: boolean;
};

function ToolMenu({
  menuId,
  items,
  pressedId,
  onPick,
}: {
  menuId: string;
  items: ToolbarItem[];
  pressedId: string;
  onPick: (item: ToolbarItem) => void;
}) {
  const ids = items.map((item) => item.id);
  const storageKey = `vd-canvas-tool-${menuId}`;
  const [stored, setStored] = useState(() => {
    try {
      const value = localStorage.getItem(storageKey) ?? "";
      return ids.includes(value) ? value : ids[0] ?? "";
    } catch {
      return ids[0] ?? "";
    }
  });
  const shownId = shownMenuTool(pressedId, stored, ids);
  if (ids.includes(pressedId) && stored !== pressedId) setStored(pressedId);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, stored);
    } catch {
      /* приватный режим */
    }
  }, [storageKey, stored]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || typingTarget(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const shown = items.find((item) => item.id === shownId) ?? items[0];
  if (!shown) return null;
  return (
    <span className="cv-tool-split" ref={box} data-testid={`tool-menu-${menuId}`}>
      <ToolButton
        testId={`tool-${shown.id}`}
        label={shown.label}
        hint={shown.hint}
        icon={shown.icon}
        pressed={shown.id === pressedId}
        onClick={() => onPick(shown)}
      />
      <button
        type="button"
        className="cv-caret cv-tool-caret"
        aria-label={`${shown.label}: другие инструменты`}
        aria-expanded={open}
        data-testid={`tool-menu-${menuId}-open`}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown />
      </button>
      {open ? (
        <div className="cv-pop cv-tool-menu" role="menu">
          {items.map((item) => {
            const Icon = ICONS[item.icon] ?? Square;
            const on = item.id === shown.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                className={`cv-menu-item ${on ? "is-on" : ""}`}
                data-testid={`tool-menu-item-${item.id}`}
                onClick={() => {
                  onPick(item);
                  setOpen(false);
                }}
              >
                <span className="cv-tool-check">{on ? <Check /> : null}</span>
                <Icon />
                <span>{item.label}</span>
                {item.hint ? <span className="cv-kbd">{item.hint}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

function typingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
}

function ToolButton({
  testId,
  label,
  hint,
  icon,
  pressed,
  disabled,
  onClick,
}: {
  testId: string;
  label: string;
  hint?: string;
  icon: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const Icon = ICONS[icon] ?? Square;
  return (
    <button
      type="button"
      data-testid={testId}
      className={`cv-icon-btn cv-has-tip ${pressed ? "is-on" : ""}`}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon />
      <span className="cv-tip" role="tooltip">
        {label}
        {hint ? <span className="cv-kbd">{hint}</span> : null}
      </span>
    </button>
  );
}

export function DesignToolbar({
  active,
  readOnly,
  onTool,
  onAction,
  pressedActions,
  trailing,
  extra,
}: {
  active: string;
  readOnly: boolean;
  onTool: (id: string) => void;
  onAction?: (id: string) => void;
  /** Команды, которые сейчас включены (панель комментариев и т.п.). Режим рисования не меняют. */
  pressedActions?: readonly string[];
  trailing?: ToolbarTrailing[];
  /** Свой узел хоста перед хвостом (панель плагинов D). Разделитель — забота хоста. */
  extra?: ReactNode;
}) {
  const mode = useEditorMode();
  const extras = useSyncExternalStore(subscribeToolbar, listToolbarExtras, listToolbarExtras);
  const palette = useSyncExternalStore(subscribeActionsPalette, actionsPaletteSnapshot, actionsPaletteSnapshot);
  const resources = useSyncExternalStore(subscribeResourcesPanel, resourcesPanelSnapshot, resourcesPanelSnapshot);
  const groups = useMemo(() => assembleToolbar(extras, readOnly), [extras, readOnly]);
  const hotItems = useMemo(() => toolbarOwnHotkeys(groups.flatMap((group) => group.items)), [groups]);
  const [pair, setPair] = useState<{ active: string; foreign: string | null }>({ active, foreign: null });
  const foreign = pair.active === active ? pair.foreign : null;

  const onToolRef = useRef(onTool);
  const onActionRef = useRef(onAction);
  const activeRef = useRef(active);
  useEffect(() => {
    onToolRef.current = onTool;
    onActionRef.current = onAction;
    activeRef.current = active;
  }, [onTool, onAction, active]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typingTarget(event.target)) return;
      if (devHotkey(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) setEditorMode(toggleDevMode(getEditorMode()));
        return;
      }
      const hit = matchToolbarHotkey(hotItems, event);
      if (!hit) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (hit.kind === "action") {
        hit.run?.();
        onActionRef.current?.(hit.id);
        return;
      }
      if (!isHostDrawTool(hit.id)) setPair({ active: activeRef.current, foreign: hit.id });
      else setPair({ active: activeRef.current, foreign: null });
      hit.run?.();
      onToolRef.current(hit.id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [hotItems]);

  const pick = (item: ToolbarItem) => {
    if (item.kind === "action") {
      item.run?.();
      onAction?.(item.id);
      return;
    }
    setPair({ active, foreign: isHostDrawTool(item.id) ? null : item.id });
    item.run?.();
    onTool(item.id);
  };

  const pressedId = foreign ?? active;

  return (
    <div className="cv-dock" role="toolbar" aria-label="Инструменты" data-testid="design-toolbar">
      {groups.map((group, index) => (
        <span key={group.id} className="flex items-center gap-0.5">
          {index > 0 ? <span className="cv-dock-sep" /> : null}
          {layoutToolbarGroup(group.items).map((slot) =>
            slot.kind === "menu" ? (
              <ToolMenu key={slot.id} menuId={slot.id} items={slot.items} pressedId={pressedId} onPick={pick} />
            ) : (
              <ToolButton
                key={slot.item.id}
                testId={`tool-${slot.item.id}`}
                label={slot.item.label}
                hint={slot.item.hint}
                icon={slot.item.icon}
                pressed={(slot.item.kind === "tool" && slot.item.id === pressedId) || pressedActions?.includes(slot.item.id) || (slot.item.id === "actions" && palette.open) || (slot.item.id === "resources" && resources.open)}
                onClick={() => pick(slot.item)}
              />
            ),
          )}
        </span>
      ))}
      {extra ?? null}
      {trailing && trailing.length ? (
        <>
          <span className="cv-dock-sep" />
          {trailing.map((item) => (
            <Fragment key={item.testId}>
              {item.sep ? <span className="cv-dock-sep" /> : null}
              <ToolButton
                testId={item.testId}
                label={item.label}
                hint={item.hint}
                icon={item.icon}
                disabled={item.disabled}
                onClick={item.onClick}
              />
            </Fragment>
          ))}
        </>
      ) : null}
      <span className="cv-dock-sep" />
      <span className="cv-mode-switch" data-testid="editor-mode" data-mode={mode}>
        {/* Волна 1: неготовую кнопку «Рисование — скоро» не показываем; вернётся, когда DRAW_MODE_READY = true */}
        {DRAW_MODE_READY ? (
          <ToolButton testId="mode-draw" label="Рисование" icon="pencil" pressed={mode === "draw"} onClick={() => setEditorMode(availableEditorMode("draw"))} />
        ) : null}
        <ToolButton testId="mode-design" label="Дизайн" icon="select" pressed={mode === "design"} onClick={() => setEditorMode("design")} />
        <ToolButton testId="mode-dev" label="Разработка" hint="Shift+D" icon="dev" pressed={mode === "dev"} onClick={() => setEditorMode("dev")} />
      </span>
    </div>
  );
}
