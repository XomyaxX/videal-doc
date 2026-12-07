import assert from "node:assert/strict";
import test from "node:test";
import { applyConfirmSoft } from "./agreed-early";
import type { PeriodDraft } from "./types";

function p(startYmd: string, endYmd: string, agreedEarly = false): PeriodDraft {
  return { userId: "u1", startYmd, endYmd, agreedEarly, source: "manual" };
}

test("confirmSoft ставит agreedEarly только ранним частям", () => {
  // приём 01.09.2026 → право с 01.03.2027
  const next = applyConfirmSoft(
    [p("2027-02-01", "2027-02-14", false), p("2027-07-01", "2027-07-14", false)],
    "2026-09-01",
  );
  assert.equal(next[0].agreedEarly, true);
  assert.equal(next[1].agreedEarly, false);
});

test("confirmSoft не оставляет agreedEarly на поздней части, даже если клиент прислал true", () => {
  const next = applyConfirmSoft(
    [p("2027-02-01", "2027-02-14", true), p("2027-07-01", "2027-07-14", true)],
    "2026-09-01",
  );
  assert.equal(next[0].agreedEarly, true);
  assert.equal(next[1].agreedEarly, false);
});

test("без даты приёма agreedEarly не ставится", () => {
  const next = applyConfirmSoft([p("2027-02-01", "2027-02-14", true)], null);
  assert.equal(next[0].agreedEarly, false);
});
