"use client";

import { useState } from "react";
import { appendIndexes, commitInsert, insertAnchor, type PluginContext } from "@/lib/canvas-design/plugins/api";
import {
  harmony,
  normalizeHex,
  parsePaletteSets,
  quantizePalette,
  rememberSet,
  selectedImage,
  selectionColor,
  swatchNodes,
  type HarmonyKind,
  type PaletteSet,
} from "@/lib/canvas-design/plugins/palette";

const STORE_KEY = "vd-canvas-palette-sets";

const KINDS: { id: HarmonyKind; label: string }[] = [
  { id: "analog", label: "Аналог" },
  { id: "complement", label: "Комплемент" },
  { id: "triad", label: "Триада" },
  { id: "mono", label: "Монохром" },
];

function readSets(): PaletteSet[] {
  try {
    return parsePaletteSets(localStorage.getItem(STORE_KEY));
  } catch {
    return [];
  }
}

function writeSets(list: PaletteSet[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    /* приватный режим */
  }
}

async function colorsFromImage(url: string): Promise<string[]> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = Math.max(1, Math.min(64, img.naturalWidth || 1));
  const h = Math.max(1, Math.min(64, img.naturalHeight || 1));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(img, 0, 0, w, h);
  return quantizePalette(ctx.getImageData(0, 0, w, h).data, 5);
}

export function PalettePanel({ host }: { host: PluginContext }) {
  const fromSel = selectionColor(host.ix, host.selected) ?? "#336699";
  const [draft, setDraft] = useState<string | null>(null);
  const [kind, setKind] = useState<HarmonyKind>("analog");
  const [imageColors, setImageColors] = useState<string[] | null>(null);
  const [sets, setSets] = useState<PaletteSet[]>(() => readSets());
  const [name, setName] = useState("Набор");
  const [busy, setBusy] = useState(false);
  const hex = draft ?? fromSel;
  const valid = normalizeHex(hex);
  const colors = imageColors ?? (valid ? harmony(valid, kind) : []);
  const image = selectedImage(host.ix, host.selected);

  const insert = (list: string[]) => {
    const ready = list.map((c) => normalizeHex(c)).filter((c): c is string => Boolean(c));
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    if (!ready.length) {
      host.say("Нет цветов для вставки");
      return;
    }
    const origin = insertAnchor(host.ix, host.selected, host.pageId);
    const indexes = appendIndexes(host.doc, host.pageId, ready.length);
    const nodes = swatchNodes(ready, host.pageId, origin, indexes);
    commitInsert(host.doc, nodes, host.stopUndo);
    host.setSelected(nodes.map((n) => n.id));
    host.say(`Вставлено образцов: ${nodes.length}`);
  };

  const takeImage = async () => {
    if (!image) {
      host.say("Выделите картинку");
      return;
    }
    setBusy(true);
    try {
      const next = await colorsFromImage(`/api/canvas/${host.canvasId}/assets/${encodeURIComponent(image.assetId)}`);
      if (!next.length) {
        host.say("В картинке нет непрозрачных пикселей");
        return;
      }
      setImageColors(next);
      host.say(`Цветов с картинки: ${next.length}`);
    } catch {
      host.say("Картинку не прочитать");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!colors.length) {
      host.say("Нечего сохранять");
      return;
    }
    const next = rememberSet(sets, { name, colors });
    setSets(next);
    writeSets(next);
    host.say("Набор сохранён в этом браузере");
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
        <span className="h-6 w-6 shrink-0 rounded-sm border border-[var(--cv-border)]" style={{ background: valid ?? "#ccc" }} />
        <input
          type="text"
          value={hex}
          aria-label="Цвет палитры"
          onChange={(e) => {
            setDraft(e.target.value);
            setImageColors(null);
          }}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        {KINDS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`vd-canvas-btn ${!imageColors && kind === opt.id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={!imageColors && kind === opt.id}
            onClick={() => {
              setKind(opt.id);
              setImageColors(null);
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {valid == null ? <p className="cv-muted text-[length:var(--cv-fs-11)]">Цвет не разобран</p> : null}
      <div className="flex flex-wrap gap-1">
        {colors.map((c, i) => (
          <button
            key={`${c}-${i}`}
            type="button"
            className="h-8 w-8 rounded-sm border border-[var(--cv-border)]"
            style={{ background: c }}
            title={c}
            onClick={() => {
              setDraft(c);
              setImageColors(null);
            }}
          />
        ))}
      </div>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-palette-insert" onClick={() => insert(colors)}>
        Вставить образцы
      </button>
      <button type="button" className="vd-canvas-btn" disabled={!image || busy} onClick={() => void takeImage()}>
        {busy ? "Снимаю…" : "С картинки"}
      </button>
      <div className="flex gap-1">
        <input type="text" value={name} aria-label="Имя набора" onChange={(e) => setName(e.target.value)} />
        <button type="button" className="vd-canvas-btn" onClick={save}>
          Сохранить
        </button>
      </div>
      {sets.map((set) => (
        <div key={set.colors.join(",")} className="flex items-center gap-1">
          <button type="button" className="vd-canvas-btn min-w-0 flex-1" onClick={() => insert(set.colors)}>
            <span className="truncate">{set.name}</span>
          </button>
          <button
            type="button"
            className="vd-canvas-btn"
            onClick={() => {
              const next = sets.filter((item) => item.colors.join(",") !== set.colors.join(","));
              setSets(next);
              writeSets(next);
            }}
          >
            Убрать
          </button>
        </div>
      ))}
    </div>
  );
}
