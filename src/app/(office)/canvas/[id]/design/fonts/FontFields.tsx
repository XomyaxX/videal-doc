"use client";

import { useState, useSyncExternalStore } from "react";
import { builtinCatalogVersion, builtinFamilies, loadBuiltinCatalog, subscribeBuiltinCatalog } from "@/lib/canvas-design/fonts/builtin";
import { bundledFamilies } from "@/lib/canvas-design/fonts/bundled";
import { matchFace } from "@/lib/canvas-design/fonts/faces";
import { buildPicker } from "@/lib/canvas-design/fonts/groups";
import { pushRecentFont, readRecentFonts, writeRecentFonts } from "@/lib/canvas-design/fonts/recent";
import { availableFaces } from "@/lib/canvas-design/fonts/resolve";
import { cssFamily } from "@/lib/canvas-design/fonts/css";
import type { TextStyle } from "@/lib/canvas-ydoc";
import { ensureFace, faceIsMissing, fontVersion, getOrgFonts, orgCanUpload, reloadOrgFonts, subscribeFonts } from "./fontStatus";
import { FontWarnIcon } from "./FontLayerMark";

type Props = {
  canvasId: string;
  family: string;
  weight: number;
  italic: boolean;
  disabled?: boolean;
  mixedFamily?: boolean;
  mixedWeight?: boolean;
  onChange: (patch: Partial<TextStyle>) => void;
};

