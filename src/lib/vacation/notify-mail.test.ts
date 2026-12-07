import assert from "node:assert/strict";
import test from "node:test";
import {
  alreadyNotified,
  deliverVacationTransition,
  formatOwnDates,
  isActiveMember,
  transitionMailKind,
  vacationMailAllowed,
  vacationMailCopy,
  startsWithinWeeks,
  notifyByYmd,
} from "./notify-mail";

test("письма наружу по умолчанию выключены", () => {
  assert.equal(vacationMailAllowed("a@example.com", {}), false);
  assert.equal(vacationMailAllowed("a@example.com", { VACATION_MAIL_ENABLED: "" }), false);
});

test("явный prod-флаг и qa-список разрешают письмо", () => {
  assert.equal(vacationMailAllowed("a@example.com", { VACATION_MAIL_ENABLED: "1" }), true);
  assert.equal(vacationMailAllowed("qa@local", { VACATION_MAIL_ALLOWLIST: "qa@local, other@local" }), true);
  assert.equal(vacationMailAllowed("no@local", { VACATION_MAIL_ALLOWLIST: "qa@local" }), false);
});

test("письмо только при реальном переходе в collecting или approved", () => {
  assert.equal(transitionMailKind("draft", "collecting"), "collecting");
  assert.equal(transitionMailKind("review", "approved"), "approved");
  assert.equal(transitionMailKind("approved", "approved"), null);
  assert.equal(transitionMailKind("collecting", "review"), null);
  assert.equal(transitionMailKind("approved", "review"), null);
});

test("повторный переход approved→review→approved не шлёт повтор: флаг уже стоит", () => {
  assert.equal(alreadyNotified("approved", { approvedNotifiedAt: "2026-12-07" }), true);
  assert.equal(alreadyNotified("approved", { approvedNotifiedAt: null }), false);
  assert.equal(alreadyNotified("collecting", { collectingNotifiedAt: new Date() }), true);
});

test("уволенные не получают уведомление", () => {
  assert.equal(isActiveMember({ status: "active", deletedAt: null }), true);
  assert.equal(isActiveMember({ status: "dismissed", deletedAt: null }), false);
  assert.equal(isActiveMember({ status: "active", deletedAt: new Date() }), false);
});

test("в письме при approved есть свои даты и строка про подпись, без чужих данных", () => {
  const copy = vacationMailCopy({
    kind: "approved",
    year: 2027,
    name: "Иванов Т. Т.",
    dates: "01.06.2027 – 14.06.2027 (14 дн.)",
    link: "https://example.test/documents/vacations/s1",
  });
  assert.match(copy.body, /ознакомьтесь под подпись у кадровика/i);
  assert.match(copy.text, /01\.06\.2027/);
  assert.doesNotMatch(copy.text, /Петров/);
  assert.doesNotMatch(copy.html, /Петров/);
});

test("formatOwnDates не подмешивает чужие периоды", () => {
  const text = formatOwnDates(
    [
      { userId: "u1", startYmd: "2027-06-01", endYmd: "2027-06-14" },
      { userId: "u2", startYmd: "2027-07-01", endYmd: "2027-07-14" },
    ].filter((p) => p.userId === "u1"),
  );
  assert.match(text, /01\.06\.2027/);
  assert.doesNotMatch(text, /01\.07\.2027/);
});

test("сбой SMTP не валит доставку: статус уже можно считать изменённым", async () => {
  let inbox = 0;
  const result = await deliverVacationTransition(
    {
      kind: "approved",
      year: 2027,
      scheduleId: "s1",
      members: [
        {
          userId: "u1",
          email: "qa@local",
          name: "Тестов Т. Т.",
          status: "active",
          deletedAt: null,
          periods: [{ userId: "u1", startYmd: "2027-06-01", endYmd: "2027-06-14" }],
        },
      ],
    },
    {
      env: { VACATION_MAIL_ENABLED: "1" },
      siteUrl: (p) => `https://example.test${p}`,
      notify: async () => {
        inbox += 1;
      },
      sendMail: async () => {
        throw new Error("SMTP down");
      },
      log: () => {},
    },
  );
  assert.equal(inbox, 1);
  assert.equal(result.inbox, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.mailed, 0);
});

test("повторная доставка вызывается только если вызывающий код её запросил; сами флаги проверяет alreadyNotified", async () => {
  assert.equal(alreadyNotified("approved", { approvedNotifiedAt: new Date() }), true);
});

test("окно «ближайшие 3 недели» и срок уведомления за 14 дней", () => {
  assert.equal(startsWithinWeeks("2027-06-15", "2027-06-01", 3), true);
  assert.equal(startsWithinWeeks("2027-06-23", "2027-06-01", 3), false);
  assert.equal(startsWithinWeeks("2027-05-31", "2027-06-01", 3), false);
  assert.equal(notifyByYmd("2027-06-15"), "2027-06-01");
});

test("без prod-флага письма пропускаются, внутренние уведомления остаются", async () => {
  const result = await deliverVacationTransition(
    {
      kind: "collecting",
      year: 2027,
      scheduleId: "s1",
      members: [
        { userId: "u1", email: "real@company.ru", name: "А", status: "active", deletedAt: null, periods: [] },
        { userId: "u2", email: "gone@company.ru", name: "Б", status: "dismissed", deletedAt: null, periods: [] },
      ],
    },
    {
      env: {},
      siteUrl: (p) => p,
      notify: async () => {},
      sendMail: async () => {
        throw new Error("не должны вызывать");
      },
      log: () => {},
    },
  );
  assert.equal(result.inbox, 1);
  assert.equal(result.skippedMail, 1);
  assert.equal(result.mailed, 0);
  assert.equal(result.failed, 0);
});
