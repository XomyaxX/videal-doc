// Чистка временных файлов заданий «Скачать всё связанное» (FILE_ROOT/tmp-remap).
// Трогаем только свои каталоги заданий: j-* с меткой .vd-job.json (новые) и старые r-*, где лежит ровно out.zip (задания до этой версии).
// Задание, которое сейчас отдаётся (serving > 0), не удаляется никогда — ни по TTL, ни по «Отменить».
import { randomUUID } from "crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "fs/promises";
import path from "path";

export const RELATED_READY_TTL_MS = 2 * 60 * 60 * 1000; // готовый архив живёт 2 ч с готовности (или с повторного запроса)
export const RELATED_RUN_TTL_MS = 2 * 60 * 60 * 1000; // сборка дольше 2 ч — снимается
export const RELATED_DELIVERED_GRACE_MS = 15 * 60 * 1000; // после полной отдачи — ещё 15 мин (повтор скачивания)
export const RELATED_SWEEP_EVERY_MS = 10 * 60 * 1000;
export const JOB_MARK = ".vd-job.json";
export const JOB_PREFIX = "j-";

export type TtlJob = {
  id: string;
  status: "run" | "ready" | "fail" | "abort";
  tmp: string;
  createdAt: number;
  readyAt?: number;
  touchedAt?: number;
  deliveredAt?: number;
  serving: number;
  dropWhenIdle?: boolean;
  abortFlag: { aborted: boolean };
};

const g = globalThis as unknown as { vdRelatedBoot?: string };
/** Метка процесса: каталоги с чужой меткой и мёртвым pid — сироты прошлого запуска. Общая на процесс (globalThis). */
export function bootId() {
  if (!g.vdRelatedBoot) g.vdRelatedBoot = randomUUID();
  return g.vdRelatedBoot;
}

export function tmpRemapRoot(fileRoot: string) {
  return path.join(/* turbopackIgnore: true */ fileRoot, "tmp-remap");
}

/** Каталог задания: tmp-remap/j-XXXX + метка (id, pid, boot, createdAt). */
export async function makeJobDir(fileRoot: string, id: string, now = Date.now()) {
  const root = tmpRemapRoot(fileRoot);
  await mkdir(/* turbopackIgnore: true */ root, { recursive: true });
  const dir = await mkdtemp(path.join(/* turbopackIgnore: true */ root, JOB_PREFIX));
  await writeFile(
    /* turbopackIgnore: true */ path.join(dir, JOB_MARK),
    JSON.stringify({ kind: "related-job", id, pid: process.pid, boot: bootId(), createdAt: now }),
  );
  return dir;
}

export type SweepDecision = "keep" | "drop";

/** Решение по одному заданию в памяти. Отдаётся сейчас → keep всегда. */
export function decideJob(job: TtlJob, now: number): SweepDecision {
  if (job.serving > 0) return "keep";
  if (job.dropWhenIdle) return "drop";
  if (job.status === "run") return now - job.createdAt > RELATED_RUN_TTL_MS ? "drop" : "keep";
  if (job.status === "ready") {
    if (job.deliveredAt && now - job.deliveredAt > RELATED_DELIVERED_GRACE_MS) return "drop";
    const since = Math.max(job.readyAt || job.createdAt, job.touchedAt || 0);
    return now - since > RELATED_READY_TTL_MS ? "drop" : "keep";
  }
  return "drop"; // fail/abort: tmp уже убран, остаётся только запись
}

async function rmTmp(tmp: string) {
  if (!tmp) return;
  await rm(/* turbopackIgnore: true */ tmp, { recursive: true, force: true }).catch(() => {});
}

/** Проход по заданиям в памяти. Возвращает id удалённых. */
export async function sweepJobs(map: Map<string, TtlJob>, now = Date.now()) {
  const dropped: string[] = [];
  for (const [id, job] of map) {
    if (decideJob(job, now) !== "drop") continue;
    job.abortFlag.aborted = true;
    if (job.status === "run") job.status = "abort";
    await rmTmp(job.tmp);
    job.tmp = "";
    map.delete(id);
    dropped.push(id);
  }
  return dropped;
}

