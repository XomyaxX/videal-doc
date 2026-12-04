/**
 * Масштаб шапки. Пределы те же, что у колеса и Ctrl± в редакторе: 2%…25600%.
 * Хоткеи Shift+0/1/2 и Ctrl± остаются в DesignHost.
 */

export const ZOOM_MIN = 0.02;
export const ZOOM_MAX = 256;

export function clampZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, scale));
}

/** Подпись кнопки. Доли процента округляются, как раньше на кнопке. */
export function zoomLabel(scale: number): string {
  return `${Math.round(clampZoom(scale) * 100)}%`;
}

/**
 * Разбор поля «Масштаб, %». Запятая — десятичная. Пустое, ноль и нечисло — null.
 * Слишком маленькое и слишком большое прижимаются к пределам.
 */
export function parseZoomPercent(text: string): number | null {
  const cleaned = text.trim().replace("%", "").replace(",", ".");
  if (!cleaned) return null;
  const percent = Number(cleaned);
  if (!Number.isFinite(percent) || percent <= 0) return null;
  return clampZoom(percent / 100);
}
