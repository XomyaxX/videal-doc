/**
 * Общий таймер всех GIF на холсте: один requestAnimationFrame, batchDraw слоя,
 * пауза вне вьюпорта и при prefers-reduced-motion / gifAnimate=false,
 * освобождение кадров при уходе из вьюпорта.
 */
import { closeGifFrames, decodeGifFrames, type GifDecodedFrame, type GifBudget } from "./canvas-gif-decode";
import { reducedMotion } from "./canvas-motion";

export type GifPlayStatus = "idle" | "loading" | "playing" | "paused" | "static" | "heavy";

export type GifEntrySnapshot = {
  id: string;
  status: GifPlayStatus;
  frameIndex: number;
  frameCount: number;
  overLimit: boolean;
  budget?: GifBudget;
  visible: boolean;
  animate: boolean;
};

type LayerLike = { batchDraw?: () => void };

type Entry = {
  id: string;
  src: string;
  poster: CanvasImageSource | null;
  frames: GifDecodedFrame[] | null;
  buffer: ArrayBuffer | null;
  overLimit: boolean;
  budget?: GifBudget;
  status: GifPlayStatus;
  frameIndex: number;
  accMs: number;
  visible: boolean;
  animate: boolean;
  layer: LayerLike | null;
  loadGen: number;
};

const entries = new Map<string, Entry>();
const snapshotCache = new Map<string, GifEntrySnapshot>();
const listeners = new Set<() => void>();
let raf = 0;
let lastTs = 0;
let nowMs = 0;

export function isCanvasGifDebug(): boolean {
  if (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_CANVAS_GIF_DEBUG === "1") return true;
  if (typeof window !== "undefined" && (window as unknown as { __VD_GIF_DEBUG__?: boolean }).__VD_GIF_DEBUG__) return true;
  return false;
}

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeCanvasGif(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function shouldPlay(e: Entry): boolean {
  if (e.overLimit || !e.frames || e.frames.length < 2) return false;
  if (!e.visible || !e.animate) return false;
  if (reducedMotion()) return false;
  return true;
}

function statusOf(e: Entry): GifPlayStatus {
  if (e.overLimit) return "heavy";
  if (e.status === "loading" && !e.frames) return "loading";
  if (!e.frames || e.frames.length < 2) return e.frames?.length === 1 ? "static" : e.status === "loading" ? "loading" : "idle";
  if (shouldPlay(e)) return "playing";
  return "paused";
}

function touchStatus(e: Entry) {
  e.status = statusOf(e);
}

function stopLoop() {
  if (raf) {
    const cancel = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;
    cancel(raf as number);
    raf = 0;
  }
}

export function canvasGifNow(): number {
  return nowMs;
}

function loop(ts: number) {
  raf = 0;
  const t = typeof ts === "number" && Number.isFinite(ts) ? ts : nowMs + 16;
  const dt = lastTs ? Math.min(100, Math.max(0, t - lastTs)) : 16;
  lastTs = t;
  nowMs = t;
  const layers = new Set<LayerLike>();
  let need = false;
  for (const e of entries.values()) {
    touchStatus(e);
    if (!shouldPlay(e) || !e.frames) continue;
    need = true;
    e.accMs += dt;
    let guard = 0;
    while (e.frames && guard++ < 10) {
      const delay = e.frames[e.frameIndex]?.delayMs ?? 100;
      if (e.accMs < delay) break;
      e.accMs -= delay;
      e.frameIndex = (e.frameIndex + 1) % e.frames.length;
    }
    if (e.layer) layers.add(e.layer);
  }
  for (const layer of layers) {
    try { layer.batchDraw?.(); } catch { /* ignore */ }
  }
  if (need) {
    const req = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: (t: number) => void) => setTimeout(() => cb(nowMs + 16), 16) as unknown as number;
    raf = req(loop) as number;
  } else {
    lastTs = 0;
  }
  emit();
}

