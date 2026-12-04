"use client";

import { loadBuiltinCatalog } from "@/lib/canvas-design/fonts/builtin";
import { planLoad } from "@/lib/canvas-design/fonts/resolve";
import { cssFamily } from "@/lib/canvas-design/fonts/css";
import { categoryFor } from "@/lib/canvas-design/fonts/resolve";
import { substituteFor } from "@/lib/canvas-design/fonts/fallback";
import type { OrgFontDto } from "@/lib/canvas-design/fonts/types";

type Entry = { state: "loading" } | { state: "ready"; family: string } | { state: "missing"; substitute: string };

let version = 0;
let orgFonts: OrgFontDto[] = [];
let canUpload = false;
const states = new Map<string, Entry>();
/** Какие начертания уже спрашивали — после перезагрузки списка организации их надо решить заново. */
const asked = new Map<string, { family: string; weight: number; italic: boolean }>();
const pending = new Map<string, Promise<void>>();
const boots = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let hostCanvasId = "";

export function bindCanvasFontHost(canvasId: string) {
  hostCanvasId = canvasId;
}

export function currentCanvasId() {
  return hostCanvasId;
}

export function subscribeFonts(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function fontVersion() {
  return version;
}

export function getOrgFonts() {
  return orgFonts;
}

export function orgCanUpload() {
  return canUpload;
}

function emit() {
  version += 1;
  for (const cb of listeners) cb();
}

export function bootOrgFonts(canvasId: string): Promise<void> {
  if (!canvasId || typeof fetch === "undefined") return Promise.resolve();
  const hit = boots.get(canvasId);
  if (hit) return hit;
  const task = fetch(`/api/canvas/fonts?fileId=${encodeURIComponent(canvasId)}`, { credentials: "same-origin" })
    .then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as { canUpload?: boolean; fonts?: OrgFontDto[] };
    })
    .then((data) => {
      orgFonts = Array.isArray(data.fonts) ? data.fonts : [];
      canUpload = Boolean(data.canUpload);
      emit();
    })
    .catch(() => {
      orgFonts = [];
      canUpload = false;
      emit();
    });
  boots.set(canvasId, task);
  return task;
}

/**
 * Перечитать шрифты организации (загрузка/удаление). Уже показанные начертания решаются заново сразу:
 * раньше состояние просто стиралось, ensureFace никто не звал — текст с удалённым шрифтом пропадал
 * до перезагрузки (QA P2-13). Теперь он рисуется заменой и в инспекторе стоит ⚠.
 */
export async function reloadOrgFonts(canvasId: string) {
  const again = [...asked.values()];
  boots.delete(canvasId);
  states.clear();
  pending.clear();
  await bootOrgFonts(canvasId);
  await Promise.all(again.map((f) => ensureFace(canvasId, f.family, f.weight, f.italic)));
  emit();
}

export function faceState(family: string, weight: number, italic: boolean): Entry | undefined {
  return states.get(faceKey(family, weight, italic));
}

export function faceIsMissing(family: string, weight: number, italic: boolean) {
  return faceState(family, weight, italic)?.state === "missing";
}

export function ensureFace(canvasId: string, family: string, weight: number, italic: boolean): Promise<void> {
  const key = faceKey(family, weight, italic);
  asked.set(key, { family, weight, italic });
  const cur = states.get(key);
  if (cur && cur.state !== "loading") return Promise.resolve();
  const running = pending.get(key);
  if (running) return running;
  states.set(key, { state: "loading" });
  const task = loadFace(canvasId, family, weight, italic)
    .catch(() => {
      const category = categoryFor(family, orgFonts);
      states.set(key, { state: "missing", substitute: substituteFor(family, category) });
    })
    .finally(() => {
      pending.delete(key);
      emit();
    });
  pending.set(key, task);
  return task;
}

async function loadFace(canvasId: string, family: string, weight: number, italic: boolean) {
  await bootOrgFonts(canvasId);
  await loadBuiltinCatalog();
  const plan = planLoad({ family, weight, italic, canvasId, org: orgFonts });
  const key = faceKey(family, weight, italic);
  if (plan.kind === "missing") {
    states.set(key, { state: "missing", substitute: plan.substitute });
    return;
  }
  if (plan.kind === "bundled") {
    if (typeof document !== "undefined" && document.fonts?.load) {
      await document.fonts.load(`${plan.style} ${plan.weight} 16px ${cssFamily(plan.family)}`).catch(() => undefined);
    }
    states.set(key, { state: "ready", family: plan.family });
    return;
  }
  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    states.set(key, { state: "ready", family: plan.family });
    return;
  }
  await Promise.all(
    plan.faces.map(async (file) => {
      const face = new FontFace(plan.family, `url("${file.url}")`, {
        weight: String(file.weight),
        style: file.style,
        unicodeRange: file.unicodeRange,
      });
      await face.load();
      document.fonts.add(face);
    }),
  );
  states.set(key, { state: "ready", family: plan.family });
}

function faceKey(family: string, weight: number, italic: boolean) {
  return `${family.trim().toLowerCase()}|${weight}|${italic ? "italic" : "normal"}`;
}
