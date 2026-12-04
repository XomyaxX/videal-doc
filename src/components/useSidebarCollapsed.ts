"use client";

// Свёрнутая левая панель CRM (только десктоп ≥ 768 px). Источник правды — класс vd-sb-collapsed на <html>:
// его ставит инлайн-скрипт темы до первой отрисовки (без мигания), CSS берёт ширину/подписи из него же.
// React читает класс через useSyncExternalStore (на сервере — «развёрнута»), поэтому hydration mismatch нет.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { SIDEBAR_CLASS, SIDEBAR_KEY, rootHasClass, toggleRootClass } from "@/lib/theme";

const listeners = new Set<() => void>();
const DESKTOP = "(min-width: 768px)";

function read(): boolean {
  return rootHasClass(SIDEBAR_CLASS);
}

function apply(collapsed: boolean, persist: boolean) {
  toggleRootClass(SIDEBAR_CLASS, collapsed);
  if (persist) {
    try {
      if (collapsed) localStorage.setItem(SIDEBAR_KEY, "collapsed");
      else localStorage.removeItem(SIDEBAR_KEY);
    } catch {}
  }
  listeners.forEach((l) => l());
  // Холст (Excalidraw/konva) следит за контейнером через ResizeObserver; для тех, кто слушает только window — resize после анимации.
  window.setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SIDEBAR_KEY) apply(e.newValue === "collapsed", false); // другая вкладка
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** Поле ввода/редактируемый текст — горячую клавишу там не перехватываем. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.isContentEditable) return true;
  return !!el.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox']");
}

/** Ctrl+\ (Windows/Linux) или Cmd+\ (macOS); по e.code — работает и в русской раскладке. */
export function isSidebarHotkey(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat) return false;
  return e.code === "Backslash" || e.key === "\\";
}

export function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => apply(!read(), true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSidebarHotkey(e) || isTypingTarget(e.target)) return;
      if (!window.matchMedia(DESKTOP).matches) return; // на мобильной ширине панели нет (нижние вкладки + «Ещё»)
      e.preventDefault();
      apply(!read(), true);
    };
    // capture: до обработчиков редакторов Холста (они Ctrl+\ не используют, но могут останавливать всплытие)
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return { collapsed, toggle };
}
