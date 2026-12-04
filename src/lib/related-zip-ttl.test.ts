import { test } from "node:test";
import assert from "node:assert/strict";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  JOB_MARK,
  RELATED_DELIVERED_GRACE_MS,
  RELATED_READY_TTL_MS,
  RELATED_RUN_TTL_MS,
  bootId,
  decideJob,
  dropJob,
  makeJobDir,
  sweepJobs,
  sweepOrphanDirs,
  trackServe,
  type TtlJob,
} from "./related-zip-ttl";

const H = 60 * 60 * 1000;
function job(p: Partial<TtlJob> & { id: string; tmp: string }): TtlJob {
  return { status: "ready", createdAt: 0, serving: 0, abortFlag: { aborted: false }, ...p };
}
async function root() {
  return mkdtemp(path.join(os.tmpdir(), "vd-ttl-"));
}
async function readyJob(fr: string, id: string, now: number, extra: Partial<TtlJob> = {}) {
  const tmp = await makeJobDir(fr, id, now);
  await writeFile(path.join(tmp, "out.zip"), Buffer.alloc(300_000, 7));
  return job({ id, tmp, createdAt: now, readyAt: now, ...extra });
}

test("TTL: решения по заданиям", () => {
  const t0 = 1_000_000_000_000;
  const r = (x: Partial<TtlJob>) => decideJob(job({ id: "a", tmp: "", createdAt: t0, readyAt: t0, ...x }), x.createdAt ?? t0);
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0 }), t0 + RELATED_READY_TTL_MS - 1), "keep");
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0 }), t0 + RELATED_READY_TTL_MS + 1), "drop");
  // повторный запрос продлевает
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0, touchedAt: t0 + H }), t0 + RELATED_READY_TTL_MS + 1), "keep");
  // после полной отдачи — 15 мин
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0, deliveredAt: t0 }), t0 + RELATED_DELIVERED_GRACE_MS - 1), "keep");
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0, deliveredAt: t0 }), t0 + RELATED_DELIVERED_GRACE_MS + 1), "drop");
  // идёт сборка
  assert.equal(decideJob(job({ id: "a", tmp: "", status: "run", createdAt: t0 }), t0 + RELATED_RUN_TTL_MS - 1), "keep");
  assert.equal(decideJob(job({ id: "a", tmp: "", status: "run", createdAt: t0 }), t0 + RELATED_RUN_TTL_MS + 1), "drop");
  // отдаётся сейчас — никогда, даже через сутки и после «Отменить»
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0, serving: 1 }), t0 + 24 * H), "keep");
  assert.equal(decideJob(job({ id: "a", tmp: "", readyAt: t0, serving: 1, dropWhenIdle: true }), t0 + 24 * H), "keep");
  assert.equal(r({ status: "fail" }), "drop");
});

test("TTL: задание, которое сейчас отдаётся, не удаляется; после отдачи — удаляется", async () => {
  const fr = await root();
  try {
    const now = Date.now();
    const map = new Map<string, TtlJob>();
    const old = await readyJob(fr, "old", now - 3 * H);
    const fresh = await readyJob(fr, "fresh", now);
    map.set(old.id, old);
    map.set(fresh.id, fresh);
    const oldDir = old.tmp;
    const zip = path.join(oldDir, "out.zip");
    const s = createReadStream(zip, { highWaterMark: 1024 });
    trackServe(old, s, 300_000);
    // начали отдавать, файл просрочен по TTL
    await new Promise<void>((res) => s.once("readable", () => res()));
    assert.equal(old.serving, 1);
    assert.deepEqual(await sweepJobs(map, now), []);
    assert.ok(existsSync(zip), "отдающийся zip на месте");
    // «Отменить» во время отдачи — только пометка
    assert.equal(await dropJob(map, old), false);
    assert.ok(existsSync(zip), "после «Отменить» во время отдачи zip на месте");
    // и чистка при старте/по таймеру не трогает каталог этого запуска
    assert.deepEqual(await sweepOrphanDirs(fr, now + 24 * H), []);
    assert.ok(existsSync(zip));
    // дочитываем до конца
    const closed = new Promise<void>((res) => s.on("close", () => res()));
    s.resume();
    await closed;
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(old.serving, 0);
    assert.ok(!existsSync(oldDir), "после конца отдачи помеченное удаляется");
    assert.ok(existsSync(path.join(fresh.tmp, "out.zip")), "свежее задание не тронуто");
  } finally {
    await rm(fr, { recursive: true, force: true });
  }
});

