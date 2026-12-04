// Холст, мудборд, волна 3b: горячие клавиши как в FigJam (п.56, 57, 62).
// Чистые функции: решение «что делать с клавишей» и расчёт позиций/стилей. Старые клавиши Excalidraw
// (P, F, A, E, R, O, T, V, H) остаются синонимами — их обрабатывает сам Excalidraw.
// Раскладка не важна: смотрим event.code (KeyS работает и на русской «ы»), key — запасной вариант.

export type MoodboardTool = "freedraw" | "frame" | "arrow" | "eraser";
export type MarkerPreset = "marker" | "highlighter";
export type MoodboardHotkeyAction =
  | { kind: "sticky" }
  | { kind: "sticky-next" }
  | { kind: "tool"; tool: MoodboardTool; preset?: MarkerPreset };

export type HotkeyEventLike = {
  key: string;
  code?: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
};

export type HotkeyContext = {
  /** Есть право редактировать (не просмотр). */
  canEdit: boolean;
  /** Excalidraw редактирует текст (editingTextElement). */
  editingText: boolean;
  /** Фокус в поле ввода, textarea или contenteditable. */
  inField: boolean;
  /** Выделен ровно один стикер. */
  stickySelected: boolean;
};

function letter(e: HotkeyEventLike): string {
  if (e.code && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  return (e.key || "").toLowerCase();
}

export function moodboardHotkey(e: HotkeyEventLike, ctx: HotkeyContext): MoodboardHotkeyAction | null {
  if (!ctx.canEdit || ctx.editingText || ctx.inField) return null;
  if (e.isComposing || e.repeat || e.altKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    // п.56: Ctrl/Cmd+Enter при выделенном стикере — следующий рядом. Прочие Ctrl-сочетания — Excalidraw.
    if (e.key === "Enter" && !e.shiftKey && ctx.stickySelected) return { kind: "sticky-next" };
    return null;
  }
  if (e.key === "Tab" && !e.shiftKey && ctx.stickySelected) return { kind: "sticky-next" };
  if (e.key === "Backspace" || e.code === "Backspace") {
    // п.62: Shift+Backspace — ластик (FigJam). Обычный Backspace — удаление в Excalidraw.
    return e.shiftKey ? { kind: "tool", tool: "eraser" } : null;
  }
  switch (letter(e)) {
    case "s":
      return e.shiftKey ? { kind: "tool", tool: "frame" } : { kind: "sticky" };
    case "m":
      return { kind: "tool", tool: "freedraw", preset: e.shiftKey ? "highlighter" : "marker" };
    case "x":
      return e.shiftKey ? null : { kind: "tool", tool: "arrow" };
    default:
      return null;
  }
}

export const HIGHLIGHTER = { strokeColor: "#fab005", strokeWidth: 4, opacity: 40 } as const;
export const MARKER_DEFAULT = { strokeColor: "#1e1e1e", strokeWidth: 2, opacity: 100 } as const;

export type PenStyle = { strokeColor: string; strokeWidth: number; opacity: number };

/** п.57: стиль следующего штриха. Маркер сохраняет выбранные цвет и толщину, но снимает «выделитель». */
export function markerStyle(preset: MarkerPreset, current: PenStyle): PenStyle {
  if (preset === "highlighter") return { ...HIGHLIGHTER };
  const wasHighlighter =
    current.opacity === HIGHLIGHTER.opacity && current.strokeColor.toLowerCase() === HIGHLIGHTER.strokeColor;
  if (wasHighlighter) return { ...MARKER_DEFAULT };
  return { strokeColor: current.strokeColor, strokeWidth: current.strokeWidth, opacity: 100 };
}

export type Box = { x: number; y: number; width: number; height: number };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * п.56: место для следующего стикера — справа от выделенного с зазором; если занято, ещё правее
 * (до 12 шагов), затем строкой ниже.
 */
export function nextStickyPos(sel: Box, others: readonly Box[], gap = 40): { x: number; y: number } {
  for (let row = 0; row < 12; row++) {
    for (let i = 1; i <= 12; i++) {
      const cand = { x: sel.x + i * (sel.width + gap), y: sel.y + row * (sel.height + gap), width: sel.width, height: sel.height };
      if (!others.some((o) => overlaps(cand, o))) return { x: cand.x, y: cand.y };
    }
  }
  return { x: sel.x + sel.width + gap, y: sel.y };
}

/** Цель события — поле ввода (тогда клавиши не перехватываем). */
export function isFieldTarget(t: { tagName?: string; isContentEditable?: boolean } | null | undefined): boolean {
  if (!t) return false;
  const tag = (t.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!t.isContentEditable;
}
