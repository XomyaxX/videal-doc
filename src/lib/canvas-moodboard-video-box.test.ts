import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isRenderableExcalidrawImageMime,
  moodboardVideoOverlayBox,
  videoPlaceholderDataURL,
} from "./canvas-moodboard-video-box";

const el = { x: 80, y: 40, width: 640, height: 360 };

test("без смещения, зума и скролла бокс совпадает с элементом", () => {
  const box = moodboardVideoOverlayBox(el, { scrollX: 0, scrollY: 0, zoom: 1 }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.deepEqual(box, { x: 80, y: 40, w: 640, h: 360, angle: 0 });
});

test("scroll Excalidraw: экран = (мир + scroll) · zoom", () => {
  const box = moodboardVideoOverlayBox(el, { scrollX: 200, scrollY: -10, zoom: 1 }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.equal(box.x, 280);
  assert.equal(box.y, 30);
});

test("zoom масштабирует положение и размер", () => {
  const box = moodboardVideoOverlayBox(el, { scrollX: 0, scrollY: 0, zoom: 2 }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.deepEqual(box, { x: 160, y: 80, w: 1280, h: 720, angle: 0 });
});

test("смещение контейнера Excalidraw относительно offsetParent оверлея", () => {
  // контейнер сцены на 48px ниже и 12px правее offsetParent (шапка CRM / панель)
  const box = moodboardVideoOverlayBox(
    el,
    { scrollX: 0, scrollY: 0, zoom: 1 },
    { left: 100, top: 80 },
    { left: 88, top: 32 },
  );
  assert.equal(box.x, 80 + 12);
  assert.equal(box.y, 40 + 48);
  assert.equal(box.w, 640);
  assert.equal(box.h, 360);
});

test("scroll + zoom + offset вместе", () => {
  const box = moodboardVideoOverlayBox(
    { x: 80, y: 80, width: 640, height: 360 },
    { scrollX: 120, scrollY: 40, zoom: 0.5 },
    { left: 0, top: 48 },
    { left: 0, top: 0 },
  );
  assert.equal(box.x, (80 + 120) * 0.5 + 0);
  assert.equal(box.y, (80 + 40) * 0.5 + 48);
  assert.equal(box.w, 320);
  assert.equal(box.h, 180);
});

test("поворот передаётся в радианах", () => {
  const ang = Math.PI / 6;
  const box = moodboardVideoOverlayBox({ ...el, angle: ang }, { scrollX: 0, scrollY: 0, zoom: 1 }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.equal(box.angle, ang);
});

test("нулевой или нечисловой zoom не ломает расчёт", () => {
  const a = moodboardVideoOverlayBox(el, { scrollX: 0, scrollY: 0, zoom: 0 }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.equal(a.x, 80);
  assert.equal(a.w, 640);
  const b = moodboardVideoOverlayBox(el, { scrollX: 0, scrollY: 0, zoom: Number.NaN }, { left: 0, top: 0 }, { left: 0, top: 0 });
  assert.equal(b.w, 640);
});

test("плашка «Видео» — SVG data URL", () => {
  const url = videoPlaceholderDataURL(320, 180);
  assert.match(url, /^data:image\/svg\+xml/);
  const svg = decodeURIComponent(url.split(",", 2)[1] ?? "");
  assert.match(svg, /<svg /);
  assert.match(svg, />Видео</);
  assert.match(svg, /width="320"/);
  assert.match(svg, /height="180"/);
  assert.equal(isRenderableExcalidrawImageMime("image/svg+xml"), true);
  assert.equal(isRenderableExcalidrawImageMime("image/png"), true);
  assert.equal(isRenderableExcalidrawImageMime("video/mp4"), false);
  assert.equal(isRenderableExcalidrawImageMime(""), false);
});
