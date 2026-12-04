"use client";

import { useSyncExternalStore } from "react";
import type { FigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";

/** Черновик ползунка, пока палец не отпущен. В документ пишется только отпускание. */
let snap: { id: string; adjust: FigmaAdjust } | null = null;
const subs = new Set<() => void>();

function emit() {
  for (const s of subs) s();
}

export function setAdjustLive(id: string | null, adjust: FigmaAdjust | null) {
  snap = id && adjust ? { id, adjust } : null;
  emit();
}

export function useAdjustLive(id: string): FigmaAdjust | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => (snap && snap.id === id ? snap.adjust : null),
    () => null,
  );
}
