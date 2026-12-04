"use client";

import { useEffect, useRef, useState } from "react";
import { Baseline, CaseSensitive, Cloud, Contrast, Eraser, Image, Layers, LayoutGrid, LayoutTemplate, Palette, Puzzle, Search, Shapes, Smartphone, Spline, Type, type LucideIcon } from "lucide-react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { ConnectorFollow } from "./autoflow/Follow";
import { PLUGINS } from "./registry";
import { registerResource } from "@/lib/canvas-design/view-proto/resources-panel";
import { registerAction } from "@/lib/canvas-design/view-proto/actions-search";
import { registerMenuAction } from "@/lib/canvas-design/layers-vector/menu";
import { pluginActions, pluginResources } from "@/lib/canvas-design/plugins/commands";

const RECENT_KEY = "vd-canvas-plugins-recent";
const ICONS: Record<string, LucideIcon> = {
  shapes: Shapes,
  puzzle: Puzzle,
  type: Type,
  contrast: Contrast,
  palette: Palette,
  spline: Spline,
  case: CaseSensitive,
  layers: Layers,
  search: Search,
  baseline: Baseline,
  cloud: Cloud,
  smartphone: Smartphone,
  eraser: Eraser,
  image: Image,
  layout: LayoutGrid,
  template: LayoutTemplate, // волна 5, п.52
};

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((id): id is string => typeof id === "string" && PLUGINS.some((p) => p.id === id)).slice(0, 5);
  } catch {
    return [];
  }
}

/** bare — без своей кнопки в доке: вход через «Ресурсы» C (Shift+I), панель и ConnectorFollow остаются. */
export function PluginsDock({ bare, ...host }: PluginContext & { bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const root = useRef<HTMLDivElement | null>(null);

  const toggle = () => {
    setRecent(readRecent());
    setOpen((v) => !v);
  };


  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (activeId) setActiveId(null);
      else setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, activeId]);

  const remember = (id: string) => {
    setRecent((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 5);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* приватный режим */
      }
      return next;
    });
  };

  const openPlugin = (id: string) => {
    const plugin = PLUGINS.find((p) => p.id === id);
    if (!plugin) return;
    remember(id);
    if (plugin.run && !plugin.Panel) {
      plugin.run(host);
      setOpen(false);
      return;
    }
    setActiveId(id);
  };

  // [grok-D+C] begin — Shift+I открывает «Ресурсы» C; плагины D — на вкладке «Плагины», запуск идёт сюда
  const openRef = useRef(openPlugin);
  useEffect(() => {
    openRef.current = openPlugin;
  });
  useEffect(() => {
    const go = (id: string) => {
      setRecent(readRecent());
      setOpen(true);
      openRef.current(id);
    };
    // QA: плагины — в «Ресурсах» (Shift+I), в палитре Ctrl+K (группа «Плагины») и в правом меню «Плагины ›»
    const offs = [
      ...pluginResources(go).map((item) => registerResource(item)),
      ...pluginActions(go).map((item) => registerAction(item)),
      ...PLUGINS.map((p) => registerMenuAction(`plugin:${p.id}`, () => go(p.id), p.name)),
    ];
    return () => offs.forEach((off) => off());
  }, []);
  // [grok-D+C] end

  const query = q.trim().toLowerCase();
  const list = PLUGINS.filter((p) => !query || `${p.name} ${p.blurb} ${p.keywords ?? ""}`.toLowerCase().includes(query));
  const active = PLUGINS.find((p) => p.id === activeId) ?? null;
  const ActivePanel = active?.Panel;

  return (
    <div ref={root} className="contents">
      <ConnectorFollow doc={host.doc} ix={host.ix} />
      {bare ? null : (
      <button
        type="button"
        className={`cv-icon-btn cv-has-tip ${open ? "is-on" : ""}`}
        aria-label="Плагины"
        aria-pressed={open}
        data-testid="plugins-btn"
        onClick={toggle}
      >
        <Puzzle />
        <span className="cv-tip" role="tooltip">
          Плагины
          <span className="cv-kbd">Shift+I</span>
        </span>
      </button>
      )}
      {open ? (
        <div className="cv-plugins" role="dialog" aria-label="Плагины" data-testid="plugins-panel">
          <div className="cv-plugins-head">
            {active ? (
              <button type="button" className="cv-btn cv-btn-ghost cv-btn-sm" onClick={() => setActiveId(null)}>
                Назад
              </button>
            ) : (
              <span className="font-semibold">Плагины</span>
            )}
            <span className="min-w-0 flex-1 truncate font-semibold">{active ? active.name : ""}</span>
            <button type="button" className="cv-btn cv-btn-ghost cv-btn-sm" onClick={() => setOpen(false)} aria-label="Закрыть плагины">
              Закрыть
            </button>
          </div>
          <div className="cv-plugins-body">
            {ActivePanel ? (
              <ActivePanel host={host} />
            ) : (
              <>
                <input
                  type="text"
                  value={q}
                  placeholder="Поиск плагина"
                  aria-label="Поиск плагина"
                  data-testid="plugins-search"
                  onChange={(e) => setQ(e.target.value)}
                />
                {recent.length > 0 && !query ? (
                  <div className="mt-2">
                    <p className="cv-muted mb-1 text-[length:var(--cv-fs-11)]">Недавние</p>
                    <div className="flex flex-wrap gap-1">
                      {recent.map((id) => {
                        const p = PLUGINS.find((x) => x.id === id);
                        if (!p) return null;
                        return (
                          <button key={id} type="button" className="vd-canvas-btn" onClick={() => openPlugin(id)}>
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                <div className="mt-2 flex flex-col" role="list">
                  {list.map((p) => {
                    const Icon = ICONS[p.icon] ?? Puzzle;
                    return (
                      <button key={p.id} type="button" className="cv-plugins-item" data-testid={`plugin-open-${p.id}`} onClick={() => openPlugin(p.id)}>
                        <Icon className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="min-w-0">
                          <span className="block font-medium">{p.name}</span>
                          <span className="cv-muted block truncate text-[length:var(--cv-fs-11)]">{p.blurb}</span>
                        </span>
                      </button>
                    );
                  })}
                  {list.length === 0 ? <p className="cv-muted px-2 py-3 text-[length:var(--cv-fs-12)]">Ничего не найдено</p> : null}
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
