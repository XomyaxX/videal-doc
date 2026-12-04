import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createCipheriv, randomBytes } from "node:crypto";
import { Readable } from "node:stream";

const root = mkdtempSync(path.join(tmpdir(), "bu-"));
process.env.FILE_ROOT = root;

function form(o: Record<string, string | Blob>) { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; }
async function collect(r: Readable) { const parts: Buffer[] = []; for await (const c of r) parts.push(Buffer.from(c)); return Buffer.concat(parts); }

test("crmMaxUploadBytes: CRM_MAX_UPLOAD_MB важнее AppSettings, без него — как раньше", async () => {
  const { crmMaxUploadBytes } = await import("./big-upload");
  delete process.env.CRM_MAX_UPLOAD_MB;
  assert.equal(crmMaxUploadBytes({ maxUploadMb: 250 }), 250 * 1024 ** 2);
  assert.equal(crmMaxUploadBytes({ maxUploadMb: 250 }, 512), 512 * 1024 ** 2);
  assert.equal(crmMaxUploadBytes(null), 32 * 1024 ** 2);
  process.env.CRM_MAX_UPLOAD_MB = "5120";
  assert.equal(crmMaxUploadBytes({ maxUploadMb: 250 }), 5 * 1024 ** 3);
  delete process.env.CRM_MAX_UPLOAD_MB;
});

test("receiveChunk: поле file (чаты/встречи), куски по 4 МБ, 413 с понятным текстом, нет size → просьба обновить страницу", async () => {
  const { receiveChunk, finishUpload } = await import("./big-upload");
  const data = randomBytes(4 * 1024 * 1024 * 2 + 77);
  const C = 4 * 1024 * 1024;
  const base = { uploadId: "c1", chunkTotal: "3", size: String(data.length), name: "x.bin" };
  for (let i = 0; i < 3; i++) {
    const u = await receiveChunk({ userId: "u", form: form({ ...base, chunkIndex: String(i), file: new File([data.subarray(i * C, (i + 1) * C)], "x.bin") }), maxBytes: 5 * 1024 ** 3, subdir: "tmp-chat", chunkField: "file" });
    if (i < 2) assert.equal(u, null);
    else {
      assert.ok(u && readFileSync(u.path).equals(data) && u.name === "x.bin" && u.path.startsWith(path.join(root, "tmp-chat")));
      await finishUpload(u);
    }
  }
  await assert.rejects(
    receiveChunk({ userId: "u", form: form({ uploadId: "c2", chunkTotal: "400", size: String(6 * 1024 ** 3), chunkIndex: "0", chunk: new Blob([data.subarray(0, 10)]) }), maxBytes: 5 * 1024 ** 3, subdir: "tmp-upload" }),
    (e: Error & { status?: number }) => e.status === 413 && e.message === "Файл больше 5 ГБ: можно загрузить до 5 ГБ",
  );
  await assert.rejects(
    receiveChunk({ userId: "u", form: form({ uploadId: "c3", chunkTotal: "2", chunkIndex: "0", chunk: new Blob([data.subarray(0, 10)]) }), maxBytes: 5 * 1024 ** 3, subdir: "tmp-upload" }),
    /обновите страницу/,
  );
});

test("formFileEntries: File и staged:<uuid>, мусорные строки отбрасываются", async () => {
  const { formFileEntries } = await import("./big-upload");
  const f = new FormData();
  f.append("file", new File([Buffer.from("x")], "a.pdf"));
  f.append("files", "staged:0f0e0d0c-0b0a-4908-8706-050403020100");
  f.append("files", "staged:../../etc/passwd");
  f.append("files", new File([], "empty.pdf"));
  const e = formFileEntries(f, "file", "files");
  assert.equal(e.length, 2);
  assert.equal(typeof e[1], "string");
});

test("чат: потоковая расшифровка целиком (GCM) и диапазона (CTR) совпадают с исходником", async () => {
  const { decryptBlobRange, decryptBlobStream, parseRange } = await import("./chat-blob-stream");
  const dek = randomBytes(32);
  const iv = randomBytes(12);
  const plain = randomBytes(1_000_003);
  const c = createCipheriv("aes-256-gcm", dek, iv);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  const ivB64 = Buffer.concat([iv, c.getAuthTag()]).toString("base64");
  const abs = path.join(root, "blob.bin");
  writeFileSync(abs, enc);
  assert.ok((await collect(decryptBlobStream(dek, ivB64, abs))).equals(plain));
  for (const [s, e] of [[0, 15], [1, 1], [17, 4096], [999_990, 1_000_002], [123_457, 654_321]]) {
    assert.ok((await collect(decryptBlobRange(dek, ivB64, abs, s, e))).equals(plain.subarray(s, e + 1)), `range ${s}-${e}`);
  }
  assert.deepEqual(parseRange("bytes=10-", 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange("bytes=-5", 100), { start: 95, end: 99 });
  assert.equal(parseRange("bytes=200-", 100), "bad");
  assert.equal(parseRange(null, 100), null);
  // подмена шифротекста → поток GCM обрывается ошибкой
  enc[5] ^= 1; writeFileSync(abs, enc);
  await assert.rejects(collect(decryptBlobStream(dek, ivB64, abs)));
});

test("tooBigText и подписи", async () => {
  const { tooBigText, CRM_UPLOAD_LABEL } = await import("./upload-limits");
  assert.equal(tooBigText(5 * 1024 ** 3), "Файл больше 5 ГБ: можно загрузить до 5 ГБ");
  assert.equal(CRM_UPLOAD_LABEL, "до 5 ГБ");
});
