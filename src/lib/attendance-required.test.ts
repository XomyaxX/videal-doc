import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ATTENDANCE_ROLE_EXEMPT_FROM,
  ROLES_EXEMPT_FROM_ATTENDANCE,
  isAttendanceRequired,
  isAttendanceRequiredInRange,
  onTimesheet,
  timesheetMissingCell,
} from "./presence";
import {
  ATTENDANCE_NOTICE_CHANNELS,
  ATTENDANCE_NOTICE_CHANNELS_IMPLEMENTED,
  dispatchAttendanceNotices,
} from "./attendance-notify";

const staff = { login: "ivanov", lastName: "Иванов", firstName: "Иван", roleCode: "employee" };
const accountant = { login: "emelyanova", lastName: "Емельянова", firstName: "Татьяна", roleCode: "accountant" };
const remote = { login: "home", lastName: "Удалённый", firstName: "Пётр", roleCode: "remote" };
const skipped = { login: "jludova", lastName: "Жлудова", firstName: "Ольга", roleCode: "accountant" };
const admin = { login: "admin", lastName: "Админ", firstName: "Системный", roleCode: "employee" };

test("ROLES_EXEMPT_FROM_ATTENDANCE включает бухгалтера — новую роль добавляют одной строкой", () => {
  assert.ok(ROLES_EXEMPT_FROM_ATTENDANCE.includes("accountant"));
  assert.equal(ATTENDANCE_ROLE_EXEMPT_FROM, "2026-11-13");
});

test("isAttendanceRequired: обычный сотрудник обязан отмечаться", () => {
  assert.equal(isAttendanceRequired(staff, "2026-11-12"), true);
  assert.equal(isAttendanceRequired(staff, "2026-11-13"), true);
  assert.equal(onTimesheet(staff, "2026-11-13"), true);
});

test("isAttendanceRequired: бухгалтер обязан до даты освобождения и не обязан начиная с неё", () => {
  assert.equal(isAttendanceRequired(accountant, "2026-11-12"), true);
  assert.equal(isAttendanceRequired(accountant, "2026-10-02"), true);
  assert.equal(isAttendanceRequired(accountant, "2026-11-13"), false);
  assert.equal(isAttendanceRequired(accountant, "2026-12-01"), false);
  assert.equal(isAttendanceRequiredInRange(accountant, "2026-11-01", "2026-11-30"), true);
  assert.equal(isAttendanceRequiredInRange(accountant, "2026-11-13", "2026-11-30"), false);
  assert.equal(isAttendanceRequiredInRange(staff, "2026-11-13", "2026-11-30"), true);
});

test("isAttendanceRequired: remote, admin и именной TIMESHEET_SKIP не зависят от даты", () => {
  assert.equal(isAttendanceRequired(remote, "2026-10-02"), false);
  assert.equal(isAttendanceRequired(remote, "2026-11-13"), false);
  assert.equal(isAttendanceRequired(admin, "2026-11-12"), false);
  assert.equal(isAttendanceRequired(skipped, "2026-11-12"), false);
  assert.equal(isAttendanceRequired(skipped, "2026-11-13"), false);
  assert.equal(
    isAttendanceRequired({ lastName: "Администратор", firstName: "Системы", roleCode: "employee" }, "2026-11-13"),
    false,
  );
});

test("роль бухгалтера без ФИО (как в дежурствах/журнале) освобождается только с даты, именной skip не подмешивается", () => {
  const roleOnly = { roleCode: "accountant" };
  assert.equal(isAttendanceRequired(roleOnly, "2026-11-12"), true);
  assert.equal(isAttendanceRequired(roleOnly, "2026-11-13"), false);
});

test("табель: до даты у бухгалтера «нет», с даты пусто; прошлый день не меняется", () => {
  const today = "2026-11-13";
  assert.deepEqual(timesheetMissingCell(accountant, "2026-11-12", today), { text: "нет", kind: "none" });
  assert.deepEqual(timesheetMissingCell(accountant, "2026-11-13", today), { text: "", kind: "empty" });
  assert.deepEqual(timesheetMissingCell(staff, "2026-11-13", today), { text: "нет", kind: "none" });
  assert.deepEqual(timesheetMissingCell(staff, "2026-11-20", today), { text: "", kind: "empty" });
});

test("mock каждого канала: бухгалтер не получает, обычный сотрудник получает", () => {
  assert.deepEqual(ATTENDANCE_NOTICE_CHANNELS, ["bell", "email", "push", "telegram", "max"]);
  assert.deepEqual(ATTENDANCE_NOTICE_CHANNELS_IMPLEMENTED, ["bell", "email", "push"]);
  const people = [accountant, staff];
  for (const channel of ATTENDANCE_NOTICE_CHANNELS) {
    const sent: string[] = [];
    const rec = dispatchAttendanceNotices(people, "2026-11-13", channel, (ch, u) => {
      sent.push(`${ch}:${u.login}`);
    });
    assert.deepEqual(
      rec.map((u) => u.login),
      ["ivanov"],
      `канал ${channel}: среди получателей не должно быть бухгалтера`,
    );
    assert.deepEqual(sent, [`${channel}:ivanov`]);
    const before: string[] = [];
    dispatchAttendanceNotices(people, "2026-11-12", channel, (ch, u) => before.push(`${ch}:${u.login}`));
    assert.deepEqual(before, [`${channel}:emelyanova`, `${channel}:ivanov`]);
  }
});
