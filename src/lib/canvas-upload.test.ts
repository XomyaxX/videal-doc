import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { receiveCanvasChunk, finishCanvasUpload } from "./canvas-upload";
import { CANVAS_CHUNK_BYTES, formatMb } from "./canvas-media";
import { streamFileResponse } from "./stream-file";

const root = mkdtempSync(path.join(tmpdir(), "cu-"));
process.env.FILE_ROOT = root;

function form(o: Record<string, string | Blob>) { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; }

test("formatMb: ГБ от 1024 МБ", () => {
  assert.equal(formatMb(5 * 1024 ** 3), "5 ГБ");
  assert.equal(formatMb(25 * 1024 ** 2), "25 МБ");
  assert.equal(formatMb(1.5 * 1024 ** 3), "1.5 ГБ");
});

test("куски по порядку → файл и sha256; не по порядку → 409; больше лимита → 413", async () => {
  const data = Buffer.alloc(CANVAS_CHUNK_BYTES * 2 + 123, 7); data[5] = 1;
  const parts = [data.subarray(0, CANVAS_CHUNK_BYTES), data.subarray(CANVAS_CHUNK_BYTES, 2 * CANVAS_CHUNK_BYTES), data.subarray(2 * CANVAS_CHUNK_BYTES)];
  const base = { uploadId: "u1", chunkTotal: "3", size: String(data.length), fileName: "a.bin", mime: "" };
  assert.equal(await receiveCanvasChunk("usr", form({ ...base, chunkIndex: "0", chunk: new Blob([parts[0]]) }), 5 * 1024 ** 3, "big"), null);
  await assert.rejects(receiveCanvasChunk("usr", form({ ...base, chunkIndex: "2", chunk: new Blob([parts[2]]) }), 5 * 1024 ** 3, "big"), /по порядку/);
  // после ошибки порядок прежний: следующий ожидаемый — 1
  assert.equal(await receiveCanvasChunk("usr", form({ ...base, chunkIndex: "1", chunk: new Blob([parts[1]]) }), 5 * 1024 ** 3, "big"), null);
  const u = await receiveCanvasChunk("usr", form({ ...base, chunkIndex: "2", chunk: new Blob([parts[2]]) }), 5 * 1024 ** 3, "big");
  assert.ok(u);
  assert.equal(u!.size, data.length);
  assert.equal(u!.sha256, createHash("sha256").update(data).digest("hex"));
  assert.ok(readFileSync(u!.path).equals(data));
  assert.ok(u!.path.startsWith(path.join(root, "tmp-canvas")));
  await finishCanvasUpload(u);
  assert.equal(existsSync(u!.dir), false);
  await assert.rejects(receiveCanvasChunk("usr", form({ uploadId: "u2", chunkTotal: "400", size: String(6 * 1024 ** 3), fileName: "b", mime: "", chunkIndex: "0", chunk: new Blob([parts[2]]) }), 5 * 1024 ** 3, "Файл больше 5 ГБ"), (e: Error & { status?: number }) => e.status === 413 && /5 ГБ/.test(e.message));
});

test("streamFileResponse: 200 целиком, 206 Range, 416 вне файла", async () => {
  const f = path.join(root, "s.bin"); writeFileSync(f, Buffer.from("0123456789"));
  const full = streamFileResponse(f, 10, { "Content-Type": "application/octet-stream" }, null);
  assert.equal(full.status, 200); assert.equal(await full.text(), "0123456789");
  const part = streamFileResponse(f, 10, {}, "bytes=2-4");
  assert.equal(part.status, 206); assert.equal(part.headers.get("content-range"), "bytes 2-4/10"); assert.equal(await part.text(), "234");
  const tail = streamFileResponse(f, 10, {}, "bytes=-3"); assert.equal(await tail.text(), "789");
  assert.equal(streamFileResponse(f, 10, {}, "bytes=20-").status, 416);
});

test("dbSize: полный размер ≥ 2 ГБ без обрезки", async () => {
  const { dbSize, DB_INT_MAX } = await import("./canvas-upload");
  const fiveGb = 5 * 1024 ** 3;
  assert.equal(dbSize(fiveGb), fiveGb);
  assert.ok(fiveGb > DB_INT_MAX);
  assert.equal(dbSize(1024), 1024);
});
