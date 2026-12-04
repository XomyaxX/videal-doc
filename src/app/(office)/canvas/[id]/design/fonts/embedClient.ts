"use client";

import { loadBuiltinCatalog } from "@/lib/canvas-design/fonts/builtin";
import { bundledFaces, substituteFace, substitutionWarning } from "@/lib/canvas-design/fonts/bundled";
import { collectUsedFaces } from "@/lib/canvas-design/fonts/collect";
import { embedFontFacesInSvg, fontFaceRule, substitutionComment } from "@/lib/canvas-design/fonts/css";
import { matchFace } from "@/lib/canvas-design/fonts/faces";
import { planLoad } from "@/lib/canvas-design/fonts/resolve";
import { rangeNeeded, usedCodepoints } from "@/lib/canvas-design/fonts/unicode-range";
import type { FontFormat } from "@/lib/canvas-design/fonts/signature";
import { bootOrgFonts, getOrgFonts } from "./fontStatus";

/** В скачиваемый SVG — только использованные @font-face (data:). Сеть только на свой сервер. */
export async function embedClientFonts(svg: string, nodes: Record<string, unknown>, canvasId: string): Promise<string> {
  const used = collectUsedFaces(nodes);
  const chars = usedCodepoints(nodes); // QA C-5: только нужные тексту диапазоны грани
  if (!used.length || typeof fetch === "undefined") return svg;
  await bootOrgFonts(canvasId);
  await loadBuiltinCatalog();
  const org = getOrgFonts();
  const rules: string[] = [];
  const comments: string[] = [];
  const warnings: string[] = [];
  for (const face of used) {
    const plan = planLoad({ family: face.family, weight: face.weight, italic: face.style === "italic", canvasId, org });
    if (plan.kind === "missing") {
      // QA C-8: замена того же веса (жирный остаётся жирным) + предупреждение
      const sub = substituteFace(plan.substitute, face.weight, face.style === "italic");
      if (!sub) continue;
      const bytes = await fetchBytes(sub.url);
      if (!bytes) continue;
      comments.push(substitutionComment(face.family, sub.family));
      warnings.push(substitutionWarning(face.family, sub));
      rules.push(fontFaceRule({ family: face.family, weight: face.weight, style: face.style, bytes, format: "woff2" }));
      continue;
    }
    if (plan.kind === "bundled") {
      const faces = bundledFaces().filter((f) => f.family === plan.family);
      const matched = matchFace(faces, plan.weight, plan.style === "italic");
      if (!matched) continue;
      const bytes = await fetchBytes(matched.url);
      if (!bytes) continue;
      rules.push(fontFaceRule({ family: matched.family, weight: matched.weight, style: matched.style, bytes, format: "woff2" }));
      continue;
    }
    const needed = plan.faces.filter((file) => rangeNeeded(file.unicodeRange, chars));
    for (const file of needed.length ? needed : plan.faces) {
      const bytes = await fetchBytes(file.url);
      if (!bytes) throw new Error("font");
      const format: FontFormat = file.url.includes("/builtin/") ? "woff2" : sniffFormat(bytes);
      rules.push(fontFaceRule({ family: plan.family, weight: file.weight, style: file.style, bytes, format, unicodeRange: file.unicodeRange }));
    }
  }
  if (warnings.length) emitFontWarning([...new Set(warnings)].join(". "));
  return embedFontFacesInSvg(svg, rules.join("\n"), comments.join(""));
}

const warnListeners = new Set<(m: string) => void>();
/** Подписка редактора на предупреждения о замене шрифта при экспорте SVG/PNG. */
export function subscribeFontWarnings(fn: (m: string) => void): () => void {
  warnListeners.add(fn);
  return () => {
    warnListeners.delete(fn);
  };
}
function emitFontWarning(m: string) {
  for (const fn of warnListeners) fn(m);
}

async function fetchBytes(url: string): Promise<Uint8Array | null> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer());
}

function sniffFormat(bytes: Uint8Array): FontFormat {
  const s = bytes.length >= 4 ? String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) : "";
  if (s === "wOF2") return "woff2";
  if (s === "wOFF") return "woff";
  if (s === "OTTO") return "otf";
  return "ttf";
}
