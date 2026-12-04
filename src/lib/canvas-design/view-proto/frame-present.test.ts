import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, defaultNode, type NodeData } from "@/lib/canvas-ydoc";
import { FRAME_PRESETS } from "./frame-presets";
import {
  SCROLL_EXTRA_MAX,
  chromeInsets,
  contentBoundsInFrame,
  deviceChrome,
  fitFrame,
  frameDevicePatch,
  frameIsUpright,
  frameOverflowPatch,
  panScroll,
  readFrameDevice,
  readFrameOverflow,
  scrollLimits,
  scrollStart,
  scrollStyle,
  stageShift,
  stageSize,
} from "./frame-present";

test("прокрутка: пустое и чужое читается как нет, запись стирает поле", () => {
  assert.equal(readFrameOverflow(undefined), "none");
  assert.equal(readFrameOverflow(null), "none");
  assert.equal(readFrameOverflow(""), "none");
  assert.equal(readFrameOverflow("нет"), "none");
  assert.equal(readFrameOverflow(1), "none");
  assert.equal(readFrameOverflow("vertical"), "vertical");
  assert.equal(readFrameOverflow("horizontal"), "horizontal");
  assert.equal(readFrameOverflow("both"), "both");
  assert.deepEqual(frameOverflowPatch("both"), { frameOverflow: "both" });
  assert.deepEqual(frameOverflowPatch("none"), { frameOverflow: undefined });
  assert.deepEqual(frameOverflowPatch(""), { frameOverflow: undefined });
  assert.deepEqual(Object.keys(frameOverflowPatch("vertical")), ["frameOverflow"]);
});

