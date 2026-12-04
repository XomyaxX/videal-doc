"use client";

/**
 * После локальной правки пересчитывает auto layout.
 * Флаг busy держится до микрозадачи: вложенная транзакция Yjs
 * дочищается уже после возврата из transact, и второй проход не зацикливается.
 */
import { useEffect } from "react";
import type * as Y from "yjs";
import { LOCAL_ORIGIN, deleteNodes, docToSnapshot, insertNodes, nodesMap, updateNodes, type NodeData } from "@/lib/canvas-ydoc";
import { boxMap, localLayoutPass, type Box } from "@/lib/canvas-design/layout-system/constraints";

export function LayoutBridge({ doc }: { doc: Y.Doc }) {
  useEffect(() => {
    const map = nodesMap(doc);
    let busy = false;
    let prev: Record<string, Box> = boxMap(docToSnapshot(doc).nodes);
    let before: Record<string, NodeData> | null = docToSnapshot(doc).nodes;
    const on = (_events: unknown, txn: Y.Transaction) => {
      const snap = docToSnapshot(doc).nodes;
      if (busy || txn.origin !== LOCAL_ORIGIN) {
        if (!busy) {
          prev = boxMap(snap);
          before = snap;
        }
        return;
      }
      const fix = localLayoutPass(snap, prev, before);
      prev = fix.sizes;
      before = fix.next;
      if (!Object.keys(fix.patches).length && !fix.insert.length && !fix.deleteIds.length) return;
      busy = true;
      try {
        doc.transact(() => {
          if (fix.deleteIds.length) deleteNodes(doc, fix.deleteIds, LOCAL_ORIGIN);
          if (Object.keys(fix.patches).length) updateNodes(doc, fix.patches, LOCAL_ORIGIN);
          if (fix.insert.length) insertNodes(doc, fix.insert, LOCAL_ORIGIN);
        }, LOCAL_ORIGIN);
      } finally {
        queueMicrotask(() => {
          busy = false;
        });
      }
    };
    map.observeDeep(on);
    return () => map.unobserveDeep(on);
  }, [doc]);
  return null;
}
