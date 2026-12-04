"use client";

import { useState } from "react";
import { insertAnchor, type PluginContext } from "@/lib/canvas-design/plugins/api";
import { blobParamsFromNode, insertBlob, normalizeBlobParams, selectedBlob, updateBlob, type BlobParams } from "@/lib/canvas-design/plugins/blob";

function asText(params: BlobParams) {
  return {
    seed: String(params.seed),
    complexity: String(params.complexity),
    contrast: String(Math.round(params.contrast * 100)),
    size: String(params.size),
    color: params.color,
  };
}

export function BlobPanel({ host }: { host: PluginContext }) {
  const current = selectedBlob(host.ix, host.selected);
  const stored = blobParamsFromNode(current ?? undefined) ?? normalizeBlobParams();
  const [boundId, setBoundId] = useState<string | null>(current?.id ?? null);
  const [seed, setSeed] = useState(String(stored.seed));
  const [complexity, setComplexity] = useState(String(stored.complexity));
  const [contrast, setContrast] = useState(String(Math.round(stored.contrast * 100)));
  const [size, setSize] = useState(String(stored.size));
  const [color, setColor] = useState(stored.color);

  if (current && current.id !== boundId) {
    const next = asText(blobParamsFromNode(current) ?? stored);
    setBoundId(current.id);
    setSeed(next.seed);
    setComplexity(next.complexity);
    setContrast(next.contrast);
    setSize(next.size);
    setColor(next.color);
  }

  const apply = () => {
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    const params = normalizeBlobParams({
      seed: Number(seed),
      complexity: Number(complexity),
      contrast: Number(contrast) / 100,
      size: Number(size),
      color,
    });
    const node = selectedBlob(host.ix, host.selected);
    if (node) {
      updateBlob(host.doc, node.id, params, host.stopUndo);
      host.setSelected([node.id]);
      host.say("Блоб обновлён");
      return;
    }
    const origin = insertAnchor(host.ix, host.selected, host.pageId);
    const id = insertBlob(host.doc, host.pageId, origin, params, host.stopUndo);
    setBoundId(id);
    host.setSelected([id]);
    host.say("Блоб вставлен");
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Одно зерно — одна и та же форма. Контраст 0 — ровный контур.</p>
      <input type="number" value={seed} min={0} max={1000000} step={1} aria-label="Зерно" onChange={(e) => setSeed(e.target.value)} />
      <input type="number" value={complexity} min={3} max={16} step={1} aria-label="Сложность" onChange={(e) => setComplexity(e.target.value)} />
      <input type="number" value={contrast} min={0} max={100} step={1} aria-label="Контраст" onChange={(e) => setContrast(e.target.value)} />
      <input type="number" value={size} min={16} max={800} step={1} aria-label="Размер" onChange={(e) => setSize(e.target.value)} />
      <input type="text" value={color} aria-label="Цвет заливки" onChange={(e) => setColor(e.target.value)} />
      <button type="button" className="vd-canvas-btn" data-testid="plugin-blob-apply" onClick={apply}>
        {current ? "Обновить блоб" : "Вставить блоб"}
      </button>
    </div>
  );
}
