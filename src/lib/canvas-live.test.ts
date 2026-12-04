import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_TTL_MS, livePeersCount, livePing, liveReset, parseLiveInput } from "./canvas-live";

test("live: разбор тела — только ожидаемые поля", () => {
  assert.equal(parseLiveInput(null), null);
  assert.equal(parseLiveInput({ tab: "x" }), null);
  assert.equal(parseLiveInput({ tab: "../../etc" }), null);
  const p = parseLiveInput({ tab: "tab_123456", pointer: { x: 1, y: 2, tool: "zzz" }, button: "down", selected: ["a", 5, "b"], editing: true });
  assert.deepEqual(p, { tab: "tab_123456", pointer: { x: 1, y: 2, tool: "pointer" }, button: "down", selected: ["a", "b"], editing: true, leave: false, viewport: null, following: null });
  assert.equal(parseLiveInput({ tab: "tab_123456", pointer: { x: Infinity, y: 2 } })!.pointer, null);
  assert.equal(parseLiveInput({ tab: "tab_123456", selected: Array.from({ length: 500 }, (_, i) => `e${i}`) })!.selected.length, 200);
});

test("live: две сессии видят друг друга, своя вкладка не возвращается, TTL и leave", () => {
  liveReset();
  const a = parseLiveInput({ tab: "tabAAAAAA", pointer: { x: 10, y: 20 } })!;
  const b = parseLiveInput({ tab: "tabBBBBBB" })!;
  assert.deepEqual(livePing("f1", { id: "u1", name: "Гирсов" }, a, 1000), []);
  const seenByB = livePing("f1", { id: "u2", name: "Радле" }, b, 1100);
  assert.equal(seenByB.length, 1);
  assert.equal(seenByB[0].name, "Гирсов");
  assert.deepEqual(seenByB[0].pointer, { x: 10, y: 20, tool: "pointer" });
  const seenByA = livePing("f1", { id: "u1", name: "Гирсов" }, a, 1200);
  assert.deepEqual(seenByA.map((p) => p.name), ["Радле"]);
  // другой файл — отдельно
  assert.deepEqual(livePing("f2", { id: "u3", name: "X" }, a, 1200), []);
  // TTL: B пропал
  assert.deepEqual(livePing("f1", { id: "u1", name: "Гирсов" }, a, 1200 + LIVE_TTL_MS + 1), []);
  // leave: B уходит, A остаётся
  livePing("f1", { id: "u1", name: "Гирсов" }, a, 20_000);
  livePing("f1", { id: "u2", name: "Радле" }, b, 20_000);
  assert.equal(livePeersCount("f1", 20_000), 2);
  livePing("f1", { id: "u2", name: "Радле" }, { ...b, leave: true }, 20_001);
  assert.equal(livePeersCount("f1", 20_002), 1);
  liveReset();
});
