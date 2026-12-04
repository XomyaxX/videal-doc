"use client";

import dynamic from "next/dynamic";
import type { EditorProps } from "./ExcalidrawHost";
import { CanvasAssetsProvider } from "@/lib/canvas-video-assets";
import "./excalidraw-asset-path";

// Excalidraw — только в браузере (ssr: false). Шрифты — со своего сервера (/excalidraw-assets), без CDN:
// путь выставляет excalidraw-asset-path.ts до вычисления модуля Excalidraw.
const Host = dynamic(
  async () => {
    return (await import("./ExcalidrawHost")).ExcalidrawHost;
  },
  {
    ssr: false,
    loading: () => <div className="flex h-full items-center justify-center text-muted">Загружаю холст…</div>,
  },
);

export function CanvasEditor(props: EditorProps) {
  return (
    <div className="relative h-full w-full min-h-0">
      <CanvasAssetsProvider initial={props.assets}>
        <Host {...props} />
      </CanvasAssetsProvider>
    </div>
  );
}
