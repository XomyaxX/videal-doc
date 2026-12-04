/** Контекст панели потока B: документ, индекс и одна транзакция на пачку патчей. */
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";
import type * as Y from "yjs";

export type LayoutApi = {
  doc: Y.Doc;
  ix: NodeIndex;
  readOnly: boolean;
  setSelected: (ids: string[]) => void;
  /** Выделить узел и открыть его страницу. */
  focusNode?: (id: string) => void;
  say: (message: string) => void;
  onPatchMany: (patches: Record<string, Partial<NodeData>>) => void;
  /** Текущая страница. Нужна фону, когда выделение пустое. */
  pageId?: string;
};
