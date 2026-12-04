import assert from "node:assert/strict";
import { test } from "node:test";
import { gifBudget, type GifDecodedFrame } from "./canvas-gif-decode";
import {
  canvasGifEntryCount,
  getCanvasGifFrame,
  getCanvasGifSnapshot,
  injectCanvasGifForTests,
  resetCanvasGifForTests,
  setCanvasGifAnimate,
  setCanvasGifVisible,
  tickCanvasGifForTests,
} from "./canvas-gif-player";

/** В Node нет window — reducedMotion() тогда true и таймер молчит. Для тестов анимации подставляем «motion ok». */
function stubMotion(reduce = false) {
  const g = globalThis as unknown as {
    window?: { matchMedia?: (q: string) => { matches: boolean }; document?: { documentElement: { classList: { contains: (c: string) => boolean } } } };
    document?: { documentElement: { classList: { contains: (c: string) => boolean } } };
  };
  const doc = { documentElement: { classList: { contains: (c: string) => c === "motion-reduce" && reduce } } };
  g.document = doc;
  g.window = { matchMedia: () => ({ matches: reduce }), document: doc };
}

function frames(n: number, delayMs = 100): GifDecodedFrame[] {
  return Array.from({ length: n }, (_, i) => ({
    delayMs,
    bitmap: { width: 2, height: 2, close() {}, __i: i } as unknown as ImageBitmap,
  }));
}

test("gifBudget: 64×64×8 в пределах лимита", () => {
  const one = gifBudget(64, 64, 8);
  assert.equal(one.overLimit, false);
});

test("таймер двигает кадр, пауза вне вьюпорта и при выключенной анимации", () => {
  stubMotion(false);
  resetCanvasGifForTests();
  injectCanvasGifForTests("g1", frames(4, 50), { visible: true, animate: true });
  assert.equal(getCanvasGifSnapshot("g1")?.status, "playing");
  assert.equal(getCanvasGifSnapshot("g1")?.frameIndex, 0);
  tickCanvasGifForTests(50);
  assert.equal(getCanvasGifSnapshot("g1")?.frameIndex, 1);
  tickCanvasGifForTests(50, 3);
  assert.equal(getCanvasGifSnapshot("g1")?.frameIndex, 0);

  setCanvasGifVisible("g1", false);
  const released = getCanvasGifSnapshot("g1");
  assert.equal(released?.frameCount, 0);

  resetCanvasGifForTests();
  injectCanvasGifForTests("g2", frames(3, 40), { visible: true, animate: true });
  tickCanvasGifForTests(40);
  assert.equal(getCanvasGifSnapshot("g2")?.frameIndex, 1);
  setCanvasGifAnimate("g2", false);
  assert.equal(getCanvasGifSnapshot("g2")?.frameIndex, 0);
  assert.equal(getCanvasGifSnapshot("g2")?.status, "paused");
  const poster = getCanvasGifFrame("g2") as { __i?: number } | null;
  assert.equal(poster && poster.__i, 0);
  resetCanvasGifForTests();
  assert.equal(canvasGifEntryCount(), 0);
});

test("prefers-reduced-motion — пауза на постере, кадр не двигается", () => {
  stubMotion(true);
  resetCanvasGifForTests();
  injectCanvasGifForTests("rm", frames(4, 50), { visible: true, animate: true });
  assert.equal(getCanvasGifSnapshot("rm")?.status, "paused");
  tickCanvasGifForTests(50, 3);
  assert.equal(getCanvasGifSnapshot("rm")?.frameIndex, 0);
  resetCanvasGifForTests();
  stubMotion(false);
});

test("сверх лимита — статус heavy", () => {
  resetCanvasGifForTests();
  const poster = { width: 1, height: 1, close() {}, __poster: true } as unknown as ImageBitmap;
  injectCanvasGifForTests("heavy", [{ delayMs: 100, bitmap: poster }], { overLimit: true, visible: true, animate: true });
  const s = getCanvasGifSnapshot("heavy");
  assert.equal(s?.status, "heavy");
  assert.equal(s?.overLimit, true);
  resetCanvasGifForTests();
});

test("getCanvasGifSnapshot: ссылка стабильна, пока поля не менялись (useSyncExternalStore)", () => {
  stubMotion(false);
  resetCanvasGifForTests();
  injectCanvasGifForTests("stab", frames(3, 50), { visible: true, animate: true });
  const a = getCanvasGifSnapshot("stab");
  const b = getCanvasGifSnapshot("stab");
  assert.equal(a, b);
  tickCanvasGifForTests(50);
  const c = getCanvasGifSnapshot("stab");
  assert.notEqual(a, c);
  assert.equal(c?.frameIndex, 1);
  const d = getCanvasGifSnapshot("stab");
  assert.equal(c, d);
  resetCanvasGifForTests();
});
