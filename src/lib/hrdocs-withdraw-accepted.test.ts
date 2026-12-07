import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import {
  HR_REVOCABLE_AFTER_ACCEPT_TYPES,
  HR_WITHDRAWN,
  HR_WITHDRAW_STARTED_ERROR,
  hrWithdrawFromStatuses,
  isAcceptedLeaveNotStarted,
  revokeHrGuard,
} from "./hrdocs";
import { decideHrRequest, withdrawHrRequest, type HrNotifyFn } from "./hrdocs-status";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-hr-wd-acc-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

// «сегодня» по Asia/Omsk = 2026-12-03
const now = new Date("2026-12-03T12:00:00+06:00");
const vacation = (from: string, to: string) => JSON.stringify({ from, to });

function makeClient() {
  return new PrismaClient({ datasources: { db: { url: `file:${db}` } }, log: ["error"] });
}
async function tune(prisma: PrismaClient) {
  await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL");
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000");
  await prisma.$queryRawUnsafe("PRAGMA foreign_keys=ON");
}
type Note = { userId: string; title: string; body: string; link: string };
function recorder(into: Note[]): HrNotifyFn {
  return async (o) => {
    into.push({ userId: o.userId, title: o.title, body: o.body, link: o.link });
  };
}

describe("отзыв согласованного отпуска: чистая логика", () => {
  test("до начала — можно, в день начала и позже — нет", () => {
    const base = { type: "vacation", status: "accepted" };
    assert.equal(isAcceptedLeaveNotStarted({ ...base, payloadJson: vacation("2026-12-04", "2026-12-18") }, now), true);
    assert.equal(isAcceptedLeaveNotStarted({ ...base, payloadJson: vacation("2026-12-03", "2026-12-18") }, now), false);
    assert.equal(isAcceptedLeaveNotStarted({ ...base, payloadJson: vacation("2026-12-01", "2026-12-18") }, now), false);
    // граница суток по Омску: 23:30 по Омску 03.12 — отпуск с 04.12 ещё не начался
    const lateOmsk = new Date("2026-12-03T23:30:00+06:00");
    assert.equal(isAcceptedLeaveNotStarted({ ...base, payloadJson: vacation("2026-12-04", "2026-12-18") }, lateOmsk), true);
    const nextDay = new Date("2026-12-04T00:05:00+06:00");
    assert.equal(isAcceptedLeaveNotStarted({ ...base, payloadJson: vacation("2026-12-04", "2026-12-18") }, nextDay), false);
  });

  test("не отпуск, не accepted, битый payload — нельзя", () => {
    const p = vacation("2026-12-10", "2026-12-20");
    assert.equal(isAcceptedLeaveNotStarted({ type: "time_off", status: "accepted", payloadJson: JSON.stringify({ date: "2026-12-10" }) }, now), false);
    assert.equal(isAcceptedLeaveNotStarted({ type: "sick", status: "accepted", payloadJson: p }, now), false);
    for (const status of ["draft", "signed", "review", "rejected", "rework", "withdrawn"]) {
      assert.equal(isAcceptedLeaveNotStarted({ type: "vacation", status, payloadJson: p }, now), false, status);
    }
    assert.equal(isAcceptedLeaveNotStarted({ type: "vacation", status: "accepted", payloadJson: "{oops" }, now), false);
    assert.equal(isAcceptedLeaveNotStarted({ type: "vacation", status: "accepted", payloadJson: "{}" }, now), false);
    assert.deepEqual([...HR_REVOCABLE_AFTER_ACCEPT_TYPES], ["vacation", "unpaid_leave", "study_leave"]);
  });

  test("hrWithdrawFromStatuses: review — как раньше, accepted-отпуск — только accepted", () => {
    const p = vacation("2026-12-10", "2026-12-20");
    assert.deepEqual([...hrWithdrawFromStatuses({ type: "time_off", status: "review" }, now)], ["review"]);
    assert.deepEqual([...hrWithdrawFromStatuses({ type: "vacation", status: "review", payloadJson: p }, now)], ["review"]);
    assert.deepEqual([...hrWithdrawFromStatuses({ type: "vacation", status: "accepted", payloadJson: p }, now)], ["accepted"]);
    assert.deepEqual([...hrWithdrawFromStatuses({ type: "time_off", status: "accepted", payloadJson: p }, now)], []);
  });

  test("revokeHrGuard: автор, accepted-отпуск до начала — ok; начался — 409 с понятным текстом; чужой — 403", () => {
    const future = { authorId: "a", status: "accepted", type: "vacation", payloadJson: vacation("2026-12-10", "2026-12-20") };
    const started = { ...future, payloadJson: vacation("2026-12-01", "2026-12-20") };
    assert.deepEqual(revokeHrGuard("a", future, now), { ok: true });
    const r1 = revokeHrGuard("a", started, now);
    assert.equal(r1.ok, false);
    if (!r1.ok) {
      assert.equal(r1.status, 409);
      assert.equal(r1.error, HR_WITHDRAW_STARTED_ERROR);
    }
    const r2 = revokeHrGuard("m", future, now);
    assert.equal(r2.ok, false);
    if (!r2.ok) assert.equal(r2.status, 403);
    const r3 = revokeHrGuard("a", { authorId: "a", status: "accepted", type: "time_off", payloadJson: "{}" }, now);
    assert.equal(r3.ok, false);
    if (!r3.ok) assert.equal(r3.status, 409);
    // review как раньше (в т.ч. без type)
    assert.deepEqual(revokeHrGuard("a", { authorId: "a", status: "review" }, now), { ok: true });
  });
});

