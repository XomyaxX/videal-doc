import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { streamFileResponse } from "./stream-file";

let dir = "";
let abs = "";
const body = Buffer.from("0123456789abcdefghijklmnopqrstuvwxyz");

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "stream-file-"));
  abs = path.join(dir, "f.bin");
  await writeFile(abs, body);
});
after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function read(res: Response) {
  return Buffer.from(await res.arrayBuffer());
}

test("без Range — 200 и Accept-Ranges", async () => {
  const res = streamFileResponse(abs, body.length, { "Content-Type": "video/mp4" }, null);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("accept-ranges"), "bytes");
  assert.equal(res.headers.get("content-length"), String(body.length));
  assert.equal((await read(res)).equals(body), true);
});

test("bytes=0-3 — 206 и Content-Range", async () => {
  const res = streamFileResponse(abs, body.length, { "Content-Type": "video/mp4" }, "bytes=0-3");
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), `bytes 0-3/${body.length}`);
  assert.equal(res.headers.get("content-length"), "4");
  assert.equal((await read(res)).toString(), "0123");
});

test("суффикс и 416", async () => {
  const a = streamFileResponse(abs, body.length, {}, "bytes=-4");
  assert.equal(a.status, 206);
  assert.equal((await read(a)).toString(), "wxyz");
  const b = streamFileResponse(abs, body.length, {}, "bytes=9999-");
  assert.equal(b.status, 416);
  assert.equal(b.headers.get("content-range"), `bytes */${body.length}`);
});
