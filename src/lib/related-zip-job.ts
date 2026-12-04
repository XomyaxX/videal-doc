import { createReadStream, createWriteStream } from "fs";
import { readdir, rm, stat } from "fs/promises";
import { randomUUID } from "crypto";
import path from "path";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { planRelatedZip } from "./blend-links";
import { fillRelatedZipV2, freeBytes, neededBytes } from "./related-zip-build";
import { assertInside, fileRoot } from "./files";
import { JOB_MARK, RELATED_SWEEP_EVERY_MS, dropJob, makeJobDir, sweepJobs, sweepOrphanDirs, trackServe } from "./related-zip-ttl";

export type RelatedJobPublic = {
  id: string;
  status: "run" | "ready" | "fail" | "abort";
  phase: "plan" | "remap" | "zip" | "ready";
  pct: number;
  hint: string;
  bytes?: number;
  name?: string;
  error?: string;
  warnings?: string[];
};

type RelatedJob = {
  id: string;
  userId: string;
  rel: string;
  status: "run" | "ready" | "fail" | "abort";
  phase: "plan" | "remap" | "zip" | "ready";
  pct: number;
  hint: string;
  error?: string;
  tmp: string;
  zipAbs?: string;
  zipName?: string;
  zipBytes?: number;
  abortFlag: { aborted: boolean };
  createdAt: number;
  readyAt?: number;
  touchedAt?: number;
  deliveredAt?: number;
  /** Сколько отдач файла идёт прямо сейчас — такое задание не чистится. */
  serving: number;
  dropWhenIdle?: boolean;
  warnings?: string[];
};

const g = globalThis as unknown as { vdRelatedJobs?: Map<string, RelatedJob>; vdRelatedSweep?: ReturnType<typeof setInterval> };

function jobs() {
  if (!g.vdRelatedJobs) g.vdRelatedJobs = new Map();
  return g.vdRelatedJobs;
}

export function publicJob(job: RelatedJob): RelatedJobPublic {
  return {
    id: job.id,
    status: job.status,
    phase: job.phase,
    pct: job.pct,
    hint: job.hint,
    bytes: job.zipBytes,
    name: job.zipName,
    error: job.error,
    warnings: job.warnings?.length ? job.warnings.slice(0, 20) : undefined,
  };
}

export function getRelatedJob(id: string, userId: string) {
  const job = jobs().get(id);
  if (!job || job.userId !== userId) return null;
  return job;
}

async function cleanTmp(tmp: string) {
  if (!tmp) return;
  await rm(/* turbopackIgnore: true */ tmp, { recursive: true, force: true }).catch(() => {});
}

/** Чистка по TTL: готовые — 2 ч с готовности/повторного запроса или 15 мин после полной отдачи, сборка — 2 ч; отдающиеся — никогда. */
export async function sweepRelatedJobs(now = Date.now()) {
  return sweepJobs(jobs(), now);
}

/** При старте сервиса и раз в 10 мин: задания в памяти + сироты прошлых запусков в tmp-remap. */
export async function sweepRelatedTmp(now = Date.now()) {
  const jobsDropped = await sweepRelatedJobs(now);
  const dirsDropped = await sweepOrphanDirs(fileRoot(), now);
  if (jobsDropped.length || dirsDropped.length) {
    console.log(`related-zip sweep: jobs ${jobsDropped.length}, orphan dirs ${dirsDropped.length}`);
  }
  return { jobsDropped, dirsDropped };
}

export function startRelatedSweeper() {
  if (g.vdRelatedSweep) return;
  void sweepRelatedTmp().catch((e) => console.error("related-zip sweep", e));
  g.vdRelatedSweep = setInterval(() => {
    void sweepRelatedTmp().catch((e) => console.error("related-zip sweep", e));
  }, RELATED_SWEEP_EVERY_MS);
  g.vdRelatedSweep.unref?.();
}

export async function abortRelatedJob(id: string, userId: string) {
  const job = getRelatedJob(id, userId);
  if (!job) return false;
  if (job.status === "run") {
    job.status = "abort";
    job.hint = "Отменено";
  }
  await dropJob(jobs(), job);
  return true;
}

export async function startRelatedJob(opts: { userId: string; rel: string }) {
  startRelatedSweeper();
  await sweepRelatedJobs();
  for (const job of jobs().values()) {
    if (job.userId === opts.userId && job.rel === opts.rel && (job.status === "run" || job.status === "ready")) {
      job.touchedAt = Date.now();
      job.deliveredAt = undefined;
      return job;
    }
  }
  const id = randomUUID();
  const tmp = await makeJobDir(fileRoot(), id);
  const job: RelatedJob = {
    id,
    userId: opts.userId,
    rel: opts.rel,
    status: "run",
    phase: "plan",
    pct: 1,
    hint: "Собираю список файлов",
    tmp,
    abortFlag: { aborted: false },
    createdAt: Date.now(),
    serving: 0,
  };
  jobs().set(job.id, job);
  void runRelatedJob(job);
  return job;
}

