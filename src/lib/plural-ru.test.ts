import assert from "node:assert/strict";
import test from "node:test";
import { pluralRu } from "./plural-ru";

const PART: [string, string, string] = ["часть", "части", "частей"];

test("pluralRu: 1 / 21 часть, 2-4 части, 5+ и 11-14 частей", () => {
  const word = (n: number) => `${n} ${pluralRu(n, PART)}`;
  assert.equal(word(0), "0 частей");
  assert.equal(word(1), "1 часть");
  assert.equal(word(2), "2 части");
  assert.equal(word(3), "3 части");
  assert.equal(word(4), "4 части");
  assert.equal(word(5), "5 частей");
  assert.equal(word(11), "11 частей");
  assert.equal(word(12), "12 частей");
  assert.equal(word(13), "13 частей");
  assert.equal(word(14), "14 частей");
  assert.equal(word(21), "21 часть");
  assert.equal(word(22), "22 части");
  assert.equal(word(25), "25 частей");
  assert.equal(word(101), "101 часть");
  assert.equal(word(111), "111 частей");
  assert.equal(word(114), "114 частей");
});
