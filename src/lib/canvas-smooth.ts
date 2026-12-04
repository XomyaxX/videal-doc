/**
 * Мудборд: плавность совместной работы на клиенте (протокол POST /live и PUT/GET /doc не меняется).
 * 1) Чужой указатель: точки приходят ~раз в 0,12–0,5 с — между ними ведём курсор линейно за время,
 *    равное среднему интервалу прихода точек (без телепортации); большой скачок — короткая анимация с замедлением.
 * 2) Чужие объекты: после слияния (reconcileElements) показываем перемещение/размер/угол от старого вида к новому
 *    за ~0,26 с, новые — появление (прозрачность + лёгкий scale-in). Промежуточные кадры живут ТОЛЬКО в сцене
 *    редактора: у кадра те же version/versionNonce, что у итогового элемента (getSceneVersion не меняется → нет
 *    «грязного» состояния), а для сохранения кадры подменяются итоговыми элементами (substituteTargets).
 * Чистые функции без DOM — покрыты canvas-smooth.test.ts.
 */
export const SMOOTH_MOVE_MS = 260;
export const SMOOTH_CHAIN_MS = 320;
export const SMOOTH_APPEAR_MS = 240;
export const SMOOTH_MAX_ELEMENTS = 150;
export const POINTER_JUMP_SCREEN_PX = 700;
export const POINTER_JUMP_MS = 220;
export const POINTER_MIN_MS = 90;
export const POINTER_MAX_MS = 600;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
/** Угол — по короткой дуге (из 350° в 10° через 0°, а не назад через 180°). */
export function lerpAngle(a: number, b: number, t: number) {
  const TAU = Math.PI * 2;
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

// ---------------- указатель соавтора ----------------
export type SmoothPoint = { x: number; y: number };

export class PointerSmoother {
  private fx = 0;
  private fy = 0;
  private tx = 0;
  private ty = 0;
  private start = 0;
  private dur = 0;
  private jump = false;
  private lastAt = 0;
  private has = false;
  /** Средний интервал между приходами новых точек (EMA), мс. */
  gap = 300;

  push(x: number, y: number, now: number, zoom = 1) {
    if (!this.has) {
      this.fx = this.tx = x;
      this.fy = this.ty = y;
      this.start = now;
      this.dur = 0;
      this.lastAt = now;
      this.has = true;
      return;
    }
    if (x === this.tx && y === this.ty) return; // та же точка (соавтор стоит) — курсор доезжает и стоит
    const cur = this.sample(now);
    const g = now - this.lastAt;
    if (g > 20 && g < 1500) this.gap = this.gap * 0.6 + g * 0.4;
    this.lastAt = now;
    const distScreen = Math.hypot(x - cur.x, y - cur.y) * (zoom > 0 ? zoom : 1);
    this.jump = distScreen > POINTER_JUMP_SCREEN_PX || g >= 1500;
    this.dur = this.jump ? POINTER_JUMP_MS : clamp(this.gap * 1.05, POINTER_MIN_MS, POINTER_MAX_MS);
    this.fx = cur.x;
    this.fy = cur.y;
    this.tx = x;
    this.ty = y;
    this.start = now;
  }

  sample(now: number): SmoothPoint {
    if (!this.dur) return { x: this.tx, y: this.ty };
    const k = clamp((now - this.start) / this.dur, 0, 1);
    const t = this.jump ? easeOutCubic(k) : k;
    return { x: lerp(this.fx, this.tx, t), y: lerp(this.fy, this.ty, t) };
  }

  /** Ещё едет к последней точке. */
  moving(now: number) {
    return this.has && this.dur > 0 && now - this.start < this.dur;
  }
}

// ---------------- объекты соавтора ----------------
export type SmoothEl = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  opacity: number;
  isDeleted: boolean;
  version: number;
  versionNonce: number;
  points?: readonly (readonly [number, number])[];
};
export type Geom = { x: number; y: number; width: number; height: number; angle: number; opacity: number; points?: (readonly [number, number])[] };
export type ElAnim<E extends SmoothEl = SmoothEl> = { id: string; kind: "move" | "appear"; from: Geom; to: Geom; start: number; dur: number; target: E };

const SCALE_TYPES = new Set(["rectangle", "ellipse", "diamond", "image", "frame", "magicframe", "embeddable", "iframe"]);
const POINT_TYPES = new Set(["arrow", "line"]);

export function geomOf(e: SmoothEl): Geom {
  return {
    x: e.x,
    y: e.y,
    width: e.width,
    height: e.height,
    angle: e.angle || 0,
    opacity: typeof e.opacity === "number" ? e.opacity : 100,
    points: POINT_TYPES.has(e.type) && e.points ? e.points.map((p) => [p[0], p[1]] as const) : undefined,
  };
}

