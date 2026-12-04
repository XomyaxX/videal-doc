/**
 * Токены `--cv-*` макета «Холста» 2.1-a (/workspace/videal-doc-canvas-redesign-mockup-20261110/styles.css, NOTES.md).
 * DOM-часть пакета (styles.css) пользуется `var(--cv-*, фолбэк)` напрямую. Konva рисует в canvas, где CSS-переменные не работают, —
 * для неё `readCvTokens()` читает вычисленные значения с элемента (тема `[data-theme]` учитывается), фолбэки — значения макета.
 */
export interface CvTokens {
  /** Текст на цветной плашке (имя у курсора, подпись выделения). Макет: `--cv-text-on-accent` #fff. */
  textOnAccent: string;
  /** Светлая обводка стрелки курсора (контраст на тёмном фоне). */
  cursorOutline: string;
  /** Тёмная обводка стрелки (контраст на светлом/пустом холсте). */
  cursorOutlineDark: string;
  /** Тень курсора. */
  cursorShadow: string;
  /** Шрифт UI. */
  fontFamily: string;
}

export const CV_FALLBACK: { light: CvTokens; dark: CvTokens } = {
  light: { textOnAccent: "#FFFFFF", cursorOutline: "#FFFFFF", cursorOutlineDark: "#111318", cursorShadow: "rgba(0,0,0,0.55)", fontFamily: "Inter, DejaVu Sans, Arial, sans-serif" },
  dark: { textOnAccent: "#FFFFFF", cursorOutline: "#FFFFFF", cursorOutlineDark: "#111318", cursorShadow: "rgba(0,0,0,0.55)", fontFamily: "Inter, DejaVu Sans, Arial, sans-serif" },
};

type StyleSource = { getComputedStyle?: (el: Element) => { getPropertyValue(name: string): string } };

/** Прочитать токены с элемента (по умолчанию documentElement). Без DOM — фолбэки светлой темы. */
export function readCvTokens(el?: Element | null, theme?: "light" | "dark"): CvTokens {
  const g = globalThis as StyleSource & { document?: Document };
  const target = el ?? g.document?.documentElement ?? null;
  const t = theme ?? (target?.closest?.("[data-theme=dark]") ? "dark" : "light");
  const fb = CV_FALLBACK[t];
  if (!target || !g.getComputedStyle) return fb;
  const cs = g.getComputedStyle(target);
  const v = (name: string, f: string) => cs.getPropertyValue(name).trim() || f;
  const onAccent = v("--cv-text-on-accent", fb.textOnAccent);
  return { textOnAccent: onAccent, cursorOutline: v("--cv-presence-cursor-outline", onAccent), cursorOutlineDark: v("--cv-presence-cursor-outline-dark", fb.cursorOutlineDark), cursorShadow: v("--cv-presence-cursor-shadow", fb.cursorShadow), fontFamily: fb.fontFamily };
}
