"use client";

/** Иконка стилей в заголовке «Заливка». Зрителю не показывается. */
import { useEffect, useRef, useState } from "react";
import { Grid2x2 } from "lucide-react";
import { bindPatch, fillStyleMenu, libraryFromDoc, newStyleId, primarySolid, writeLibrary } from "@/lib/canvas-design/layout-system/styles";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

export function FillStyleButton({ node, api }: { node: NodeData; api: LayoutApi }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (api.readOnly) return null;
  const lib = libraryFromDoc(api.doc);
  const colorStyleId = typeof node.colorStyleId === "string" ? node.colorStyleId : undefined;
  const menu = fillStyleMenu(lib.styles, colorStyleId);
  const apply = (id: string) => {
    api.onPatchMany({ [node.id]: bindPatch(node, { colorStyleId: id }) });
    writeLibrary(api.doc, lib);
    setOpen(false);
  };
  const create = () => {
    const style = { id: newStyleId(), name: "Цвет", kind: "color" as const, paint: { type: "solid" as const, color: primarySolid(node) } };
    api.onPatchMany({ [node.id]: bindPatch(node, { colorStyleId: style.id }) });
    writeLibrary(api.doc, { ...lib, styles: [...lib.styles, style] });
    setOpen(false);
  };
  return (
    <div className="cv-panel-icons" ref={root}>
      <button
        type="button"
        className="cv-icon-btn"
        data-on={colorStyleId ? "1" : "0"}
        title={menu.linked ? `Стиль: ${menu.linked.name}` : "Стили заливки"}
        aria-label="Стили заливки"
        aria-expanded={open}
        data-testid="fill-style-btn"
        onClick={() => setOpen((v) => !v)}
      >
        <Grid2x2 className="h-3.5 w-3.5" />
      </button>
      {open ? (
        <div className="cv-panel-more cv-fill-style-menu" role="menu" data-testid="fill-style-menu">
          {menu.list.map((s) => (
            <button key={s.id} type="button" className={`vd-canvas-btn${s.id === colorStyleId ? " vd-canvas-btn-on" : ""}`} role="menuitem" data-testid={`fill-style-apply-${s.id}`} onClick={() => apply(s.id)}>
              {s.name}
            </button>
          ))}
          <button type="button" className="vd-canvas-btn" role="menuitem" data-testid="fill-style-create" onClick={create}>
            Создать стиль
          </button>
          {colorStyleId ? (
            <button
              type="button"
              className="vd-canvas-btn"
              role="menuitem"
              data-testid="fill-style-unlink"
              onClick={() => {
                api.onPatchMany({ [node.id]: bindPatch(node, { colorStyleId: undefined }) });
                setOpen(false);
              }}
            >
              Отвязать
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
