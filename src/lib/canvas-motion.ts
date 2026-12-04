/**
 * Анимации холста (PLAN §9.8): длительности 120–240 мс, одна кривая, уважение prefers-reduced-motion
 * и настройки CRM «Анимации: выкл» (класс html.motion-reduce, localStorage vd-motion). Синхронизировано с canvas.css (--cv-d-*).
 */
export const CV_MOTION = { fast: 120, base: 180, slow: 240 } as const;

/** cubic-bezier(0.2, 0, 0, 1) ≈ «emphasized decelerate»; для JS-твинов — easeOutCubic (визуально тот же характер). */
export function cvEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

export function reducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement?.classList?.contains("motion-reduce")) return true; // P2-05
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export type ViewBox = { x: number; y: number; scale: number };

/**
 * Промежуточный вид при анимированном зуме. Масштаб — геометрически (равномерно для глаза при 25%→400%),
 * сдвиг выбирается так, чтобы точка мира, лежащая в центре экрана, ехала по прямой от старого центра к новому.
 */
export function lerpView(a: ViewBox, b: ViewBox, t: number, screen: { w: number; h: number }): ViewBox {
  const k = cvEase(t);
  if (k >= 1) return { ...b };
  if (k <= 0) return { ...a };
  const scale = a.scale * Math.pow(b.scale / a.scale, k);
  const cx = screen.w / 2;
  const cy = screen.h / 2;
  const wa = { x: (cx - a.x) / a.scale, y: (cy - a.y) / a.scale };
  const wb = { x: (cx - b.x) / b.scale, y: (cy - b.y) / b.scale };
  const w = { x: wa.x + (wb.x - wa.x) * k, y: wa.y + (wb.y - wa.y) * k };
  return { scale, x: cx - w.x * scale, y: cy - w.y * scale };
}