type ZipBuilder = {
  abort: () => void;
  finalize: () => Promise<void> | void;
  pipe: (s: NodeJS.WritableStream) => unknown;
  on: (ev: string, fn: (err: Error) => void) => unknown;
  file: (abs: string, opts: { name: string; store?: boolean }) => unknown;
  append: (data: string | Buffer, opts: { name: string }) => unknown;
};

async function runRelatedJob(job: RelatedJob) {
  let archive: ZipBuilder | null = null;
  try {
    const plan = await planRelatedZip(job.rel);
    if (job.abortFlag.aborted) throw new Error("Отменено");
    job.zipName = `${plan.name}.zip`;
    const need = neededBytes(plan.files);
    const free = await freeBytes(job.tmp);
    if (free < need) {
      throw new Error(`Мало места на сервере для архива: нужно ${(need / 1024 ** 3).toFixed(1)} ГБ, свободно ${(free / 1024 ** 3).toFixed(1)} ГБ`);
    }
    job.phase = "remap";
    job.pct = 3;
    job.hint = "Готовлю файлы";
    const archiver = (await import("archiver")).default;
    const zipAbs = assertInside(job.tmp, path.join(job.tmp, "out.zip"));
    const built = archiver("zip", { store: true } as { zlib?: { level?: number } }) as unknown as ZipBuilder;
    archive = built;
    const output = createWriteStream(/* turbopackIgnore: true */ zipAbs);
    const done = new Promise<void>((resolve, reject) => {
      output.on("close", () => resolve());
      output.on("error", reject);
      built.on("error", reject);
    });
    const total = Math.max(plan.bytes, 1);
    (built as unknown as { on: (ev: string, fn: (p: { fs?: { processedBytes?: number } }) => void) => unknown }).on(
      "progress",
      (p) => {
        if (job.abortFlag.aborted || job.phase !== "zip") return;
        const got = p.fs?.processedBytes || 0;
        job.pct = 40 + Math.min(58, Math.round((got / total) * 58));
        job.hint = `Пакую ${Math.round(got / 1024 ** 2)} из ${Math.round(total / 1024 ** 2)} МБ`;
      },
    );
    built.pipe(output);
    const manifest = await fillRelatedZipV2(built, plan, job.tmp, job.abortFlag, (p) => {
      if (job.abortFlag.aborted) return;
      if (p.phase === "remap") {
        job.phase = "remap";
        job.pct = 3 + Math.round((p.index / Math.max(p.total, 1)) * 27);
        job.hint = `Перепривязываю пути: .blend ${p.index} из ${p.total}${p.hint ? ` (${p.hint})` : ""}`;
      } else {
        job.pct = 30 + Math.round((p.index / Math.max(p.total, 1)) * 10);
        job.hint = `Проверяю файлы ${p.index} из ${p.total}`;
      }
    });
    job.warnings = manifest.warnings;
    if (job.abortFlag.aborted) throw new Error("Отменено");
    job.phase = "zip";
    job.pct = Math.max(job.pct, 40);
    job.hint = "Пакую файлы";
    await built.finalize();
    await done;
    if (job.abortFlag.aborted) throw new Error("Отменено");
    const leftover = await readdir(/* turbopackIgnore: true */ job.tmp);
    for (const name of leftover) {
      if (name === "out.zip" || name === JOB_MARK) continue;
      await rm(/* turbopackIgnore: true */ path.join(job.tmp, name), { recursive: true, force: true }).catch(() => {});
    }
    const st = await stat(/* turbopackIgnore: true */ zipAbs);
    job.zipAbs = zipAbs;
    job.zipBytes = st.size;
    job.readyAt = Date.now();
    job.status = "ready";
    job.phase = "ready";
    job.pct = 100;
    job.hint = "Архив готов";
  } catch (e) {
    try {
      archive?.abort();
    } catch {
      /* already closed */
    }
    const msg = e instanceof Error ? e.message : "Не удалось собрать архив";
    if (job.status !== "abort") {
      job.status = "fail";
      job.error = msg;
      job.hint = msg;
    }
    try {
      await cleanTmp(job.tmp);
    } catch {
      /* ignore */
    }
    job.tmp = "";
    job.zipAbs = undefined;
  }
}

export async function relatedJobFileResponse(job: RelatedJob) {
  if (job.status !== "ready" || !job.zipAbs) {
    return NextResponse.json({ error: job.error || "Архив ещё не готов", ...publicJob(job) }, { status: 409 });
  }
  const st = await stat(/* turbopackIgnore: true */ job.zipAbs);
  const node = createReadStream(/* turbopackIgnore: true */ job.zipAbs);
  trackServe(job, node, st.size);
  const name = job.zipName || "related.zip";
  return new NextResponse(Readable.toWeb(node) as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(st.size),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
      "X-Zip-Estimate": String(st.size),
    },
  });
}