function ensureLoop() {
  if (raf) return;
  if (![...entries.values()].some(shouldPlay)) return;
  const req = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: (t: number) => void) => setTimeout(() => cb(nowMs + 16), 16) as unknown as number;
  lastTs = 0;
  raf = req(loop) as number;
}

export function getCanvasGifSnapshot(id: string): GifEntrySnapshot | null {
  const e = entries.get(id);
  if (!e) {
    snapshotCache.delete(id);
    return null;
  }
  const next: GifEntrySnapshot = {
    id: e.id,
    status: statusOf(e),
    frameIndex: e.frameIndex,
    frameCount: e.frames?.length ?? 0,
    overLimit: e.overLimit,
    budget: e.budget,
    visible: e.visible,
    animate: e.animate,
  };
  const prev = snapshotCache.get(id);
  if (
    prev &&
    prev.status === next.status &&
    prev.frameIndex === next.frameIndex &&
    prev.frameCount === next.frameCount &&
    prev.overLimit === next.overLimit &&
    prev.budget === next.budget &&
    prev.visible === next.visible &&
    prev.animate === next.animate
  ) {
    return prev;
  }
  snapshotCache.set(id, next);
  return next;
}

export function getCanvasGifFrame(id: string): CanvasImageSource | null {
  const e = entries.get(id);
  if (!e) return null;
  if (e.frames && e.frames.length) {
    const i = Math.min(e.frameIndex, e.frames.length - 1);
    // на паузе / reduced-motion / выкл — первый кадр (постер), если не уходили в середину до паузы: показываем текущий, но при reduced и выкл — постер (кадр 0).
    if (!e.animate || reducedMotion() || e.overLimit) return e.frames[0]?.bitmap ?? e.poster;
    return e.frames[i]?.bitmap ?? e.poster;
  }
  return e.poster;
}

export function registerCanvasGif(id: string, opts: {
  src: string;
  poster?: CanvasImageSource | null;
  layer?: LayerLike | null;
  visible?: boolean;
  animate?: boolean;
}): void {
  let e = entries.get(id);
  const src = opts.src;
  if (e && e.src === src) {
    if (opts.layer !== undefined) e.layer = opts.layer;
    if (opts.poster !== undefined) e.poster = opts.poster ?? e.poster;
    if (opts.visible !== undefined) setCanvasGifVisible(id, opts.visible);
    if (opts.animate !== undefined) setCanvasGifAnimate(id, opts.animate);
    return;
  }
  if (e) detachCanvasGif(id);
  e = {
    id,
    src,
    poster: opts.poster ?? null,
    frames: null,
    buffer: null,
    overLimit: false,
    status: "loading",
    frameIndex: 0,
    accMs: 0,
    visible: opts.visible ?? true,
    animate: opts.animate ?? true,
    layer: opts.layer ?? null,
    loadGen: 0,
  };
  entries.set(id, e);
  void loadEntry(e);
}

