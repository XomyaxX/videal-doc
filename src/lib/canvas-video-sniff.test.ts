import assert from "node:assert/strict";
import { test } from "node:test";
import { sniffMedia, acceptList } from "@videal-doc/canvas-assets/core";
import { isCanvasVideoFile } from "./canvas-media";

function ftyp(major: string, compat: string[] = []) {
  const rest = Buffer.concat([Buffer.from("ftyp"), Buffer.from(major), Buffer.alloc(4), ...compat.map((c) => Buffer.from(c))]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4 + rest.length, 0);
  return Buffer.concat([size, rest]);
}

test("бренд qt  (настоящий MOV) теперь kind=video, MIME video/quicktime", () => {
  const r = sniffMedia(ftyp("qt  "), "clip.mov");
  assert.equal(r.mime, "video/quicktime");
  assert.equal(r.kind, "video");
  assert.equal(r.ext, ".mov");
});

test("mp42 по-прежнему video/mp4", () => {
  const r = sniffMedia(ftyp("mp42", ["mp42", "isom"]), "a.mp4");
  assert.equal(r.mime, "video/mp4");
  assert.equal(r.kind, "video");
});

test("acceptList с видео включает MOV", () => {
  const a = acceptList({ gif: true, heic: true, svg: true, video: true });
  assert.ok(a.mimes.includes("video/quicktime"));
  assert.ok(a.extensions.includes(".mov"));
  assert.ok(a.inputAccept.includes(".mov"));
});

test("isCanvasVideoFile: mp4/webm/mov по MIME и расширению", () => {
  assert.ok(isCanvasVideoFile({ type: "video/mp4", name: "a" }));
  assert.ok(isCanvasVideoFile({ type: "video/quicktime", name: "a" }));
  assert.ok(isCanvasVideoFile({ type: "", name: "запись.MOV" }));
  assert.ok(isCanvasVideoFile({ type: "", name: "a.webm" }));
  assert.ok(!isCanvasVideoFile({ type: "image/png", name: "a.png" }));
});
