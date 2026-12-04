"use client";

/** Замок пропорций у ширины и высоты. Зрителю и группе кнопка не показывается. */
import { Link, Unlink } from "lucide-react";
import { sizeWithLock } from "@/lib/canvas-design/layout-system/ratio";
import type { NodeData } from "@/lib/canvas-ydoc";
import { NumInput } from "./NumInput";

export function SizeLock({ n, disabled, onPatch }: { n: NodeData; disabled?: boolean; onPatch: (patch: Partial<NodeData>) => void }) {
  const locked = n.lockRatio === true;
  const setAxis = (axis: "w" | "h", value: number) => onPatch(sizeWithLock(n.w, n.h, axis, value, locked));
  return (
    <div className="col-span-2 flex items-center gap-1" data-testid="size-lock">
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1">
        <NumInput label="W" testId="insp-w" value={n.w} min={1} disabled={disabled} onChange={(v) => setAxis("w", v)} />
        <NumInput label="H" testId="insp-h" value={n.h} min={0} disabled={disabled} onChange={(v) => setAxis("h", v)} />
      </div>
      {disabled ? null : (
        <button
          type="button"
          className={`vd-canvas-btn cv-align-btn shrink-0${locked ? " vd-canvas-btn-on" : ""}`}
          title={locked ? "Пропорции связаны" : "Связать пропорции W и H"}
          aria-label={locked ? "Пропорции связаны" : "Связать пропорции"}
          aria-pressed={locked}
          data-testid="size-lock-btn"
          onClick={() => onPatch({ lockRatio: !locked })}
        >
          {locked ? <Link className="h-3.5 w-3.5" /> : <Unlink className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  );
}
