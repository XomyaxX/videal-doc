"use client";

import dynamic from "next/dynamic";
import type { DesignProps } from "./design/DesignHost";
import { CanvasAssetsProvider } from "@/lib/canvas-video-assets";

// react-konva — только в браузере (ssr: false), как Excalidraw в фазе 1.
const Host = dynamic(async () => (await import("./design/DesignHost")).DesignHost, {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-muted">Загружаю дизайн…</div>,
});

export function DesignEditor(props: DesignProps) {
  return (
    // Высота задана явно (как у <main> доски): у <main> flex-1 и высота по содержимому, поэтому без этого длинная
    // панель слоёв растягивала страницу и уводила тулбар (UX-смоук BUG-P2-02). Прокрутка — только внутри панелей.
    <div className="relative h-[calc(100dvh-3.5rem-4.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full min-h-0 overflow-hidden md:h-dvh">
      <CanvasAssetsProvider initial={props.assets}>
        <Host {...props} />
      </CanvasAssetsProvider>
    </div>
  );
}