/** «Отменить»: если файл сейчас отдаётся — только пометка, удалим после конца отдачи. */
export async function dropJob(map: Map<string, TtlJob>, job: TtlJob) {
  job.abortFlag.aborted = true;
  map.delete(job.id);
  if (job.serving > 0) {
    job.dropWhenIdle = true;
    return false;
  }
  if (job.status === "run") job.status = "abort";
  await rmTmp(job.tmp);
  job.tmp = "";
  return true;
}

/** Учёт отдачи: serving++ сейчас, serving-- при закрытии потока; прочитан весь файл → deliveredAt (без своего data-слушателя). */
export function trackServe(
  job: TtlJob,
  stream: { bytesRead?: number; on: (ev: "close" | "error", fn: () => void) => unknown },
  size: number,
  onIdleDrop?: () => void,
) {
  job.serving += 1;
  let closed = false;
  const done = () => {
    if (closed) return;
    closed = true;
    job.serving = Math.max(0, job.serving - 1);
    const now = Date.now();
    job.touchedAt = now;
    if ((stream.bytesRead || 0) >= size) job.deliveredAt = now;
    if (job.serving === 0 && job.dropWhenIdle) {
      const tmp = job.tmp;
      job.tmp = "";
      void rmTmp(tmp).then(() => onIdleDrop?.());
    }
  };
  stream.on("close", done);
  stream.on("error", done);
}

/**
 * Сироты прошлых запусков в tmp-remap (при старте сервиса и раз в 10 мин):
 *  j-* с меткой другого запуска и мёртвым pid → удалить; без метки — только если старше 2 ч;
 *  r-* (задания до этой версии) — только если внутри ровно out.zip и он старше 2 ч;
 *  всё остальное (временные каталоги перепривязки, чужие файлы) не трогается. Свои живые (метка этого запуска) — не трогаются.
 */
export async function sweepOrphanDirs(fileRoot: string, now = Date.now(), isAlive: (pid: number) => boolean = pidAlive) {
  const root = tmpRemapRoot(fileRoot);
  const removed: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(/* turbopackIgnore: true */ root);
  } catch {
    return removed;
  }
  const me = bootId();
  for (const name of names) {
    const abs = path.join(/* turbopackIgnore: true */ root, name);
    let st;
    try {
      st = await stat(/* turbopackIgnore: true */ abs);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    if (name.startsWith(JOB_PREFIX)) {
      let mark: { boot?: string; pid?: number; createdAt?: number } | null = null;
      try {
        mark = JSON.parse(await readFile(/* turbopackIgnore: true */ path.join(abs, JOB_MARK), "utf8"));
      } catch {
        mark = null;
      }
      if (mark?.boot === me) continue;
      if (!mark) {
        if (now - st.mtimeMs > RELATED_RUN_TTL_MS) {
          await rmTmp(abs);
          removed.push(name);
        }
        continue;
      }
      if (mark.pid && mark.pid !== process.pid && isAlive(mark.pid)) continue; // другой живой процесс — его дело
      await rmTmp(abs);
      removed.push(name);
      continue;
    }
    if (name.startsWith("r-")) {
      let inner: string[] = [];
      try {
        inner = await readdir(/* turbopackIgnore: true */ abs);
      } catch {
        continue;
      }
      if (inner.length !== 1 || inner[0] !== "out.zip") continue;
      const zst = await stat(/* turbopackIgnore: true */ path.join(abs, "out.zip")).catch(() => null);
      if (!zst || now - zst.mtimeMs <= RELATED_READY_TTL_MS) continue;
      await rmTmp(abs);
      removed.push(name);
    }
  }
  return removed;
}

function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
