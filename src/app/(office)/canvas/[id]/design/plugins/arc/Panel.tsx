"use client";

import { useState } from "react";
import { insertAnchor, type PluginContext } from "@/lib/canvas-design/plugins/api";
import {
  arcChars,
  arcSeedFromSelection,
  insertArc,
  normalizeArcParams,
  updateArc,
  type ArcDirection,
  type ArcParams,
} from "@/lib/canvas-design/plugins/arc";

const DIRS: { id: ArcDirection; label: string }[] = [
  { id: "cw", label: "По часовой" },
  { id: "ccw", label: "Против часовой" },
];

function measureChars(chars: string[], params: ArcParams): number[] {
  if (typeof document === "undefined") return [];
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.font = `${params.fontWeight} ${params.fontSize}px ${JSON.stringify(params.fontFamily)}`;
  return chars.map((ch) => ctx.measureText(ch).width);
}

export function ArcPanel({ host }: { host: PluginContext }) {
  const seed = arcSeedFromSelection(host.ix, host.selected);
  const [boundId, setBoundId] = useState<string | null>(seed.groupId);
  const [text, setText] = useState(seed.params.text);
  const [radius, setRadius] = useState(String(seed.params.radius));
  const [angle, setAngle] = useState(String(seed.params.angle));
  const [fontSize, setFontSize] = useState(String(seed.params.fontSize));
  const [direction, setDirection] = useState<ArcDirection>(seed.params.direction);
  const [family, setFamily] = useState(seed.params.fontFamily);
  const [weight, setWeight] = useState(seed.params.fontWeight);
  const [color, setColor] = useState(seed.params.color);

  if (seed.groupId && seed.groupId !== boundId) {
    setBoundId(seed.groupId);
    setText(seed.params.text);
    setRadius(String(seed.params.radius));
    setAngle(String(seed.params.angle));
    setFontSize(String(seed.params.fontSize));
    setDirection(seed.params.direction);
    setFamily(seed.params.fontFamily);
    setWeight(seed.params.fontWeight);
    setColor(seed.params.color);
  }

  const apply = () => {
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    const params = normalizeArcParams({
      text,
      radius: Number(radius),
      angle: Number(angle),
      direction,
      fontSize: Number(fontSize),
      fontFamily: seed.groupId ? family : seed.params.fontFamily,
      fontWeight: seed.groupId ? weight : seed.params.fontWeight,
      color: seed.groupId ? color : seed.params.color,
    });
    if (!Array.from(params.text).length) {
      host.say("Введите текст");
      return;
    }
    const widths = measureChars(arcChars(params.text), params);
    if (seed.groupId && host.ix.byId[seed.groupId]) {
      updateArc(host.doc, seed.groupId, params, widths, host.stopUndo);
      host.setSelected([seed.groupId]);
      host.say("Дуга обновлена");
      return;
    }
    const origin = insertAnchor(host.ix, host.selected, host.pageId);
    const id = insertArc(host.doc, host.pageId, origin, params, widths, host.stopUndo);
    if (!id) {
      host.say("Не удалось поставить текст");
      return;
    }
    setBoundId(id);
    host.setSelected([id]);
    host.say("Текст поставлен по дуге");
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Буквы — отдельные слои. По часовой дуга сверху, против часовой — снизу.</p>
      <input type="text" value={text} aria-label="Текст на дуге" onChange={(e) => setText(e.target.value)} />
      <input type="number" value={radius} min={8} max={4000} step={1} aria-label="Радиус" onChange={(e) => setRadius(e.target.value)} />
      <input type="number" value={angle} min={1} max={360} step={1} aria-label="Угол дуги" onChange={(e) => setAngle(e.target.value)} />
      <input type="number" value={fontSize} min={1} max={512} step={1} aria-label="Кегль" onChange={(e) => setFontSize(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        {DIRS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`vd-canvas-btn ${direction === opt.id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={direction === opt.id}
            onClick={() => setDirection(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-arc-apply" onClick={apply}>
        {seed.groupId ? "Обновить дугу" : "Поставить на дугу"}
      </button>
    </div>
  );
}
