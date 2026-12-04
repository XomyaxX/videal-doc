"use client";

/** Constraints: схема привязки к краям родителя-фрейма. */
import { readConstraints, type ConstraintH, type ConstraintV } from "@/lib/canvas-design/layout-system/constraints";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

const H_OPTS: { v: ConstraintH; label: string }[] = [
  { v: "left", label: "Слева" },
  { v: "right", label: "Справа" },
  { v: "left-right", label: "Слева и справа" },
  { v: "center", label: "По центру" },
  { v: "scale", label: "Масштаб" },
];
const V_OPTS: { v: ConstraintV; label: string }[] = [
  { v: "top", label: "Сверху" },
  { v: "bottom", label: "Снизу" },
  { v: "top-bottom", label: "Сверху и снизу" },
  { v: "center", label: "По центру" },
  { v: "scale", label: "Масштаб" },
];

function clickH(side: "left" | "right", cur: ConstraintH): ConstraintH {
  if (cur === "scale") return side === "left" ? "left" : "right";
  const left = cur === "left" || cur === "left-right";
  const right = cur === "right" || cur === "left-right";
  const nextL = side === "left" ? !left : left;
  const nextR = side === "right" ? !right : right;
  if (nextL && nextR) return "left-right";
  if (nextL) return "left";
  if (nextR) return "right";
  return "center";
}

function clickV(side: "top" | "bottom", cur: ConstraintV): ConstraintV {
  if (cur === "scale") return side === "top" ? "top" : "bottom";
  const top = cur === "top" || cur === "top-bottom";
  const bottom = cur === "bottom" || cur === "top-bottom";
  const nextT = side === "top" ? !top : top;
  const nextB = side === "bottom" ? !bottom : bottom;
  if (nextT && nextB) return "top-bottom";
  if (nextT) return "top";
  if (nextB) return "bottom";
  return "center";
}

export function ConstraintsSection({ nodes, api }: { nodes: NodeData[]; api: LayoutApi }) {
  const list = nodes.filter((n) => n.type !== "page");
  if (api.readOnly || !list.length) return null;
  const hs = list.map((n) => readConstraints(n.constraints).h);
  const vs = list.map((n) => readConstraints(n.constraints).v);
  const h = hs.every((v) => v === hs[0]) ? hs[0] : null;
  const v = vs.every((item) => item === vs[0]) ? vs[0] : null;
  const write = (patch: { h?: ConstraintH; v?: ConstraintV }) => {
    const patches: Record<string, Partial<NodeData>> = {};
    for (const n of list) {
      const cur = readConstraints(n.constraints);
      patches[n.id] = { constraints: { h: patch.h ?? cur.h, v: patch.v ?? cur.v } };
    }
    api.onPatchMany(patches);
  };
  const pin = (on: boolean) => (on ? "1" : "0");
  return (
    <div className="cv-sec" data-testid="inspector-constraints">
      <div className="cv-sec-h">
        <span>Привязка</span>
      </div>
      <div className="cv-constraint" role="group" aria-label="Схема привязки к рамке">
        <span />
        <button type="button" className="cv-constraint-pin" data-on={pin(v === "top" || v === "top-bottom")} data-testid="constraint-top" aria-label="Сверху" title="Сверху" onClick={() => write({ v: v ? clickV("top", v) : "top" })} />
        <span />
        <button type="button" className="cv-constraint-pin" data-on={pin(h === "left" || h === "left-right")} data-testid="constraint-left" aria-label="Слева" title="Слева" onClick={() => write({ h: h ? clickH("left", h) : "left" })} />
        <div className={`cv-constraint-box ${h === "scale" || v === "scale" ? "is-scale" : ""}`} aria-hidden />
        <button type="button" className="cv-constraint-pin" data-on={pin(h === "right" || h === "left-right")} data-testid="constraint-right" aria-label="Справа" title="Справа" onClick={() => write({ h: h ? clickH("right", h) : "right" })} />
        <span />
        <button type="button" className="cv-constraint-pin" data-on={pin(v === "bottom" || v === "top-bottom")} data-testid="constraint-bottom" aria-label="Снизу" title="Снизу" onClick={() => write({ v: v ? clickV("bottom", v) : "bottom" })} />
        <span />
      </div>
      <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
        По горизонтали
        <select aria-label="Привязка по горизонтали" data-testid="constraint-h" className="rounded border border-line px-1 py-0.5" value={h ?? ""} onChange={(e) => { const value = e.target.value as ConstraintH; if (H_OPTS.some((o) => o.v === value)) write({ h: value }); }}>
          {h === null ? <option value="">Смешанно</option> : null}
          {H_OPTS.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)]">
        По вертикали
        <select aria-label="Привязка по вертикали" data-testid="constraint-v" className="rounded border border-line px-1 py-0.5" value={v ?? ""} onChange={(e) => { const value = e.target.value as ConstraintV; if (V_OPTS.some((o) => o.v === value)) write({ v: value }); }}>
          {v === null ? <option value="">Смешанно</option> : null}
          {V_OPTS.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-[length:var(--cv-fs-11)] text-muted">При изменении размера рамки. В авто-раскладке не действует.</p>
    </div>
  );
}