async function loadEntry(e: Entry) {
  const gen = ++e.loadGen;
  e.status = "loading";
  emit();
  try {
    const res = await fetch(e.src);
    if (!res.ok) throw new Error(`GIF HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    if (gen !== e.loadGen || entries.get(e.id) !== e) return;
    e.buffer = buffer;
    if (!e.visible) {
      e.status = "paused";
      emit();
      return; // декодируем, когда попадёт во вьюпорт
    }
    await decodeEntry(e, gen);
  } catch {
    if (gen !== e.loadGen) return;
    e.status = "static";
    emit();
  }
}

async function decodeEntry(e: Entry, gen: number) {
  if (!e.buffer) return;
  const result = await decodeGifFrames(e.buffer);
  if (gen !== e.loadGen || entries.get(e.id) !== e) {
    if (result.ok) closeGifFrames(result.frames);
    return;
  }
  if (!result.ok) {
    e.overLimit = result.reason === "over-limit";
    e.budget = result.budget;
    e.frames = null;
    e.status = e.overLimit ? "heavy" : "static";
    emit();
    return;
  }
  e.overLimit = false;
  e.budget = { width: result.width, height: result.height, frames: result.frames.length, pixels: result.width * result.height * result.frames.length, overLimit: false };
  e.frames = result.frames;
  e.frameIndex = 0;
  e.accMs = 0;
  touchStatus(e);
  emit();
  ensureLoop();
}

export function setCanvasGifVisible(id: string, visible: boolean) {
  const e = entries.get(id);
  if (!e || e.visible === visible) {
    if (e) ensureLoop();
    return;
  }
  e.visible = visible;
  if (!visible) {
    // освобождаем декодированные кадры, буфер оставляем
    closeGifFrames(e.frames);
    e.frames = null;
    e.frameIndex = 0;
    e.accMs = 0;
    touchStatus(e);
    emit();
    return;
  }
  if (!e.frames && e.buffer && !e.overLimit) {
    e.status = "loading";
    void decodeEntry(e, e.loadGen);
    return;
  }
  if (!e.buffer && e.src) void loadEntry(e);
  touchStatus(e);
  emit();
  ensureLoop();
}

export function setCanvasGifAnimate(id: string, animate: boolean) {
  const e = entries.get(id);
  if (!e) return;
  e.animate = animate;
  if (!animate) {
    e.frameIndex = 0;
    e.accMs = 0;
  }
  touchStatus(e);
  emit();
  ensureLoop();
}

export function setCanvasGifLayer(id: string, layer: LayerLike | null) {
  const e = entries.get(id);
  if (e) e.layer = layer;
}

export function setCanvasGifPoster(id: string, poster: CanvasImageSource | null) {
  const e = entries.get(id);
  if (e) e.poster = poster;
}

export function detachCanvasGif(id: string) {
  const e = entries.get(id);
  if (!e) return;
  e.loadGen += 1;
  closeGifFrames(e.frames);
  entries.delete(id);
  snapshotCache.delete(id);
  if (![...entries.values()].some(shouldPlay)) stopLoop();
  emit();
}


/** Подставить уже декодированные кадры (тесты, без fetch). */
export function injectCanvasGifForTests(id: string, frames: GifDecodedFrame[], opts?: { visible?: boolean; animate?: boolean; overLimit?: boolean }) {
  detachCanvasGif(id);
  const e: Entry = {
    id,
    src: "test:" + id,
    poster: frames[0]?.bitmap ?? null,
    frames: opts?.overLimit ? null : frames,
    buffer: null,
    overLimit: !!opts?.overLimit,
    status: opts?.overLimit ? "heavy" : "paused",
    frameIndex: 0,
    accMs: 0,
    visible: opts?.visible ?? true,
    animate: opts?.animate ?? true,
    layer: null,
    loadGen: 1,
  };
  if (opts?.overLimit) e.budget = { width: 1, height: 1, frames: 999, pixels: 999, overLimit: true };
  entries.set(id, e);
  touchStatus(e);
  emit();
  ensureLoop();
}

/** Сброс для тестов. */
export function resetCanvasGifForTests() {
  for (const id of [...entries.keys()]) detachCanvasGif(id);
  snapshotCache.clear();
  stopLoop();
  lastTs = 0;
  nowMs = 0;
  listeners.clear();
}

export function canvasGifEntryCount(): number {
  return entries.size;
}

/** Прокрутить таймер вручную (тесты). */
export function tickCanvasGifForTests(dtMs: number, steps = 1) {
  for (let i = 0; i < steps; i++) {
    // loop() на первом кадре (lastTs=0) берёт dt=16; для тестов фиксируем lastTs,
    // чтобы прокрутка была ровно dtMs.
    if (!lastTs) lastTs = nowMs || 1;
    if (!nowMs) nowMs = lastTs;
    loop(lastTs + dtMs);
  }
}
