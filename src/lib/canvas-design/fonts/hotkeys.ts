import type { TextStyle } from "@/lib/canvas-ydoc";
import { letterPercentToPx, letterPxToPercent } from "./metrics";

export type TextHotkey = "size" | "weight" | "leading" | "tracking";

type KeyInfo = { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

/** Хоткеи кегля, веса, интерлиньяжа и трекинга, как в справке Figma. */
export function textHotkeyKind(e: KeyInfo): TextHotkey | null {
  const period = e.code === "Period";
  const comma = e.code === "Comma";
  if (!period && !comma) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && !e.altKey) return "size";
  if (mod && e.altKey && !e.shiftKey) return "weight";
  if (!mod && e.altKey && e.shiftKey) return "leading";
  if (!mod && e.altKey && !e.shiftKey) return "tracking";
  return null;
}

export function hotkeyDir(code: string): 1 | -1 {
  return code === "Comma" ? -1 : 1;
}

/** Срабатывает в поле текста или когда выделен текстовый слой и фокус не в другом поле. */
export function hotkeyFocus(opts: { editor: boolean; textSelected: boolean; typingElsewhere: boolean }): boolean {
  if (opts.typingElsewhere && !opts.editor) return false;
  return opts.editor || opts.textSelected;
}

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

export function stepWeight(weight: number, dir: 1 | -1): number {
  const w = Number.isFinite(weight) ? weight : 400;
  const next = WEIGHTS.findIndex((step) => step >= w);
  let i = next < 0 ? WEIGHTS.length - 1 : next;
  if (WEIGHTS[i] === w) i += dir;
  else if (dir < 0) i -= 1;
  return WEIGHTS[Math.max(0, Math.min(WEIGHTS.length - 1, i))];
}

export function applyHotkeyPatch(style: TextStyle, kind: TextHotkey, dir: 1 | -1): Partial<TextStyle> {
  const fs = Math.max(1, style.fontSize || 1);
  if (kind === "size") return { fontSize: Math.max(1, Math.min(1000, fs + dir)) };
  if (kind === "weight") return { fontWeight: stepWeight(style.fontWeight || 400, dir) };
  if (kind === "tracking") {
    const percent = letterPxToPercent(style.letterSpacing || 0, fs) + dir;
    return { letterSpacing: letterPercentToPx(percent, fs) };
  }
  if (style.lineHeight === "auto") return { lineHeight: Math.max(1, Math.round(fs * 1.2) + dir), lineHeightUnit: "px" };
  if (style.lineHeightUnit === "percent") return { lineHeight: Math.max(10, Number(style.lineHeight) + dir * 10), lineHeightUnit: "percent" };
  return { lineHeight: Math.max(1, Number(style.lineHeight) + dir), lineHeightUnit: "px" };
}
