import assert from "node:assert/strict";
import test from "node:test";
import { canExportNotice123, upcomingNotices } from "./notice-123";
import type { VacationPerson } from "./types";

const people: (VacationPerson & { status?: string })[] = [
  { userId: "u1", name: "Активный А. А.", hireYmd: "2020-01-15", allowance: 28, position: "оператор", department: "", personnelNumber: "", lastName: "Активный", firstName: "А", middleName: "А", status: "active" },
  { userId: "u2", name: "Уволенный У. У.", hireYmd: "2020-01-15", allowance: 28, position: "", department: "", personnelNumber: "", lastName: "Уволенный", firstName: "У", middleName: "У", status: "dismissed" },
];

test("список на 3 недели: только активные, чья часть начинается в окне", () => {
  const items = upcomingNotices({
    todayYmd: "2027-06-01",
    people,
    periods: [
      { id: "p1", userId: "u1", startYmd: "2027-06-15", endYmd: "2027-06-28" },
      { id: "p2", userId: "u1", startYmd: "2027-08-01", endYmd: "2027-08-14" },
      { id: "p3", userId: "u2", startYmd: "2027-06-10", endYmd: "2027-06-23" },
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].periodId, "p1");
  assert.equal(items[0].notifyByYmd, "2027-06-01");
  assert.equal(items[0].overdue, false);
});

test("выгрузка уведомления только кадровику по утверждённому графику", () => {
  assert.equal(canExportNotice123({ canManage: true, status: "approved" }).ok, true);
  assert.equal(canExportNotice123({ canManage: false, status: "approved" }).ok, false);
  assert.equal(canExportNotice123({ canManage: true, status: "collecting" }).ok, false);
});
