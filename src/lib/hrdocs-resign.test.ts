import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  HR_TYPES,
  RESIGN_NOTICE_CALENDAR_DAYS,
  RESIGN_TYPE,
  addOfficeCalendarDays,
  defaultLastWorkingDay,
  hrApprovalTouchesEmployment,
  hrType,
  letterBody,
  ruDate,
  validateHrPayload,
} from "./hrdocs";
import { isGeneralDirector } from "./leaders";

test("тип resign есть в списке и не заменяет остальные", () => {
  const ids = HR_TYPES.map((t) => t.id);
  assert.equal(ids.filter((id) => id === RESIGN_TYPE).length, 1);
  for (const id of [
    "time_off",
    "day_swap",
    "unpaid_leave",
    "vacation",
    "study_leave",
    "sick",
    "late",
    "explainer",
    "memo",
    "remote",
  ]) {
    assert.ok(ids.includes(id), id);
  }
  const spec = hrType(RESIGN_TYPE);
  assert.equal(spec?.name, "Увольнение (по собственному желанию)");
  assert.deepEqual(spec?.fields, ["lastDay", "reason"]);
});

test("defaultLastWorkingDay: сегодня + 14 календарных дней (ст. 80 ТК РФ)", () => {
  assert.equal(RESIGN_NOTICE_CALENDAR_DAYS, 14);
  assert.equal(addOfficeCalendarDays("2026-12-02", 14), "2026-12-16");
  assert.equal(addOfficeCalendarDays("2026-02-16", 14), "2026-03-02");
  assert.equal(addOfficeCalendarDays("2025-12-20", 14), "2026-01-03");
  const now = new Date("2026-12-02T03:00:00+06:00");
  assert.equal(defaultLastWorkingDay(now), "2026-12-16");
  // ещё 2 декабря по Омску
  const late = new Date("2026-12-02T23:30:00+06:00");
  assert.equal(defaultLastWorkingDay(late), "2026-12-16");
  // уже 3 декабря по Омску
  const next = new Date("2026-12-02T23:30:00+05:00");
  assert.equal(defaultLastWorkingDay(next), "2026-12-17");
});

test("validateHrPayload: дата, прошлое, основание", () => {
  const now = new Date("2026-12-02T12:00:00+06:00");
  assert.equal(validateHrPayload("time_off", {}, now), null);
  assert.equal(validateHrPayload("resign", { lastDay: "2026-12-16", reason: "по собственному желанию" }, now), null);
  assert.equal(validateHrPayload("resign", { lastDay: "2026-12-02", reason: "соглашение сторон" }, now), null);
  assert.equal(validateHrPayload("resign", { lastDay: "", reason: "текст" }, now), "Укажите дату последнего рабочего дня");
  assert.equal(validateHrPayload("resign", { lastDay: "32.12.2026", reason: "текст" }, now), "Укажите дату последнего рабочего дня");
  assert.equal(
    validateHrPayload("resign", { lastDay: "2026-12-01", reason: "текст" }, now),
    "Дата последнего рабочего дня не может быть в прошлом",
  );
  assert.equal(validateHrPayload("resign", { lastDay: "2026-12-16", reason: "  " }, now), "Укажите основание");
  assert.equal(
    validateHrPayload("resign", { lastDay: "2026-12-16", reason: "x".repeat(2001) }, now),
    "Основание слишком длинное",
  );
});

test("letterBody resign: дата и основание, без кадровых формулировок про блокировку", () => {
  const lines = letterBody("resign", { lastDay: "2026-12-16", reason: "по собственному желанию" });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /статьёй 80/);
  assert.match(lines[0], /Последний рабочий день — «16» декабря 2026 г\./);
  assert.equal(lines[1], "Основание: по собственному желанию.");
  assert.equal(ruDate("2026-12-16"), "«16» декабря 2026 г.");
});

test("согласование resign не трогает статус, доступ и обходной", () => {
  assert.equal(hrApprovalTouchesEmployment("resign"), false);
  assert.equal(hrApprovalTouchesEmployment("vacation"), false);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = [
    "app/api/hrdocs/route.ts",
    "app/api/hrdocs/[id]/route.ts",
    "lib/hr-submit.ts",
    "lib/hrdocs.ts",
  ];
  const forbidden = [
    /clearanceSheet\.create/,
    /status:\s*["']dismissed["']/,
    /prisma\.user\.update/,
    /deletedAt:\s*new Date/,
    /revokeCanvas/i,
    /UserSuspension/,
  ];
  for (const rel of files) {
    const src = readFileSync(path.join(root, rel), "utf8");
    for (const re of forbidden) {
      assert.equal(re.test(src), false, `${rel} matches ${re}`);
    }
  }
});

test("isGeneralDirector: только генеральный, не исполнительный", () => {
  assert.equal(isGeneralDirector({ position: { name: "Генеральный директор" } }), true);
  assert.equal(isGeneralDirector({ position: { name: "генеральный директор" } }), true);
  assert.equal(isGeneralDirector({ position: { name: "Исполнительный директор" } }), false);
  assert.equal(isGeneralDirector({ position: { name: "Директор" } }), false);
  assert.equal(isGeneralDirector({ position: { name: "Руководитель отдела" } }), false);
  assert.equal(isGeneralDirector({}), false);
});
