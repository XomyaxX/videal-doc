"use client";

import { useEffect, useState } from "react";
import type { FontAxis } from "@/lib/canvas-design/fonts/capabilities";

export type CapState = { known: boolean; features: string[]; axes: FontAxis[]; loading: boolean };

const mem = new Map<string, CapState>();
const empty: CapState = { known: false, features: [], axes: [], loading: false };

export function useFontCapabilities(canvasId: string, family: string, weight: number, italic: boolean, enabled: boolean): CapState {
  const key = `${canvasId}/${family}/${weight}/${italic ? 1 : 0}`;
  const [fetched, setFetched] = useState<{ key: string; state: CapState } | null>(null);
  useEffect(() => {
    if (!enabled || !canvasId || !family || mem.has(key)) return;
    let cancel = false;
    const q = new URLSearchParams({ fileId: canvasId, family, weight: String(weight), italic: italic ? "1" : "0" });
    fetch(`/api/canvas/fonts/capabilities?${q}`)
      .then((res) => (res.ok ? res.json() : { known: false, features: [], axes: [] }))
      .then((data: { known?: boolean; features?: string[]; axes?: FontAxis[] }) => {
        if (cancel) return;
        const next: CapState = {
          known: Boolean(data.known),
          features: Array.isArray(data.features) ? data.features : [],
          axes: Array.isArray(data.axes) ? data.axes : [],
          loading: false,
        };
        mem.set(key, next);
        setFetched({ key, state: next });
      })
      .catch(() => {
        if (!cancel) setFetched({ key, state: empty });
      });
    return () => {
      cancel = true;
    };
  }, [canvasId, enabled, family, italic, key, weight]);
  if (!enabled || !canvasId || !family) return empty;
  const cached = mem.get(key);
  if (cached) return cached;
  if (fetched?.key === key) return fetched.state;
  return { ...empty, loading: true };
}
