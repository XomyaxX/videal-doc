/**
 * Интерполяция курсоров (§2.4, PLAN §9.1): к новой точке за ≈ 100 мс (ease-out), кадры — requestAnimationFrame,
 * цикл крутится только пока есть движение. prefers-reduced-motion → без интерполяции (сразу в точку).
 */
import { INTERPOLATION_MS } from "./rates";

export interface Pt { x: number; y: number }
export interface AnimatorOptions {
  durationMs?: number;
  /** true/false — явно; undefined — по matchMedia('(prefers-reduced-motion: reduce)') с подпиской на смену. */
  reducedMotion?: boolean;
  raf?: (cb: (t: number) => void) => unknown;
  caf?: (h: unknown) => void;
  now?: () => number;
  matchMedia?: (q: string) => { matches: boolean; addEventListener?: (t: "change", cb: () => void) => void; removeEventListener?: (t: "change", cb: () => void) => void };
}
interface Track { from: Pt; to: Pt; start: number; cur: Pt }

const easeOut = (t: number) => 1 - (1 - t) ** 3;

export class CursorAnimator {
  private tracks = new Map<string | number, Track>();
  private listeners = new Set<(pos: ReadonlyMap<string | number, Pt>) => void>();
  private handle: unknown = null;
  private readonly duration: number;
  private reduced: boolean;
  private readonly raf: (cb: (t: number) => void) => unknown;
  private readonly caf: (h: unknown) => void;
  private readonly now: () => number;
  private mq: ReturnType<NonNullable<AnimatorOptions["matchMedia"]>> | null = null;
  private onMq = () => { this.reduced = !!this.mq?.matches; if (this.reduced) this.snap(); };
  /** Кадров отрисовано (для тестов/замеров). */
  frames = 0;

  constructor(opts: AnimatorOptions = {}) {
    this.duration = opts.durationMs ?? INTERPOLATION_MS;
    const g = globalThis as { requestAnimationFrame?: (cb: (t: number) => void) => number; cancelAnimationFrame?: (h: number) => void; matchMedia?: AnimatorOptions["matchMedia"] };
    this.raf = opts.raf ?? g.requestAnimationFrame?.bind(globalThis) ?? ((cb) => setTimeout(() => cb(Date.now()), 16));
    this.caf = opts.caf ?? ((h) => (g.cancelAnimationFrame ? g.cancelAnimationFrame(h as number) : clearTimeout(h as ReturnType<typeof setTimeout>)));
    this.now = opts.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
    if (opts.reducedMotion !== undefined) this.reduced = opts.reducedMotion;
    else {
      const mm = opts.matchMedia ?? g.matchMedia?.bind(globalThis);
      this.mq = mm ? mm("(prefers-reduced-motion: reduce)") : null;
      this.reduced = !!this.mq?.matches;
      this.mq?.addEventListener?.("change", this.onMq);
    }
  }

  get reducedMotion() { return this.reduced; }

  /** Новые целевые точки (ключ — clientId). Отсутствующие ключи удаляются. */
  setTargets(targets: ReadonlyMap<string | number, Pt> | Iterable<[string | number, Pt]>) {
    const m = targets instanceof Map ? targets : new Map(targets);
    const t = this.now();
    for (const k of [...this.tracks.keys()]) if (!m.has(k)) this.tracks.delete(k);
    let moving = false;
    for (const [k, to] of m) {
      const tr = this.tracks.get(k);
      if (!tr) { this.tracks.set(k, { from: to, to, start: t, cur: { ...to } }); continue; } // первое появление — без «прилёта»
      if (tr.to.x === to.x && tr.to.y === to.y) continue;
      if (this.reduced) { tr.from = to; tr.to = to; tr.cur = { ...to }; continue; }
      tr.from = { ...tr.cur }; tr.to = to; tr.start = t; moving = true;
    }
    if (moving) this.loop(); else this.notify();
  }

  positions(): ReadonlyMap<string | number, Pt> {
    const out = new Map<string | number, Pt>();
    for (const [k, tr] of this.tracks) out.set(k, tr.cur);
    return out;
  }

  onFrame(cb: (pos: ReadonlyMap<string | number, Pt>) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get animating() { return this.handle !== null; }

  private step = () => {
    this.handle = null;
    const t = this.now();
    let active = false;
    for (const tr of this.tracks.values()) {
      const k = this.duration <= 0 ? 1 : Math.min(1, (t - tr.start) / this.duration);
      const e = easeOut(k);
      tr.cur = { x: tr.from.x + (tr.to.x - tr.from.x) * e, y: tr.from.y + (tr.to.y - tr.from.y) * e };
      if (k < 1) active = true;
    }
    this.frames++;
    this.notify();
    if (active) this.handle = this.raf(this.step);
  };
  private loop() { if (this.handle === null) this.handle = this.raf(this.step); }
  private snap() { for (const tr of this.tracks.values()) { tr.cur = { ...tr.to }; tr.from = tr.to; } this.notify(); }
  private notify() { const p = this.positions(); for (const l of this.listeners) l(p); }

  destroy() {
    if (this.handle !== null) this.caf(this.handle);
    this.handle = null;
    this.mq?.removeEventListener?.("change", this.onMq);
    this.listeners.clear();
    this.tracks.clear();
  }
}
