import assert from "node:assert/strict";
import { test } from "node:test";
import { asSize, dbSize, DB_INT_MAX, installBigIntJson } from "./file-size";

test("dbSize больше не обрезает до 2^31−1", () => {
  const fiveGb = 5 * 1024 ** 3;
  assert.equal(dbSize(fiveGb), fiveGb);
  assert.equal(dbSize(1024), 1024);
  assert.ok(fiveGb > DB_INT_MAX);
});

test("asSize: bigint и строки → Number для JSON/UI", () => {
  const fiveGb = 5 * 1024 ** 3;
  assert.equal(asSize(BigInt(fiveGb)), fiveGb);
  assert.equal(asSize(String(fiveGb)), fiveGb);
  assert.equal(asSize(2147483647), 2147483647);
  assert.equal(asSize(null), 0);
});

test("JSON.stringify(bigint) после installBigIntJson даёт число", () => {
  installBigIntJson();
  const fiveGb = 5 * 1024 ** 3;
  assert.equal(JSON.stringify({ size: BigInt(fiveGb) }), JSON.stringify({ size: fiveGb }));
});
