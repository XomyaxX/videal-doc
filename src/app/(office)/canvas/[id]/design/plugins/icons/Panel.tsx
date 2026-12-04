"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { defaultNode, type NodeData } from "@/lib/canvas-ydoc";
import { appendIndexes, commitInsert, freshIndex, insertAnchor, type PluginContext } from "@/lib/canvas-design/plugins/api";
import type { IconSetFile } from "@/lib/canvas-design/plugins/icon-catalog";
import { iconBodyToModel, searchIconNames } from "@/lib/canvas-design/plugins/icons";
import { ICON_SETS, emptySetReason, iconBody, iconViewBox, listIconNames, loadIconCatalog, type IconSetId } from "./load";

const POPULAR = ["home", "house", "user", "search", "settings", "heart", "star", "image", "mail", "phone", "calendar", "check", "plus"];

function hex6(v: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
  return m ? `#${m[1].toLowerCase()}` : "#111111";
}

function Swatch({ body, color }: { body: string; color: string }) {
  const html = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24">${body}</svg>`;
  return <span style={{ color }} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function IconsPanel({ host }: { host: PluginContext }) {
  const [setId, setSetId] = useState<IconSetId>("lucide");
  const [pack, setPack] = useState<IconSetFile | null>(null);
  const [loadedId, setLoadedId] = useState<IconSetId | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [color, setColor] = useState("#111111");
  const [size, setSize] = useState(48);
  const shift = useRef(0);

  const gap = emptySetReason(setId);
  const loading = !gap && loadedId !== setId;
  const shownErr = gap || (loadedId === setId ? err : "");
  const shownPack = loadedId === setId ? pack : null;

  useEffect(() => {
    if (emptySetReason(setId)) return;
    let dead = false;
    loadIconCatalog(setId).then(
      (data) => {
        if (dead) return;
        setPack(data);
        setLoadedId(setId);
        setErr(data ? "" : "Набор пуст");
      },
      (e: Error) => {
        if (dead) return;
        setPack(null);
        setLoadedId(setId);
        setErr(e.message || "Набор не открылся");
      },
    );
    return () => {
      dead = true;
    };
  }, [setId]);

  const names = useMemo(() => (shownPack ? listIconNames(shownPack) : []), [shownPack]);
  const found = useMemo(() => {
    if (!q.trim()) {
      const popular = POPULAR.filter((n) => names.includes(n));
      return (popular.length ? popular : names.slice(0, 48)).slice(0, 48);
    }
    return searchIconNames(names, q, 72);
  }, [names, q]);

  const insert = (name: string) => {
    if (!host.pageId || !shownPack) {
      host.say(host.pageId ? "Набор ещё не открыт" : "Страница ещё не открыта");
      return;
    }
    const body = iconBody(shownPack, name);
    if (!body) {
      host.say(`Нет иконки «${name}»`);
      return;
    }
    const model = iconBodyToModel(body);
    if (!model.d) {
      host.say(`У «${name}» нет контура`);
      return;
    }
    const side = Math.max(8, Math.min(512, Math.round(size) || 48));
    const anchor = insertAnchor(freshIndex(host.doc), host.selected, host.pageId);
    const step = shift.current;
    shift.current = (shift.current + 16) % 160;
    const [index] = appendIndexes(host.doc, host.pageId, 1);
    const box = iconViewBox(shownPack);
    const node = defaultNode("vector", {
      parentId: host.pageId,
      index,
      name: `Иконка ${name}`.slice(0, 80),
      x: anchor.x + step,
      y: anchor.y + step,
      w: side,
      h: side,
      path: model.d,
      iconBox: box,
      fillRule: model.fillRule,
      fills: model.mode === "fill" ? [{ type: "solid", color: hex6(color) }] : [],
      strokes:
        model.mode === "stroke"
          ? [{ color: hex6(color), width: model.strokeWidth, align: "center", cap: "round", join: "round" }]
          : [],
    }) as NodeData;
    commitInsert(host.doc, [node], host.stopUndo);
    host.setSelected([node.id]);
    host.say(`Вставлена иконка «${name}»`);
  };

  return (
    <div data-testid="plugin-icons">
      <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Набор иконок">
        {ICON_SETS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={setId === s.id}
            className={`cv-btn cv-btn-ghost cv-btn-sm ${setId === s.id ? "vd-canvas-btn-on" : ""}`}
            onClick={() => setSetId(s.id)}
          >
            {s.name}
          </button>
        ))}
      </div>
      <input
        type="text"
        value={q}
        placeholder="Имя на английском: home, arrow"
        aria-label="Поиск иконки"
        data-testid="plugin-icons-search"
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="mt-2 flex items-center gap-2">
        <label className="flex items-center gap-1 text-[length:var(--cv-fs-12)]">
          Цвет
          <input type="color" value={hex6(color)} aria-label="Цвет иконки" onChange={(e) => setColor(e.target.value)} />
        </label>
        <label className="flex items-center gap-1 text-[length:var(--cv-fs-12)]">
          Размер
          <input
            type="number"
            min={8}
            max={512}
            value={size}
            aria-label="Размер иконки"
            className="w-16"
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
      </div>
      {loading ? <p className="cv-muted mt-3 text-[length:var(--cv-fs-12)]">Загружаю набор…</p> : null}
      {shownErr ? <p className="cv-muted mt-3 text-[length:var(--cv-fs-12)]">{shownErr}</p> : null}
      {!loading && !shownErr && found.length === 0 ? (
        <p className="cv-muted mt-3 text-[length:var(--cv-fs-12)]">Ничего не найдено</p>
      ) : null}
      {shownPack && found.length > 0 ? (
        <div className="cv-plugins-grid mt-2" data-testid="plugin-icons-grid">
          {found.map((name) => {
            const body = iconBody(shownPack, name);
            if (!body) return null;
            return (
              <button key={name} type="button" title={name} aria-label={`Вставить ${name}`} onClick={() => insert(name)}>
                <Swatch body={body} color={hex6(color)} />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
