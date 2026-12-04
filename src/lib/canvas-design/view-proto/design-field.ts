/** Волна 6, п.54: тёмное поле дизайна в тёмной теме.
 *  Цвет поля — CSS-переменная --cv-design-field (canvas.css), DEFAULT_PAGE_BG в DesignHost не меняется,
 *  страница со своим фоном рисуется своим цветом. Здесь — то, что нужно коду: hex поля для подбора контраста
 *  (цвет пера и новых текстов) и настройка «светлое поле в тёмной теме». Экспорт PNG/SVG/PDF этого не читает. */
import { backgroundAt, isDarkColor } from "@/lib/canvas-design/layers-vector/pen-style";
import { DEFAULT_TEXT_STYLE, type NodeData, type NodeIndex, type NodeType } from "@/lib/canvas-ydoc";

/** Должны совпадать со значениями --cv-design-field в canvas.css (проверяет тест). */
export const FIELD_LIGHT = "#F1F1F3";
export const FIELD_DARK = "#1E1E1E";

export const FIELD_PREF_KEY = "vd-design-field";
export type FieldPref = "auto" | "light";

export function parseFieldPref(raw: string | null | undefined): FieldPref {
  return raw === "light" ? "light" : "auto";
}

/** Hex поля при текущей теме и настройке. */
export function fieldBackground(dark: boolean, pref: FieldPref): string {
  return dark && pref !== "light" ? FIELD_DARK : FIELD_LIGHT;
}

/** Светлое ли поле: ручной выбор, либо авто-светлое для старого документа (если его не сняли на текущую сессию). */
export function lightField(pref: FieldPref, legacyLight: boolean, legacyOff: boolean): boolean {
  return pref === "light" || (legacyLight && !legacyOff);
}

export const CONTRAST_INK_ON_DARK = "#F5F5F5";

/** Цвет по умолчанию для нового текста и линии над данным фоном; null — оставить стандартный (#111111). */
export function contrastInk(bg: string): string | null {
  return isDarkColor(bg) ? CONTRAST_INK_ON_DARK : null;
}

/**
 * Поля нового узла, которые зависят от фона под ним: текст — светлый, линия и стрелка — светлая обводка на тёмном фоне.
 * Фон — первая сплошная заливка вверх по предкам, иначе поле. Светлый фон — пустой объект (поведение прежнее).
 */
export function contrastDefaults(type: NodeType, ix: NodeIndex, parentId: string, fieldBg: string): Partial<NodeData> {
  if (type !== "text" && type !== "line" && type !== "arrow") return {};
  const ink = contrastInk(backgroundAt({ ix, containerId: parentId, themeBg: fieldBg }));
  if (!ink) return {};
  if (type === "text") return { style: { ...DEFAULT_TEXT_STYLE, color: ink } };
  return { strokes: [{ color: ink, width: 2, align: "center" }] };
}

/**
 * Безопасный вариант для старых документов: если на «голом» поле (нет сплошной заливки ни у предков, ни у страницы)
 * лежат тёмные тексты, линии, стрелки или пути, в тёмной теме для этого документа поле остаётся светлым —
 * иначе #111111 стал бы нечитаемым. Решается один раз при открытии; «Светлое поле» в меню масштаба — ручной выбор.
 */
export function hasDarkInkOnBareField(ix: NodeIndex): boolean {
  for (const n of Object.values(ix.byId)) {
    let ink: string | undefined;
    if (n.type === "text") ink = n.style?.color ?? DEFAULT_TEXT_STYLE.color;
    else if (n.type === "line" || n.type === "arrow" || n.type === "vector") {
      const hasFill = (n.fills ?? []).some((f) => f.visible !== false && f.type === "solid");
      if (hasFill) continue;
      ink = n.strokes?.find((st) => st.visible !== false)?.color;
    }
    if (!ink || !isDarkColor(ink)) continue;
    if (n.parentId == null) continue;
    // sentinel светлее порога: вернулся он — значит заливок вверх по цепочке нет
    if (backgroundAt({ ix, containerId: n.parentId, themeBg: FIELD_DARK }) === FIELD_DARK) return true;
  }
  return false;
}
