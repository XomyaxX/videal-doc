import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { decideHrRequest, tryHrStatusUpdate, withdrawHrRequest, type HrNotifyFn } from "./hrdocs-status";
import { HR_SUBMITTABLE_STATUSES, HR_WITHDRAWN, hrStatusUpdateConflict } from "./hrdocs";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-hr-race-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

function makeClient() {
  return new PrismaClient({
    datasources: { db: { url: `file:${db}` } },
    log: ["error"],
  });
}

async function tune(prisma: PrismaClient) {
  await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL");
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000");
  await prisma.$queryRawUnsafe("PRAGMA foreign_keys=ON");
}

function recordNotify(into: string[]): HrNotifyFn {
  return async (opts) => {
    into.push(opts.title);
  };
}

describe("гонка отзыва и accept", { concurrency: false }, () => {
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
    const role = await seed.role.create({
      data: { code: "employee-hr-race", name: "Сотрудник", permissions: "[]" },
    });
    const author = await seed.user.create({
      data: {
        login: "qa.hr.author",
        passwordHash: "x",
        lastName: "Автор",
        firstName: "Тест",
        roleId: role.id,
        mustChangePassword: false,
      },
    });
    const manager = await seed.user.create({
      data: {
        login: "qa.hr.manager",
        passwordHash: "x",
        lastName: "Руководитель",
        firstName: "Тест",
        roleId: role.id,
        mustChangePassword: false,
      },
    });
    authorId = author.id;
    managerId = manager.id;
  });

  after(async () => {
    await seed.$disconnect();
  });

  test("отзыв после уже принятого: count 0, 409, уведомления нет", async () => {
    const row = await seed.hrRequest.create({
      data: {
        number: "ЗЯ-RACE-SEQ",
        type: "time_off",
        title: "Заявление на отгул",
        authorId,
        managerId,
        status: "accepted",
        payloadJson: "{}",
      },
    });
    const notifications: string[] = [];
    const result = await withdrawHrRequest(
      seed,
      { id: row.id, managerId, number: row.number, title: row.title },
      recordNotify(notifications),
    );
    assert.deepEqual(result, { ok: false, status: 409, error: hrStatusUpdateConflict("withdraw") });
    assert.deepEqual(notifications, []);
    const fresh = await seed.hrRequest.findUnique({ where: { id: row.id } });
    assert.equal(fresh?.status, "accepted");
  });

  test("повторная отправка после отзыва: count 0, 409", async () => {
    const row = await seed.hrRequest.create({
      data: {
        number: "ЗЯ-RACE-SUB",
        type: "time_off",
        title: "Заявление на отгул",
        authorId,
        managerId,
        status: HR_WITHDRAWN,
        payloadJson: "{}",
      },
    });
    const count = await tryHrStatusUpdate(seed, {
      id: row.id,
      from: HR_SUBMITTABLE_STATUSES,
      data: { status: "review" },
    });
    assert.equal(count, 0);
    const fresh = await seed.hrRequest.findUnique({ where: { id: row.id } });
    assert.equal(fresh?.status, HR_WITHDRAWN);
  });

  test("отзыв и accept параллельно: ровно один выигрывает, статус согласован, уведомление одно", async () => {
    const rounds = 12;
    for (let i = 0; i < rounds; i++) {
      const row = await seed.hrRequest.create({
        data: {
          number: `ЗЯ-RACE-${String(i).padStart(3, "0")}`,
          type: "time_off",
          title: "Заявление на отгул",
          authorId,
          managerId,
          status: "review",
          payloadJson: "{}",
        },
      });
      const notifications: string[] = [];
      const clientA = makeClient();
      const clientB = makeClient();
      await tune(clientA);
      await tune(clientB);
      try {
        const [withdrawRes, acceptRes] = await Promise.all([
          withdrawHrRequest(
            clientA,
            { id: row.id, managerId, number: row.number, title: row.title },
            recordNotify(notifications),
          ),
          decideHrRequest(
            clientB,
            { id: row.id, authorId, number: row.number, action: "accept", note: "" },
            recordNotify(notifications),
          ),
        ]);
        const won = [withdrawRes, acceptRes].filter((r) => r.ok);
        const lost = [withdrawRes, acceptRes].filter((r) => !r.ok);
        assert.equal(won.length, 1, `раунд ${i}: должен победить ровно один`);
        assert.equal(lost.length, 1, `раунд ${i}`);
        assert.equal(lost[0].ok, false);
        if (!lost[0].ok) assert.equal(lost[0].status, 409);
        const fresh = await seed.hrRequest.findUnique({ where: { id: row.id } });
        assert.ok(fresh);
        assert.equal(notifications.length, 1, `раунд ${i}: уведомление должно быть одно`);
        if (withdrawRes.ok) {
          assert.equal(fresh!.status, "withdrawn");
          assert.deepEqual(notifications, ["Заявление отозвано"]);
        } else {
          assert.equal(fresh!.status, "accepted");
          assert.deepEqual(notifications, ["Заявление согласовано"]);
        }
      } finally {
        await clientA.$disconnect();
        await clientB.$disconnect();
      }
    }
  });
});
