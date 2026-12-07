import assert from "node:assert/strict";
import test from "node:test";
import { addPeriodToUser } from "./gestures";
import type { PeriodDraft } from "./types";

test("на пустую строку можно добавить часть отпуска", () => {
  const periods: PeriodDraft[] = [{ id: "a", userId: "u1", startYmd: "2027-04-01", endYmd: "2027-04-14", source: "manual" }];
  const next = addPeriodToUser(periods, { userId: "u2", startYmd: "2027-06-01", endYmd: "2027-06-14", source: "manual" });
  const mine = next.filter((p) => p.userId === "u2");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].startYmd, "2027-06-01");
  assert.equal(mine[0].endYmd, "2027-06-14");
  assert.equal(next.filter((p) => p.userId === "u1").length, 1);
});

test("перетаскивание в обратную сторону нормализует границы", () => {
  const next = addPeriodToUser([], { userId: "u1", startYmd: "2027-06-14", endYmd: "2027-06-01" });
  assert.equal(next[0].startYmd, "2027-06-01");
  assert.equal(next[0].endYmd, "2027-06-14");
});

test("новая часть, соприкасающаяся со своей, склеивается", () => {
  const periods: PeriodDraft[] = [{ id: "a", userId: "u1", startYmd: "2027-06-01", endYmd: "2027-06-14", source: "manual" }];
  const next = addPeriodToUser(periods, { userId: "u1", startYmd: "2027-06-15", endYmd: "2027-06-21" });
  const mine = next.filter((p) => p.userId === "u1");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].startYmd, "2027-06-01");
  assert.equal(mine[0].endYmd, "2027-06-21");
});
