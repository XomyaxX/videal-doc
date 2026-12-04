"use client";

/** Подписка на режим панели. Правки документа здесь нет. */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { bootEditorMode, getEditorMode, subscribeEditorMode, type EditorMode } from "@/lib/canvas-design/view-proto/editor-mode";

export function useEditorMode(): EditorMode {
  const mode = useSyncExternalStore<EditorMode>(subscribeEditorMode, getEditorMode, () => "design");
  useEffect(() => {
    bootEditorMode();
  }, []);
  return mode;
}

/** В разработке правая панель другая. Дизайн и рисование оставляют инспектор. */
export function ModeSide({ dev, children }: { dev: ReactNode; children: ReactNode }) {
  const mode = useEditorMode();
  if (mode === "dev") return dev;
  return <>{children}</>;
}
