import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtOmsk } from "./canvas-time";

test("fmtOmsk: Asia/Omsk, дд.мм.гггг чч:мм", () => {
  assert.equal(fmtOmsk("2026-11-10T12:45:00Z"), "10.11.2026 18:45");
  assert.equal(fmtOmsk("2026-12-31T18:05:00Z"), "01.01.2027 00:05");
});
