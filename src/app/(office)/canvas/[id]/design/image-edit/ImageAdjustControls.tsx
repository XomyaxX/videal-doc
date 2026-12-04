"use client";

import { useEffect, useRef, useState } from "react";
import type { NodeData } from "@/lib/canvas-ydoc";
import { FIGMA_ADJUST_ZERO, figmaAdjustIsZero, figmaAdjustPatch, readFigmaAdjust, type FigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";
import { setAdjustLive } from "./adjust-live";

const ROWS: { key: keyof FigmaAdjust; label: string; title: string }[] = [
  { key: "exposure", label: "Экспозиция", title: "Экспозиция. 50 — в два раза светлее" },
  { key: "contrast", label: "Контраст", title: "Контраст вокруг середины" },
  { key: "saturation", label: "Насыщенность", title: "Насыщенность. −100 — серый" },
  { key: "temperature", label: "Температура", title: "Температура. Плюс — теплее" },
  { key: "tint", label: "Оттенок", title: "Tint. Плюс — пурпур, минус — зелёный" },
  { key: "highlights", label: "Света", title: "Света. Плюс осветляет яркие места" },
  { key: "shadows", label: "Тени", title: "Тени. Плюс осветляет тёмные места" },
];

/** Семь ползунков Figma. У зрителя они выключены. Отпускание — один шаг undo. */
export function ImageAdjustControls({
  node,
  readOnly,
  onPatch,
  liveId,
  source,
}: {
  node: NodeData;
  readOnly: boolean;
  onPatch: (patch: Partial<NodeData>) => void;
  /** Ключ черновика. Если задан — правка заливки, а не поле узла. */
  liveId?: string;
  source?: unknown;
}) {
  const forFill = liveId !== undefined;
  const saved = readFigmaAdjust(forFill ? source : node.adjustments);
  const [draft, setDraft] = useState<FigmaAdjust | null>(null);
  const shown = draft ?? saved;
  const draftRef = useRef<FigmaAdjust | null>(null);
  const liveKey = liveId ?? node.id;

  useEffect(() => () => setAdjustLive(null, null), []);

  if (!forFill && node.type !== "image") return null;

  const change = (key: keyof FigmaAdjust, value: number) => {
    if (readOnly) return;
    const next = { ...(draftRef.current ?? shown), [key]: value };
    draftRef.current = next;
    setDraft(next);
    setAdjustLive(liveKey, next);
  };

  const commit = () => {
    const next = draftRef.current;
    if (readOnly || !next) return;
    draftRef.current = null;
    setAdjustLive(null, null);
    setDraft(null);
    onPatch(figmaAdjustPatch(next));
  };

  return (
    <div className="mt-1.5 flex flex-col gap-1" data-testid="image-adjust">
      {ROWS.map((row) => (
        <label key={row.key} className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
          <span className="w-[6.5rem] shrink-0">{row.label}</span>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={shown[row.key]}
            disabled={readOnly}
            data-testid={`image-adjust-${row.key}`}
            aria-label={row.label}
            title={row.title}
            onChange={(e) => change(row.key, Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <span className="w-8 text-right">{Math.round(shown[row.key])}</span>
        </label>
      ))}
      {!readOnly && !figmaAdjustIsZero(shown) ? (
        <button
          type="button"
          className="vd-canvas-btn self-start"
          data-testid="image-adjust-reset"
          title="Убрать коррекцию инспектора. Файл не меняется"
          onClick={() => {
            draftRef.current = null;
            setAdjustLive(null, null);
            setDraft(null);
            onPatch(figmaAdjustPatch(FIGMA_ADJUST_ZERO));
          }}
        >
          Сбросить коррекцию
        </button>
      ) : null}
    </div>
  );
}