describe("отзыв согласованного отпуска: БД", { concurrency: false }, () => {
  let seed: PrismaClient;
  let authorId: string;
  let managerId: string;

  before(async () => {
    execSync("npx prisma db push --skip-generate --accept-data-loss", {
      cwd: root,
      env: { ...process.env, DATABASE_URL: `file:${db}` },
      stdio: "pipe",
    });
    seed = makeClient();
    await tune(seed);
    const role = await seed.role.create({ data: { code: "employee-hr-wd", name: "Сотрудник", permissions: "[]" } });
    const mk = (login: string, lastName: string) =>
      seed.user.create({
        data: { login, passwordHash: "x", lastName, firstName: "Тест", roleId: role.id, mustChangePassword: false },
      });
    authorId = (await mk("qa.wd.author", "Автор")).id;
    managerId = (await mk("qa.wd.manager", "Руководитель")).id;
  });

  after(async () => {
    await seed.$disconnect();
  });

  async function mkRow(number: string, type: string, status: string, payloadJson: string) {
    return seed.hrRequest.create({
      data: { number, type, title: "Заявление на отпуск", authorId, managerId, status, payloadJson },
    });
  }

  test("accepted-отпуск до начала: withdrawn, руководителю одно уведомление, из табеля исчез", async () => {
    const { leaveCoversYmd, LEAVE_TYPES } = await import("./presence");
    const payload = vacation("2026-12-10", "2026-12-12");
    const row = await mkRow("ЗО-WD-001", "vacation", "accepted", payload);
    const loadLeaves = () =>
      seed.hrRequest.findMany({
        where: { authorId, status: "accepted", type: { in: [...LEAVE_TYPES] } },
        select: { type: true, payloadJson: true },
      });
    // до отзыва табель показывает отпуск
    assert.equal((await loadLeaves()).some((l) => leaveCoversYmd(l.type, l.payloadJson, "2026-12-11")), true);

    const notes: Note[] = [];
    const res = await withdrawHrRequest(
      seed,
      { id: row.id, managerId, number: row.number, title: row.title, status: "accepted", type: "vacation", payloadJson: payload },
      recorder(notes),
      now,
    );
    assert.deepEqual(res, { ok: true });
    const fresh = await seed.hrRequest.findUnique({ where: { id: row.id } });
    assert.equal(fresh?.status, HR_WITHDRAWN);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].userId, managerId);
    assert.equal(notes[0].title, "Согласованный отпуск отозван");
    assert.match(notes[0].body, /ЗО-WD-001/);
    assert.match(notes[0].body, /10\.12\.2026–12\.12\.2026/);
    assert.equal(notes[0].link, `/statements/${row.id}`);
    // пересчёт табеля: тот же запрос, что в timesheet-export / control / pipe-day, больше не видит отпуск
    assert.equal((await loadLeaves()).some((l) => leaveCoversYmd(l.type, l.payloadJson, "2026-12-11")), false);
  });

  test("accepted-отпуск уже начался: 409, статус accepted, уведомления нет", async () => {
    const payload = vacation("2026-12-03", "2026-12-12");
    const row = await mkRow("ЗО-WD-002", "vacation", "accepted", payload);
    const notes: Note[] = [];
    const res = await withdrawHrRequest(
      seed,
      { id: row.id, managerId, number: row.number, title: row.title, status: "accepted", type: "vacation", payloadJson: payload },
      recorder(notes),
      now,
    );
    assert.deepEqual(res, { ok: false, status: 409, error: HR_WITHDRAW_STARTED_ERROR });
    assert.deepEqual(notes, []);
    assert.equal((await seed.hrRequest.findUnique({ where: { id: row.id } }))?.status, "accepted");
  });

  test("accepted не-отпуск (отгул): 409, как раньше", async () => {
    const payload = JSON.stringify({ date: "2026-12-20" });
    const row = await mkRow("ЗО-WD-003", "time_off", "accepted", payload);
    const notes: Note[] = [];
    const res = await withdrawHrRequest(
      seed,
      { id: row.id, managerId, number: row.number, title: row.title, status: "accepted", type: "time_off", payloadJson: payload },
      recorder(notes),
      now,
    );
    assert.equal(res.ok, false);
    assert.deepEqual(notes, []);
    assert.equal((await seed.hrRequest.findUnique({ where: { id: row.id } }))?.status, "accepted");
  });

  test("двойной отзыв согласованного отпуска параллельно: победитель один, уведомление одно", async () => {
    for (let i = 0; i < 8; i++) {
      const payload = vacation("2026-12-15", "2026-12-25");
      const row = await mkRow(`ЗО-WD-DBL-${i}`, "vacation", "accepted", payload);
      const notes: Note[] = [];
      const a = makeClient();
      const b = makeClient();
      await tune(a);
      await tune(b);
      try {
        const rowArg = { id: row.id, managerId, number: row.number, title: row.title, status: "accepted", type: "vacation", payloadJson: payload };
        const results = await Promise.all([
          withdrawHrRequest(a, rowArg, recorder(notes), now),
          withdrawHrRequest(b, rowArg, recorder(notes), now),
        ]);
        assert.equal(results.filter((r) => r.ok).length, 1, `раунд ${i}`);
        assert.equal(notes.length, 1, `раунд ${i}`);
      } finally {
        await a.$disconnect();
        await b.$disconnect();
      }
    }
  });

  test("отпуск в review: отзыв ↔ accept по-прежнему один победитель (защита от гонки сохранена)", async () => {
    for (let i = 0; i < 12; i++) {
      const payload = vacation("2026-12-15", "2026-12-25");
      const row = await mkRow(`ЗО-WD-RACE-${i}`, "vacation", "review", payload);
      const notes: Note[] = [];
      const a = makeClient();
      const b = makeClient();
      await tune(a);
      await tune(b);
      try {
        const [w, d] = await Promise.all([
          withdrawHrRequest(
            a,
            { id: row.id, managerId, number: row.number, title: row.title, status: "review", type: "vacation", payloadJson: payload },
            recorder(notes),
            now,
          ),
          decideHrRequest(b, { id: row.id, authorId, number: row.number, action: "accept", note: "" }, recorder(notes)),
        ]);
        assert.equal([w, d].filter((r) => r.ok).length, 1, `раунд ${i}: ровно один победитель`);
        assert.equal(notes.length, 1, `раунд ${i}: одно уведомление`);
        const fresh = await seed.hrRequest.findUnique({ where: { id: row.id } });
        if (w.ok) {
          assert.equal(fresh?.status, "withdrawn");
          assert.equal(notes[0].title, "Заявление отозвано");
        } else {
          assert.equal(fresh?.status, "accepted");
          assert.equal(notes[0].title, "Заявление согласовано");
        }
      } finally {
        await a.$disconnect();
        await b.$disconnect();
      }
    }
  });
});
