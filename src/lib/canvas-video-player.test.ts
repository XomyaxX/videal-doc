import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  activateCanvasVideo,
  attachCanvasVideo,
  formatVideoTime,
  getCanvasVideoState,
  pauseCanvasVideo,
  playCanvasVideo,
  resetCanvasVideoForTests,
  seekCanvasVideo,
  setCanvasVideoMuted,
  setCanvasVideoVolume,
  videoOriginalSrc,
  videoPosterSrc,
} from "./canvas-video-player";

afterEach(() => resetCanvasVideoForTests());

function fakeVideo(duration = 10) {
  const listeners = new Map<string, Set<() => void>>();
  const el = {
    currentTime: 0,
    duration,
    paused: true,
    volume: 1,
    muted: false,
    playbackRate: 1,
    async play() {
      this.paused = false;
      listeners.get("play")?.forEach((fn) => fn());
    },
    pause() {
      this.paused = true;
      listeners.get("pause")?.forEach((fn) => fn());
    },
    addEventListener(ev: string, fn: () => void) {
      const s = listeners.get(ev) ?? new Set();
      s.add(fn);
      listeners.set(ev, s);
    },
    removeEventListener(ev: string, fn: () => void) {
      listeners.get(ev)?.delete(fn);
    },
  };
  return el as unknown as HTMLVideoElement;
}

test("formatVideoTime", () => {
  assert.equal(formatVideoTime(0), "0:00");
  assert.equal(formatVideoTime(65), "1:05");
  assert.equal(formatVideoTime(3661), "1:01:01");
});

test("src ролика — original, постер — без query", () => {
  assert.equal(videoOriginalSrc("c1", "a/b"), "/api/canvas/c1/assets/a%2Fb?original=1");
  assert.equal(videoPosterSrc("c1", "ab"), "/api/canvas/c1/assets/ab");
});

test("play / pause / seek держатся в одном состоянии", async () => {
  const el = fakeVideo(12);
  attachCanvasVideo("n1", el);
  activateCanvasVideo("n1");
  await playCanvasVideo("n1");
  let s = getCanvasVideoState();
  assert.equal(s.activeId, "n1");
  assert.equal(s.playingId, "n1");
  assert.equal(s.shared, false);
  assert.equal(s.hostClientId, null);
  seekCanvasVideo("n1", 4);
  assert.equal(el.currentTime, 4);
  assert.equal(getCanvasVideoState().t, 4);
  pauseCanvasVideo("n1");
  s = getCanvasVideoState();
  assert.equal(s.playingId, null);
  assert.equal(el.paused, true);
});

test("звук локальный: volume и mute применяются к элементу", () => {
  const el = fakeVideo();
  attachCanvasVideo("n1", el);
  setCanvasVideoVolume(0.4);
  assert.equal(el.volume, 0.4);
  assert.equal(el.muted, false);
  setCanvasVideoMuted(true);
  assert.equal(el.muted, true);
  setCanvasVideoVolume(0);
  assert.equal(el.muted, true);
});