test("TTL: полная отдача → через 15 мин удаляется, просроченное без отдачи → удаляется", async () => {
  const fr = await root();
  try {
    const now = Date.now();
    const map = new Map<string, TtlJob>();
    const a = await readyJob(fr, "a", now);
    map.set("a", a);
    const aDir = a.tmp;
    const s = createReadStream(path.join(a.tmp, "out.zip"));
    trackServe(a, s, 300_000);
    s.resume();
    await new Promise<void>((res) => s.on("close", () => res()));
    assert.equal(a.serving, 0);
    assert.ok(a.deliveredAt, "отдано полностью");
    assert.deepEqual(await sweepJobs(map, now + 60_000), [], "сразу после отдачи — ещё живёт");
    assert.deepEqual(await sweepJobs(map, (a.deliveredAt as number) + RELATED_DELIVERED_GRACE_MS + 1), ["a"]);
    assert.ok(!existsSync(aDir));
    const b = await readyJob(fr, "b", now - RELATED_READY_TTL_MS - 1000);
    map.set("b", b);
    const bdir = b.tmp;
    assert.deepEqual(await sweepJobs(map, now), ["b"]);
    assert.ok(!existsSync(bdir));
    // прерванная отдача — не «доставлено», живёт по общему TTL
    const c = await readyJob(fr, "c", now);
    map.set("c", c);
    const sc = createReadStream(path.join(c.tmp, "out.zip"), { highWaterMark: 1024 });
    trackServe(c, sc, 300_000);
    await new Promise<void>((res) => sc.once("readable", () => res()));
    sc.destroy();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(c.serving, 0);
    assert.equal(c.deliveredAt, undefined);
    assert.deepEqual(await sweepJobs(map, now + H), []);
  } finally {
    await rm(fr, { recursive: true, force: true });
  }
});

test("при старте: только свои сироты; чужое и живое не трогается", async () => {
  const fr = await root();
  try {
    const now = Date.now();
    const tr = path.join(fr, "tmp-remap");
    await mkdir(tr, { recursive: true });
    const mk = async (name: string, files: Record<string, string>, ageMs = 0) => {
      const d = path.join(tr, name);
      await mkdir(d, { recursive: true });
      for (const [f, body] of Object.entries(files)) {
        await writeFile(path.join(d, f), body);
        const t = (now - ageMs) / 1000;
        await utimes(path.join(d, f), t, t);
      }
      const t = (now - ageMs) / 1000;
      await utimes(d, t, t);
    };
    const mark = (boot: string, pid: number) => JSON.stringify({ kind: "related-job", id: "x", pid, boot, createdAt: now });
    await mk("j-prev", { [JOB_MARK]: mark("old-boot", 999_999_991), "out.zip": "z" }); // прошлый запуск, pid мёртв
    await mk("j-alive", { [JOB_MARK]: mark("other-boot", 4242), "out.zip": "z" }); // другой живой процесс
    await mk("j-mine", { [JOB_MARK]: mark(bootId(), process.pid), "out.zip": "z" }, 5 * H); // этот запуск (в памяти)
    await mk("j-nomark-young", { "out.zip": "z" }, 10 * 60 * 1000);
    await mk("j-nomark-old", { "out.zip": "z" }, 3 * H);
    await mk("r-legacy-old", { "out.zip": "z" }, 3 * H); // задание прошлой версии
    await mk("r-legacy-young", { "out.zip": "z" }, 30 * 60 * 1000);
    await mk("r-remap-work", { "b0-x.blend": "b", unpack: "" }, 5 * H); // перепривязка/возврат v1 — не задание
    await mk("other", { "out.zip": "z" }, 5 * H);
    await writeFile(path.join(tr, "loose.zip"), "z");
    const removed = await sweepOrphanDirs(fr, now, (pid) => pid === 4242);
    assert.deepEqual(removed.sort(), ["j-nomark-old", "j-prev", "r-legacy-old"]);
    const left = (await readdir(tr)).sort();
    assert.deepEqual(left, ["j-alive", "j-mine", "j-nomark-young", "loose.zip", "other", "r-legacy-young", "r-remap-work"]);
  } finally {
    await rm(fr, { recursive: true, force: true });
  }
});

test("код: старая чистка «40 мин от создания» убрана, отдача учитывается, чистка при старте подключена", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./related-zip-job.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /40 \* 60 \* 1000/);
  assert.match(src, /trackServe\(job, node, st\.size\)/);
  assert.match(src, /makeJobDir\(fileRoot\(\), id\)/);
  const inst = readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8");
  assert.match(inst, /startRelatedSweeper\(\)/);
});
