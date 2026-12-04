"use client";

import { useEffect } from "react";
import type * as Y from "yjs";
import { updateNodes, type NodeIndex } from "@/lib/canvas-ydoc";
import { FOLLOW_ORIGIN, followPatches } from "@/lib/canvas-design/plugins/autoflow";

/** После движения объектов подтягивает рамку коннектора. Во время драга ix документа не меняется. */
export function ConnectorFollow({ doc, ix }: { doc: Y.Doc; ix: NodeIndex }) {
  useEffect(() => {
    const patches = followPatches(ix);
    if (Object.keys(patches).length === 0) return;
    updateNodes(doc, patches, FOLLOW_ORIGIN);
  }, [doc, ix]);
  return null;
}
