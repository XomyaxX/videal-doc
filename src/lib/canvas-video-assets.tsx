"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/** Мета ассета Холста, достаточная чтобы отличить видео от фото без миграции Yjs. */
export type CanvasAssetMeta = {
  id?: string;
  assetKey: string;
  mime: string;
  kind?: string;
  width?: number;
  height?: number;
};

export function isVideoAssetMeta(a: CanvasAssetMeta | null | undefined): boolean {
  if (!a) return false;
  return a.kind === "video" || (a.mime || "").toLowerCase().startsWith("video/");
}


/** GIF: kind=gif (новые загрузки) или mime image/gif (уже лежащие ассеты). */
export function isGifAssetMeta(a: CanvasAssetMeta | null | undefined): boolean {
  if (!a) return false;
  if (a.kind === "gif") return true;
  return (a.mime || "").toLowerCase().split(";")[0].trim() === "image/gif";
}

type Api = {
  byId: Map<string, CanvasAssetMeta>;
  register: (a: CanvasAssetMeta) => void;
  get: (idOrKey: string | null | undefined) => CanvasAssetMeta | undefined;
};

const Ctx = createContext<Api>({
  byId: new Map(),
  register: () => undefined,
  get: () => undefined,
});

export function CanvasAssetsProvider({ initial, children }: { initial?: CanvasAssetMeta[]; children: ReactNode }) {
  const [list, setList] = useState<CanvasAssetMeta[]>(() => initial ?? []);
  const byId = useMemo(() => {
    const m = new Map<string, CanvasAssetMeta>();
    for (const a of list) {
      if (a.id) m.set(a.id, a);
      if (a.assetKey) m.set(a.assetKey, a);
    }
    return m;
  }, [list]);
  const register = useCallback((a: CanvasAssetMeta) => {
    setList((prev) => {
      const i = prev.findIndex((x) => (a.id && x.id === a.id) || x.assetKey === a.assetKey);
      if (i >= 0) {
        const next = prev.slice();
        next[i] = { ...next[i], ...a };
        return next;
      }
      return [...prev, a];
    });
  }, []);
  const get = useCallback((idOrKey: string | null | undefined) => (idOrKey ? byId.get(idOrKey) : undefined), [byId]);
  const api = useMemo(() => ({ byId, register, get }), [byId, register, get]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCanvasAssets(): Api {
  return useContext(Ctx);
}

export function useAssetMeta(idOrKey: string | null | undefined): CanvasAssetMeta | undefined {
  return useCanvasAssets().get(idOrKey);
}
