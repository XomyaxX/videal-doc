import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, unzipStored, zipFiles } from "./zip-pack";

test("CRC32 контрольного вектора", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("ZIP store: два файла, кириллица в имени, байты и CRC на месте", () => {
  const a = new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1\" height=\"1\"></svg>");
  const b = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const zip = zipFiles([
    { name: "Макет@2x.svg", data: a },
    { name: "Второй.png", data: b },
  ]);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  const files = unzipStored(zip);
  assert.equal(files.length, 2);
  assert.equal(files[0].name, "Макет@2x.svg");
  assert.deepEqual(files[0].data, a);
  assert.equal(files[1].name, "Второй.png");
  assert.deepEqual(files[1].data, b);
});

test("пустой ZIP открывается и не содержит файлов", () => {
  assert.deepEqual(unzipStored(zipFiles([])), []);
});
