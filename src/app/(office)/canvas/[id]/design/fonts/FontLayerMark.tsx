"use client";

import { useSyncExternalStore } from "react";
import { AlertTriangle } from "lucide-react";
import type { NodeData } from "@/lib/canvas-ydoc";
import { facesOfNode } from "@/lib/canvas-design/fonts/collect";
import { faceIsMissing, fontVersion, subscribeFonts } from "./fontStatus";

const TITLE = "Шрифт не загрузился, показан запасной. Документ не изменён.";

export function FontLayerMark({ n }: { n: NodeData }) {
  const version = useSyncExternalStore(subscribeFonts, fontVersion, fontVersion);
  void version;
  const missing = facesOfNode(n).some((f) => faceIsMissing(f.family, f.weight, f.style === "italic"));
  if (!missing) return null;
  return (
    <span title={TITLE} className="inline-flex">
      <AlertTriangle className="h-3 w-3 shrink-0" style={{ color: "#b45309" }} aria-label="Шрифт заменён" />
    </span>
  );
}

export function FontWarnIcon() {
  return (
    <span title={TITLE} className="inline-flex" data-testid="font-warn">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: "#b45309" }} aria-label="Шрифт заменён" />
    </span>
  );
}
