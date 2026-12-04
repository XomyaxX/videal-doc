"use client";

import { useEffect, useSyncExternalStore } from "react";
import { currentCanvasId, ensureFace, faceState, fontVersion, subscribeFonts } from "./fontStatus";

/** Дождаться FontFace. Пока грузится — ready=false, текст не измеряем. Документ не меняется. */
export function useEnsureFont(family: string, weight: number, italic: boolean) {
  const version = useSyncExternalStore(subscribeFonts, fontVersion, fontVersion);
  const canvasId = currentCanvasId();
  useEffect(() => {
    if (!canvasId || !family) return;
    void ensureFace(canvasId, family, weight, italic);
  }, [canvasId, family, weight, italic]);
  void version;
  const st = faceState(family, weight, italic);
  if (!st || st.state === "loading") return { ready: false, family, missing: false };
  if (st.state === "missing") return { ready: true, family: st.substitute, missing: true };
  return { ready: true, family: st.family, missing: false };
}
