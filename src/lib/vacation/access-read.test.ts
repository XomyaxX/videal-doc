import assert from "node:assert/strict";
import test from "node:test";
import { canReadSchedule, redactViewForMember } from "./access";
import type { VacationView } from "./types";

const hr = { id: "hr", roleCode: "staff", permissions: ["hrdocs.review"] };
const boss = { id: "sa", roleCode: "superadmin", permissions: [] };
const me = { id: "u1", roleCode: "staff", permissions: [] };
const stranger = { id: "u9", roleCode: "staff", permissions: ["docs.view"] };

test("читать график: кадровик и суперадмин — всегда, участник — да, чужой — нет", () => {
  assert.equal(canReadSchedule(hr, ["u1"]), true);
  assert.equal(canReadSchedule(boss, []), true);
  assert.equal(canReadSchedule(me, ["u1", "u2"]), true);
  assert.equal(canReadSchedule(stranger, ["u1", "u2"]), false);
});

test("участник не видит табельные номера, даты приёма и журнал коллег", () => {
  const person = (userId: string) => ({
    userId, name: userId, position: "", department: "", personnelNumber: `T-${userId}`, lastName: userId, firstName: "", middleName: "",
    hireYmd: "2020-01-10", allowance: 28, priorUsed: 3,
  });
  const view = {
    id: "s", people: [person("u1"), person("u2")], periods: [{ id: "p", userId: "u2", startYmd: "2027-04-01", endYmd: "2027-04-14", agreedEarly: false, source: "manual" }],
    changes: [{ id: "c", actorName: "hr", targetUserId: "u2", action: "x", beforeJson: "", afterJson: "", createdAt: "" }],
  } as unknown as VacationView;
  const out = redactViewForMember(view, "u1");
  const mine = out.people.find((p) => p.userId === "u1")!;
  const other = out.people.find((p) => p.userId === "u2")!;
  assert.equal(mine.personnelNumber, "T-u1");
  assert.equal(mine.hireYmd, "2020-01-10");
  assert.equal(other.personnelNumber, "");
  assert.equal(other.hireYmd, null);
  assert.equal(other.priorUsed, undefined);
  assert.equal(out.changes.length, 0);
  assert.equal(out.periods.length, 1, "полоски коллег остаются для ленты и лимита");
});