export function geomDiffers(a: Geom, b: Geom) {
  return (
    Math.abs(a.x - b.x) > 0.5 ||
    Math.abs(a.y - b.y) > 0.5 ||
    Math.abs(a.width - b.width) > 0.5 ||
    Math.abs(a.height - b.height) > 0.5 ||
    Math.abs(lerpAngle(a.angle, b.angle, 1) - a.angle) > 0.002 ||
    Math.abs(a.opacity - b.opacity) > 0.5
  );
}

const sameRev = (a: SmoothEl, b: SmoothEl) => a.version === b.version && a.versionNonce === b.versionNonce;

/** Кадр анимации: геометрия на момент now и флаг «закончилась». */
export function frameGeom(an: ElAnim, now: number): { geom: Geom; done: boolean } {
  const k = an.dur > 0 ? clamp((now - an.start) / an.dur, 0, 1) : 1;
  if (k >= 1) return { geom: an.to, done: true };
  const t = easeOutCubic(k);
  const f = an.from;
  const to = an.to;
  let points: Geom["points"] = to.points;
  if (f.points && to.points && f.points.length === to.points.length) {
    points = to.points.map((p, i) => [lerp(f.points![i][0], p[0], t), lerp(f.points![i][1], p[1], t)] as const);
  }
  return {
    geom: {
      x: lerp(f.x, to.x, t),
      y: lerp(f.y, to.y, t),
      width: lerp(f.width, to.width, t),
      height: lerp(f.height, to.height, t),
      angle: lerpAngle(f.angle, to.angle, t),
      opacity: lerp(f.opacity, to.opacity, t),
      points,
    },
    done: false,
  };
}

/** Элемент-кадр: всё от итогового элемента (version/versionNonce/index те же), меняется только геометрия. */
export function frameElement<E extends SmoothEl>(an: ElAnim<E>, now: number): { el: E; done: boolean } {
  const { geom, done } = frameGeom(an, now);
  if (done) return { el: an.target, done };
  const el = { ...an.target, x: geom.x, y: geom.y, width: geom.width, height: geom.height, angle: geom.angle, opacity: geom.opacity } as E;
  if (geom.points) (el as { points?: unknown }).points = geom.points;
  return { el, done };
}

/**
 * План анимаций после слияния. shown — что сейчас на экране (в т.ч. кадры идущих анимаций), merged — итог слияния.
 * Анимируем только то, что пришло от соавтора: элемент новый (не было/был удалён) или сменилась ревизия и геометрия.
 * Свои правки не анимируются: у своих элементов ревизия не меняется слиянием (reconcile оставляет локальные).
 * skip(id) — не анимировать (сейчас тяну/правлю сам). Идущая анимация с той же ревизией цели продолжается.
 */
export function planAnimations<E extends SmoothEl>(
  shown: ReadonlyMap<string, SmoothEl>,
  merged: readonly E[],
  running: ReadonlyMap<string, ElAnim<E>>,
  now: number,
  skip: (id: string) => boolean = () => false,
): Map<string, ElAnim<E>> {
  const out = new Map<string, ElAnim<E>>();
  for (const el of merged) {
    if (el.isDeleted || skip(el.id)) continue;
    const run = running.get(el.id);
    if (run && sameRev(run.target, el)) {
      out.set(el.id, { ...run, target: el, to: geomOf(el) });
      continue;
    }
    const p = shown.get(el.id);
    const to = geomOf(el);
    if (!p || p.isDeleted) {
      const scale = SCALE_TYPES.has(el.type) ? 0.86 : 1;
      const w = el.width * scale;
      const h = el.height * scale;
      out.set(el.id, {
        id: el.id,
        kind: "appear",
        from: { ...to, x: el.x + (el.width - w) / 2, y: el.y + (el.height - h) / 2, width: w, height: h, opacity: 0 },
        to,
        start: now,
        dur: SMOOTH_APPEAR_MS,
        target: el,
      });
      continue;
    }
    if (sameRev(p, el)) continue;
    const from = geomOf(p);
    if (!geomDiffers(from, to) && !(from.points && to.points && JSON.stringify(from.points) !== JSON.stringify(to.points))) continue;
    out.set(el.id, { id: el.id, kind: "move", from, to, start: now, dur: run ? SMOOTH_CHAIN_MS : SMOOTH_MOVE_MS, target: el });
  }
  if (out.size > SMOOTH_MAX_ELEMENTS) return new Map(); // массовая смена (вставка доски, откат версии) — без анимации
  return out;
}

/** Для сохранения/слияния: кадры анимаций → итоговые элементы (только если элемент с тех пор не менялся). */
export function substituteTargets<E extends SmoothEl>(elements: readonly E[], anims: ReadonlyMap<string, ElAnim<E>>): E[] {
  if (!anims.size) return elements as E[];
  return elements.map((e) => {
    const an = anims.get(e.id);
    return an && sameRev(an.target, e) ? an.target : e;
  });
}
