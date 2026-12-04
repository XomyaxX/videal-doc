/** Хоткеи потока B. Вызывается из обработчика keydown, не из рендера. */
import { ALIGN_HOTKEYS, alignNodes } from "@/lib/canvas-design/layout-system/align";
import { toggleAutoLayout } from "@/lib/canvas-design/layout-system/auto-doc";
import { createComponent, detachInstance } from "@/lib/canvas-design/layout-system/components";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

export function layoutHotkey(e: KeyboardEvent, api: LayoutApi & { ids: string[] }): boolean {
  if (api.readOnly) return false;
  const mod = e.ctrlKey || e.metaKey;
  if (!mod && !e.altKey && e.shiftKey && e.code === "KeyA") {
    e.preventDefault();
    const res = toggleAutoLayout(api.doc, api.ids);
    if ("error" in res) api.say(res.error);
    else api.setSelected(res.selected);
    return true;
  }
  if (mod && e.altKey && !e.shiftKey && (e.code === "KeyK" || e.code === "KeyB")) {
    e.preventDefault();
    const res = e.code === "KeyK" ? createComponent(api.doc, api.ids) : detachInstance(api.doc, api.ids[0] ?? "");
    if ("error" in res) api.say(res.error);
    else api.setSelected(res.selected);
    return true;
  }
  if (mod || e.shiftKey || !e.altKey) return false;
  const mode = ALIGN_HOTKEYS[e.code];
  if (!mode) return false;
  e.preventDefault();
  const nodes = api.ids.map((id) => api.ix.byId[id]).filter((n): n is NodeData => Boolean(n));
  const parentId = nodes[0]?.parentId;
  const parent = parentId ? api.ix.byId[parentId] : null;
  const result = alignNodes(nodes, parent ?? null, mode);
  if ("error" in result) api.say(result.error);
  else if (Object.keys(result.patches).length) api.onPatchMany(result.patches);
  return true;
}
