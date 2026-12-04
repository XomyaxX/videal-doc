import assert from "node:assert/strict";
import { test } from "node:test";
import { pushRecentFont, readRecentFonts, RECENT_FONTS_KEY, writeRecentFonts } from "./recent";

test("недавние: без учёта регистра, не длиннее 8", () => {
  let list = pushRecentFont([], "Manrope");
  list = pushRecentFont(list, "manrope");
  list = pushRecentFont(list, "Inter");
  assert.deepEqual(list, ["Inter", "manrope"]);
  for (let i = 0; i < 10; i++) list = pushRecentFont(list, `Font ${i}`);
  assert.equal(list.length, 8);
  assert.equal(list[0], "Font 9");
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) };
  writeRecentFonts(storage, list);
  assert.equal(readRecentFonts(storage).length, 8);
  mem.set(RECENT_FONTS_KEY, "нет");
  assert.deepEqual(readRecentFonts(storage), []);
});
