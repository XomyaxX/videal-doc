import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  HR_DECIDABLE_STATUSES,
  HR_INBOX_STATUSES,
  HR_REVOCABLE_STATUSES,
  HR_STATUS,
  HR_SUBMITTABLE_STATUSES,
  HR_WITHDRAWN,
  RESIGN_SHORT_NOTICE_HINT,
  defaultLastWorkingDay,
  hrApprovalTouchesEmployment,
  hrStatusUpdateConflict,
  isResignShortNotice,
  revokeHrGuard,
  validateHrPayload,
} from "./hrdocs";

const now = new Date("2026-12-02T12:00:00+06:00");

test("подсказка short-notice: раньше today+14, не блокирует", () => {
  assert.equal(RESIGN_SHORT_NOTICE_HINT, "по согласованию с работодателем");
  assert.equal(defaultLastWorkingDay(now), "2026-12-16");
  assert.equal(isResignShortNotice("2026-12-16", now), false);
  assert.equal(isResignShortNotice("2026-12-17", now), false);
  assert.equal(isResignShortNotice("2026-12-15", now), true);
  assert.equal(isResignShortNotice("2026-12-02", now), true);
  assert.equal(isResignShortNotice("", now), false);
  assert.equal(isResignShortNotice("32.12.2026", now), false);
  // отправка с датой раньше +14, но не в прошлом — допускается
  assert.equal(validateHrPayload("resign", { lastDay: "2026-12-15", reason: "соглашение" }, now), null);
});

test("revokeHrGuard: автор в review — можно, чужой 403, не review — 409", () => {
  const row = { authorId: "author-1", status: "review" };
  assert.deepEqual(revokeHrGuard("author-1", row), { ok: true });
  const other = revokeHrGuard("manager-1", row);
  assert.equal(other.ok, false);
  if (!other.ok) {
    assert.equal(other.status, 403);
    assert.match(other.error, /чужое/);
  }
  for (const status of ["draft", "signed", "accepted", "rejected", "rework", "withdrawn"]) {
    const r = revokeHrGuard("author-1", { authorId: "author-1", status });
    assert.equal(r.ok, false, status);
    if (!r.ok) assert.equal(r.status, 409, status);
  }
});

test("withdrawn — терминальный статус в коде, не в очереди руководителя", () => {
  assert.equal(HR_WITHDRAWN, "withdrawn");
  assert.equal(HR_STATUS.withdrawn.label, "Отозвано");
  assert.equal(HR_INBOX_STATUSES.includes("withdrawn" as (typeof HR_INBOX_STATUSES)[number]), false);
  assert.deepEqual([...HR_INBOX_STATUSES], ["review", "accepted", "rejected", "rework"]);
  assert.deepEqual([...HR_REVOCABLE_STATUSES], ["review"]);
  assert.deepEqual([...HR_DECIDABLE_STATUSES], ["review"]);
  assert.deepEqual([...HR_SUBMITTABLE_STATUSES], ["draft", "signed", "rework"]);
  assert.match(hrStatusUpdateConflict("withdraw"), /на рассмотрении/);
});

test("отзыв не трогает статус сотрудника и обходной, писем нет", () => {
  assert.equal(hrApprovalTouchesEmployment("resign"), false);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const route = readFileSync(path.join(root, "app/api/hrdocs/[id]/route.ts"), "utf8");
  const status = readFileSync(path.join(root, "lib/hrdocs-status.ts"), "utf8");
  assert.match(route, /action === "withdraw"/);
  assert.match(route, /revokeHrGuard/);
  assert.match(route, /withdrawHrRequest/);
  assert.match(route, /decideHrRequest/);
  assert.match(route, /tryHrStatusUpdate/);
  assert.match(route, /HR_SUBMITTABLE_STATUSES/);
  const withdrawBlock = route.slice(route.indexOf('action === "withdraw"'), route.indexOf("if ((action === \"accept\""));
  assert.match(withdrawBlock, /withdrawHrRequest/);
  assert.doesNotMatch(withdrawBlock, /sendMailToUser|notifyHrSubmitted|clearanceSheet|prisma\.user\.update|status:\s*["']dismissed["']/);
  assert.match(status, /updateMany/);
  assert.match(status, /count === 0/);
  assert.match(status, /Заявление отозвано/);
  assert.match(status, /await notify\(/);
  assert.doesNotMatch(status, /sendMailToUser|notifyHrSubmitted|clearanceSheet|prisma\.user\.update|status:\s*["']dismissed["']/);
});