test("устройство показа — id пресета, без ширины и высоты", () => {
  assert.equal(readFrameDevice(undefined), null);
  assert.equal(readFrameDevice("  iphone-16  "), "iphone-16");
  assert.equal(readFrameDevice("pixel"), null);
  assert.deepEqual(frameDevicePatch("ipad"), { frameDevice: "ipad" });
  assert.deepEqual(frameDevicePatch(""), { frameDevice: undefined });
  assert.deepEqual(frameDevicePatch("нет"), { frameDevice: undefined });
  const patch = frameDevicePatch("macbook");
  assert.equal("w" in patch, false);
  assert.equal("h" in patch, false);
  for (const preset of FRAME_PRESETS) {
    const chrome = deviceChrome(preset.id);
    assert.equal(chrome.presetId, preset.id);
    assert.equal(chrome.label, preset.label);
    assert.notEqual(chrome.kind, "none");
  }
  assert.equal(deviceChrome("iphone-16-pro-max").kind, "phone");
  assert.equal(deviceChrome("android").kind, "phone");
  assert.equal(deviceChrome("ipad-pro-11").kind, "tablet");
  assert.equal(deviceChrome("desktop").kind, "laptop");
  assert.equal(deviceChrome("watch-45").kind, "watch");
  assert.equal(deviceChrome("watch-41").kind, "watch");
  assert.deepEqual(deviceChrome(null), { kind: "none", presetId: null, label: "" });
  assert.deepEqual(chromeInsets("none"), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.ok(chromeInsets("phone").top > 0);
  assert.ok(chromeInsets("laptop").bottom > chromeInsets("laptop").top);
});

test("пределы прокрутки только по включённым осям", () => {
  const frame = { w: 100, h: 80 };
  const content = { x: -20, y: 0, w: 120, h: 140 };
  assert.deepEqual(scrollLimits("none", frame, content), { minX: 0, maxX: 0, minY: 0, maxY: 0 });
  assert.deepEqual(scrollLimits("vertical", frame, content), { minX: 0, maxX: 0, minY: 0, maxY: 60 });
  assert.deepEqual(scrollLimits("horizontal", frame, content), { minX: -20, maxX: 0, minY: 0, maxY: 0 });
  assert.deepEqual(scrollLimits("both", frame, content), { minX: -20, maxX: 0, minY: 0, maxY: 60 });
  assert.deepEqual(scrollLimits("both", frame, { x: 0, y: 0, w: 100, h: 80 }), { minX: 0, maxX: 0, minY: 0, maxY: 0 });
  assert.deepEqual(scrollStyle("vertical"), { overflowX: "hidden", overflowY: "auto" });
  assert.deepEqual(scrollStyle("none"), { overflowX: "hidden", overflowY: "hidden" });
  assert.deepEqual(scrollStyle("both"), { overflowX: "auto", overflowY: "auto" });
});

test("жест прокрутки и стартовый сдвиг к углу фрейма", () => {
  const max = { left: 100, top: 80 };
  assert.deepEqual(panScroll({ left: 20, top: 40 }, { x: 5, y: -10 }, "both", max), { left: 15, top: 50 });
  assert.deepEqual(panScroll({ left: 20, top: 40 }, { x: 5, y: -10 }, "vertical", max), { left: 20, top: 50 });
  assert.deepEqual(panScroll({ left: 5, top: 5 }, { x: 30, y: 0 }, "horizontal", { left: 10, top: 0 }), { left: 0, top: 5 });
  assert.deepEqual(scrollStart({ x: -20, y: 0 }, 2), { left: 40, top: 0 });
  assert.deepEqual(scrollStart({ x: 0, y: 0 }, 2), { left: 0, top: 0 });
  assert.deepEqual(stageShift(100, 50, 2), { x: -200, y: -100 });
  assert.equal(stageSize(100, 2, 200), 200);
  assert.equal(stageSize(250, 2, 200), 500);
  assert.equal(stageSize(100.2, 1, 100), 100);
});

test("фрейм вписывается в окно, корпус уменьшает масштаб и не сдвигает центр", () => {
  const bare = fitFrame({ w: 200, h: 100 }, { w: 1000, h: 800 }, chromeInsets("none"), 32);
  assert.equal(bare.scale, 936 / 200);
  assert.equal(bare.screenW, 936);
  assert.equal(bare.screenH, 468);
  assert.equal(bare.left, 32);
  assert.equal(bare.top, 166);
  const phone = fitFrame({ w: 200, h: 100 }, { w: 1000, h: 800 }, chromeInsets("phone"), 32);
  assert.ok(phone.scale < bare.scale);
  assert.equal(phone.outerW, phone.screenW + 24);
  assert.equal(phone.outerH, phone.screenH + 36);
  assert.equal(phone.left, (1000 - phone.outerW) / 2);
  assert.equal(phone.top, (800 - phone.outerH) / 2);
  const tiny = fitFrame({ w: 200, h: 100 }, { w: 40, h: 40 }, chromeInsets("none"), 32);
  assert.equal(tiny.scale, 0.01);
});

test("ровный поворот — около нуля", () => {
  assert.equal(frameIsUpright(0), true);
  assert.equal(frameIsUpright(0.4), true);
  assert.equal(frameIsUpright(-0.2), true);
  assert.equal(frameIsUpright(360), true);
  assert.equal(frameIsUpright(1), false);
  assert.equal(frameIsUpright(90), false);
  assert.equal(frameIsUpright(180), false);
});

test("содержимое фрейма в его координатах: вылет, скрытое, вложение и предел", () => {
  const page = defaultNode("page", { id: "p", w: 0, h: 0 });
  const frame = defaultNode("frame", { id: "f", parentId: "p", x: 100, y: 50, w: 200, h: 100 });
  const below = defaultNode("rect", { id: "r", parentId: "f", x: 10, y: 180, w: 40, h: 30 });
  const hidden = defaultNode("rect", { id: "h", parentId: "f", x: -500, y: -500, w: 10, h: 10, visible: false });
  const group = defaultNode("group", { id: "g", parentId: "f", x: 20, y: 30, w: 10, h: 10 });
  const nested = defaultNode("rect", { id: "n", parentId: "g", x: 0, y: 0, w: 5, h: 400 });
  const nodes: Record<string, NodeData> = { p: page, f: frame, r: below, h: hidden, g: group, n: nested };
  const box = contentBoundsInFrame(buildIndex(nodes), "f");
  assert.equal(box.x, 0);
  assert.equal(box.y, 0);
  assert.equal(box.w, 200);
  assert.equal(box.h, 430);

  const left = defaultNode("rect", { id: "l", parentId: "f", x: -15, y: 0, w: 20, h: 10 });
  const stuck = contentBoundsInFrame(buildIndex({ p: page, f: frame, l: left }), "f");
  assert.equal(stuck.x, -15);
  assert.equal(stuck.w, 215);
  assert.equal(stuck.h, 100);

  const far = defaultNode("rect", { id: "far", parentId: "f", x: 0, y: 10000, w: 10, h: 10 });
  const capped = contentBoundsInFrame(buildIndex({ p: page, f: frame, far }), "f");
  assert.equal(capped.h, 100 + SCROLL_EXTRA_MAX);

  const turned = defaultNode("frame", { id: "t", parentId: "p", x: 0, y: 0, w: 80, h: 40, rotation: 90 });
  const inside = defaultNode("rect", { id: "in", parentId: "t", x: 0, y: 50, w: 10, h: 10 });
  const local = contentBoundsInFrame(buildIndex({ p: page, t: turned, in: inside }), "t");
  assert.equal(local.x, 0);
  assert.equal(local.y, 0);
  assert.equal(local.w, 80);
  assert.ok(local.h >= 60);

  const cover = defaultNode("group", { id: "cg", parentId: "f", x: 0, y: 0, w: 10, h: 10, visible: false });
  const buried = defaultNode("rect", { id: "b", parentId: "cg", x: 0, y: 500, w: 10, h: 10, visible: true });
  const plain = contentBoundsInFrame(buildIndex({ p: page, f: frame, cg: cover, b: buried }), "f");
  assert.deepEqual(plain, { x: 0, y: 0, w: 200, h: 100 });
});
