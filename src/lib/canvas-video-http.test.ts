import assert from "node:assert/strict";
import { test } from "node:test";
import { assetContentDisposition } from "./canvas-video-http";

test("видео всегда inline, даже original", () => {
  const d = assetContentDisposition("video/mp4", true, "Запись.mp4");
  assert.match(d, /^inline;/);
  assert.match(d, /filename\*=UTF-8''/);
  assert.equal(assetContentDisposition("video/quicktime", true, "a.mov").startsWith("inline;"), true);
  assert.equal(assetContentDisposition("video/webm", false, "a.webm").startsWith("inline;"), true);
});

test("не-видео исходник остаётся attachment, кроме GIF", () => {
  assert.equal(assetContentDisposition("image/heic", true, "p.heic").startsWith("attachment;"), true);
  assert.equal(assetContentDisposition("image/png", false, "p.png").startsWith("inline;"), true);
  assert.equal(assetContentDisposition("image/gif", true, "a.gif").startsWith("inline;"), true);
});