export function FontFields({ canvasId, family, weight, italic, disabled, mixedFamily, mixedWeight, onChange }: Props) {
  const version = useSyncExternalStore(subscribeFonts, fontVersion, fontVersion);
  const catalogVersion = useSyncExternalStore(subscribeBuiltinCatalog, builtinCatalogVersion, () => 0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  void version;
  if (!catalogVersion) void loadBuiltinCatalog();
  const org = getOrgFonts();
  const faces = catalogVersion ? availableFaces(family, org) : [];
  const weights = [...new Set([...faces.map((f) => f.weight), weight])].sort((a, b) => a - b);
  const italicOk = faces.some((f) => f.weight === weight && f.style === "italic");
  const missing = faceIsMissing(family, weight, italic);
  const groups = buildPicker({
    recent,
    org: org.map((f) => ({ family: f.family, category: f.category })),
    builtin: catalogVersion ? builtinFamilies().map((f) => ({ family: f.family, category: f.category })) : [],
    bundled: bundledFamilies(),
    query,
  });

  const choose = (next: string) => {
    const list = availableFaces(next, getOrgFonts());
    const snapped = matchFace(list, weight, italic);
    const storage = typeof localStorage === "undefined" ? null : localStorage;
    const saved = pushRecentFont(readRecentFonts(storage), next);
    writeRecentFonts(storage, saved);
    setRecent(saved);
    onChange({
      fontFamily: next,
      fontWeight: snapped?.weight ?? 400,
      italic: snapped ? snapped.style === "italic" : false,
    });
    setOpen(false);
  };

  return (
    <div className="grid gap-1" onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="insp-font"
          aria-label="Шрифт"
          aria-expanded={open}
          disabled={disabled}
          title="Шрифт"
          className="vd-canvas-btn min-w-0 flex-1 truncate px-1 py-0.5 text-left text-[length:var(--cv-fs-12)]"
          style={{ fontFamily: `${cssFamily(family)}, "DejaVu Sans", sans-serif` }}
          onClick={() => {
            setOpen((v) => !v);
            if (typeof localStorage !== "undefined") setRecent(readRecentFonts(localStorage));
            void ensureFace(canvasId, family, weight, italic);
          }}
        >
          {mixedFamily ? "—" : family}
        </button>
        {missing ? <FontWarnIcon /> : null}
      </div>
      {open ? (
        <div className="grid max-h-64 gap-1 overflow-auto rounded border border-line p-1">
          <input
            aria-label="Поиск шрифта"
            placeholder="Поиск"
            className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
          {groups.length === 0 ? <p className="px-1 text-[length:var(--cv-fs-11)] text-muted">Ничего не найдено</p> : null}
          {groups.map((group) => (
            <div key={group.id}>
              <p className="px-1 text-[length:var(--cv-fs-11)] text-muted">{group.title}</p>
              {group.items.map((item) => {
                const deletable = group.id === "org" ? org.filter((f) => f.family === item.family && f.canDelete).map((f) => f.id) : [];
                return (
                  <div key={`${group.id}-${item.family}`} className="flex items-center gap-1">
                    <button
                      type="button"
                      className="vd-canvas-btn min-w-0 flex-1 truncate px-1 py-0.5 text-left text-[length:var(--cv-fs-12)]"
                      style={{ fontFamily: `${cssFamily(item.family)}, "DejaVu Sans", sans-serif` }}
                      onMouseEnter={() => void ensureFace(canvasId, item.family, 400, false)}
                      onClick={() => choose(item.family)}
                    >
                      {item.family}
                    </button>
                    {deletable.length && !disabled ? (
                      <button
                        type="button"
                        className="cv-icon-btn cv-icon-btn-sm"
                        title="Удалить шрифт"
                        aria-label={`Удалить шрифт ${item.family}`}
                        onClick={() => void removeFonts(canvasId, deletable, setErr)}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
          {orgCanUpload() && !disabled ? (
            <label className="vd-canvas-btn px-1 py-0.5 text-center text-[length:var(--cv-fs-11)]" title="Загрузить TTF, OTF, WOFF или WOFF2, до 15 МБ">
              {busy ? "Загрузка…" : "Загрузить шрифт"}
              <input
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                className="hidden"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setBusy(true);
                  setErr("");
                  const body = new FormData();
                  body.set("file", file);
                  void fetch(`/api/canvas/fonts?fileId=${encodeURIComponent(canvasId)}`, { method: "POST", body, credentials: "same-origin" })
                    .then(async (res) => {
                      const data = (await res.json().catch(() => ({}))) as { error?: string; font?: { family?: string } };
                      if (!res.ok) throw new Error(data.error || "Не удалось загрузить шрифт");
                      await reloadOrgFonts(canvasId);
                      if (data.font?.family) choose(data.font.family);
                    })
                    .catch((error: Error) => setErr(error.message))
                    .finally(() => setBusy(false));
                }}
              />
            </label>
          ) : null}
          {err ? <p className="px-1 text-[length:var(--cv-fs-11)] text-red-700">{err}</p> : null}
        </div>
      ) : null}
      <div className="flex items-center gap-1">
        <select
          data-testid="insp-weight"
          aria-label="Начертание"
          className="min-w-0 flex-1 rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
          value={mixedWeight ? "" : weight}
          disabled={disabled}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (!Number.isFinite(next) || !e.target.value) return;
            const hasItalic = faces.some((f) => f.weight === next && f.style === "italic");
            onChange({ fontWeight: next, italic: italic && hasItalic });
          }}
        >
          {mixedWeight ? <option value="">—</option> : null}
          {weights.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-0.5 text-[length:var(--cv-fs-11)]" title={italicOk ? "Курсив" : "Курсива этого веса нет"}>
          <input
            type="checkbox"
            checked={italic}
            disabled={disabled || !italicOk}
            onChange={(e) => onChange({ italic: e.target.checked })}
          />
          <i>I</i>
        </label>
      </div>
    </div>
  );
}

async function removeFonts(canvasId: string, ids: string[], setErr: (v: string) => void) {
  if (typeof window !== "undefined" && !window.confirm("Убрать шрифт из списка организации? Файл в хранилище останется.")) return;
  for (const id of ids) {
    const res = await fetch(`/api/canvas/fonts/${encodeURIComponent(id)}?fileId=${encodeURIComponent(canvasId)}`, { method: "DELETE", credentials: "same-origin" });
    if (!res.ok && res.status !== 204) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setErr(data.error || "Не удалось удалить шрифт");
      return;
    }
  }
  await reloadOrgFonts(canvasId);
}
