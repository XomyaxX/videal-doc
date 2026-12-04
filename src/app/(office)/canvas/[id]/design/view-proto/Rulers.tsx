"use client";

/** Линейки сверху и слева. У редактора с полосы тянется направляющая, у зрителя клик проходит на холст. */
import type { PointerEvent as ReactPointerEvent } from "react";
import { Ruler } from "lucide-react";
import "./rulers.css";
import type { GuideAxis } from "@/lib/canvas-design/view-proto/guides";
import type { View } from "../geom";
import { RULER_PX, rulerHighlight, rulerTicks, type RulerSpan } from "@/lib/canvas-design/view-proto/rulers";

type Box = { x: number; y: number; w: number; h: number };

function Band({ span, axis }: { span: RulerSpan | null; axis: "x" | "y" }) {
  if (!span) return null;
  const style = axis === "x" ? { left: span.x, width: span.w } : { top: span.x, height: span.w };
  return <span className={`cv-ruler-sel cv-ruler-sel-${axis}`} style={style} data-testid={`ruler-sel-${axis}`} />;
}

export function Rulers({
  view,
  size,
  bounds,
  canEdit,
  onToggle,
  onPull,
}: {
  view: View;
  size: { w: number; h: number };
  bounds: Box | null;
  canEdit: boolean;
  onToggle: () => void;
  onPull: (axis: GuideAxis, e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const xs = rulerTicks(view.x, view.scale, size.w, RULER_PX);
  const ys = rulerTicks(view.y, view.scale, size.h, RULER_PX);
  const hx = bounds ? rulerHighlight(bounds.x, bounds.x + bounds.w, view.x, view.scale, size.w, RULER_PX) : null;
  const hy = bounds ? rulerHighlight(bounds.y, bounds.y + bounds.h, view.y, view.scale, size.h, RULER_PX) : null;
  return (
    <div className="cv-rulers" data-testid="rulers" aria-hidden={false}>
      <div
        className={canEdit ? "cv-ruler cv-ruler-x is-armed" : "cv-ruler cv-ruler-x"}
        data-testid="ruler-x"
        onPointerDown={canEdit ? (e) => { if (e.button === 0) onPull("y", e); } : undefined}
      >
        <Band span={hx} axis="x" />
        {xs.map((t) => (
          <span key={`x${t.world}`}>
            <i className={t.major ? "cv-tick is-major" : "cv-tick"} style={{ left: t.screen }} />
            {t.label ? (
              <span className="cv-tick-label" style={{ left: t.screen + 2 }}>
                {t.label}
              </span>
            ) : null}
          </span>
        ))}
      </div>
      <div
        className={canEdit ? "cv-ruler cv-ruler-y is-armed" : "cv-ruler cv-ruler-y"}
        data-testid="ruler-y"
        onPointerDown={canEdit ? (e) => { if (e.button === 0) onPull("x", e); } : undefined}
      >
        <Band span={hy} axis="y" />
        {ys.map((t) => (
          <span key={`y${t.world}`}>
            <i className={t.major ? "cv-tick is-major" : "cv-tick"} style={{ top: t.screen }} />
            {t.label ? (
              <span className="cv-tick-label cv-tick-label-y" style={{ top: t.screen }}>
                {t.label}
              </span>
            ) : null}
          </span>
        ))}
      </div>
      <button type="button" className="cv-ruler-corner cv-icon-btn cv-has-tip" aria-label="Скрыть линейки" title="Линейки (Shift+R)" data-testid="rulers-hide" onClick={onToggle}>
        <Ruler />
        <span className="cv-tip cv-tip-below">Линейки <span className="cv-kbd">Shift+R</span></span>
      </button>
    </div>
  );
}

export function RulerToggle({ onToggle }: { onToggle: () => void }) {
  return (
    <button type="button" className="cv-ruler-toggle cv-icon-btn cv-has-tip" aria-label="Линейки" title="Линейки (Shift+R)" data-testid="rulers-toggle" onClick={onToggle}>
      <Ruler />
      <span className="cv-tip cv-tip-below">Линейки <span className="cv-kbd">Shift+R</span></span>
    </button>
  );
}
