// Возврат архива «Связанных файлов» v2: превью (разбор без записи в Data), применение фоновой задачей, аудит, версии.
import { spawn } from "child_process";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from "fs/promises";
import path from "path";
import { assertInside, fileRoot } from "../files";
import { prisma } from "../prisma";
import { collectLinkGraph, isZstdBlend, loadBlendLinks } from "../blend-links";
import { blendDepsViaBlender, blenderAvailable, remapViaBlender } from "../blend-deps";
import { dataRoot, normalizeRel } from "../share-data";
import { dirOfRel, toDataRel } from "../blend-paths";
import type { SessionUser } from "../types";
import {
  BACKUP_DIRS,
  baseName,
  checkArchiveName,
  hashCandidates,
  isJunkEntry,
  markDenied,
  newMissing,
  planRestore,
  resolvePicks,
  stripPackRoot,
  type ArchiveEntry,
  type ManifestInfo,
  type RestorePick,
  type RestoreRow,
} from "./match";
import { applySteps, precheckSteps, RestoreFailed, sha256Of, type StagedStep } from "./engine";
import { atomicPlace, newId, storeVersion, storedAbs, safeTargetAbs } from "./fsops";
import { relinkEdits } from "./relink";
import { writeDenied } from "./access-fs";
import { restoreAccess } from "../data-related-restore";

const SESSION_TTL_MS = 3 * 60 * 60 * 1000;
const LOCK_STALE_MS = 2 * 60 * 60 * 1000;

export type PreviewResult = {
  sessionId: string;
  runId: string;
  rootRel: string;
  archive: { name: string; sha256: string; size: number; files: number };
  manifest: boolean;
  rows: RestoreRow[];
  warnings: string[];
};

type Session = PreviewResult & { userId: string; dir: string; createdAt: number; entryAbs: Record<string, string> };

export type ApplyJob = {
  runId: string;
  status: "applying" | "applied" | "rolledback" | "failed";
  phase: string;
  index: number;
  total: number;
  result?: ApplyReport;
  error?: string;
};

export type ApplyReport = {
  runId: string;
  applied: { archRel: string; target: string; kind: string; match: string; oldSha256: string; newSha256: string; versionId: string }[];
  relinked: { target: string; edits: number; unresolved: string[] }[];
  missingBefore: number | null;
  missingAfter: number | null;
  newMissing: string[];
  warnings: string[];
};

const g = globalThis as unknown as {
  vdRestoreSessions?: Map<string, Session>;
  vdRestoreJobs?: Map<string, ApplyJob>;
  vdRestoreLock?: string | null;
  vdNameIndex?: { at: number; map: Map<string, string[]> } | null;
};
const sessions = (g.vdRestoreSessions ||= new Map());
const jobs = (g.vdRestoreJobs ||= new Map());

function stagingRoot() {
  return path.join(fileRoot(), "tmp-restore");
}

function maxUnpackBytes() {
  return Number(process.env.DATA_RESTORE_MAX_GB || 50) * 1024 ** 3;
}

export function maxUploadBytes() {
  return Number(process.env.DATA_RESTORE_MAX_UPLOAD_GB || 20) * 1024 ** 3;
}

function runPython(args: string[], timeoutMs: number) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("python3", args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout?.on("data", (d) => {
      out += String(d);
    });
    child.stderr?.on("data", (d) => {
      err = (err + String(d)).slice(-1500);
    });
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Распаковка слишком долгая"));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(t);
      reject(e);
    });
    child.on("close", () => {
      clearTimeout(t);
      if (out.trim()) resolve(out);
      else reject(new Error(err.trim() || "Не удалось разобрать архив"));
    });
  });
}

/** Индекс имён Data (без скрытых папок и папок Back/Backup). Кэш 2 минуты. */
export async function dataNameIndex(force = false) {
  const now = Date.now();
  if (!force && g.vdNameIndex && now - g.vdNameIndex.at < 120_000) return g.vdNameIndex.map;
  const root = dataRoot();
  const map = new Map<string, string[]>();
  let count = 0;
  const walk = async (abs: string, rel: string, depth: number) => {
    if (depth > 24 || count > 300_000) return;
    let rows: import("fs").Dirent[] = [];
    try {
      rows = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const r of rows) {
      if (r.name.startsWith(".")) continue;
      const childRel = rel ? `${rel}/${r.name}` : r.name;
      if (r.isDirectory()) {
        if (BACKUP_DIRS.has(r.name.toLowerCase())) continue;
        await walk(path.join(abs, r.name), childRel, depth + 1);
      } else if (r.isFile()) {
        count += 1;
        const k = r.name.toLowerCase();
        const list = map.get(k);
        if (list) list.push(childRel);
        else map.set(k, [childRel]);
      }
    }
  };
  await walk(root, "", 0);
  g.vdNameIndex = { at: now, map };
  return map;
}

/** Право записи сотрудника в конкретный путь Data: доступ к возврату (data.work, не уволен, scope) + запись на сервере. */
export async function deniedFor(user: SessionUser, rel: string): Promise<string | null> {
  const acc = restoreAccess(user);
  if (!acc.apply) return `нет права записи: ${acc.reason}`;
  return writeDenied(dataRoot(), rel);
}

async function assertWritable(user: SessionUser, rels: string[]) {
  const bad: string[] = [];
  for (const rel of rels) {
    const why = await deniedFor(user, rel);
    if (why) bad.push(`${rel}: ${why}`);
  }
  if (bad.length) throw new Error(bad.slice(0, 6).join("; "));
}

async function kindOfRel(rel: string): Promise<"file" | "dir" | null> {
  try {
    const t = await safeTargetAbs(dataRoot(), rel);
    return t.exists ? "file" : null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.startsWith("Там папка")) return "dir";
    return null;
  }
}

function parseManifest(text: string): ManifestInfo | null {
  try {
    const raw = JSON.parse(text) as { version?: number; root?: string; files?: unknown; hashes?: unknown };
    if (!raw || raw.version !== 1 || !Array.isArray(raw.files)) return null;
    const files: string[] = [];
    for (const f of raw.files) {
      try {
        const n = normalizeRel(String(f));
        if (n) files.push(n);
      } catch {
        continue;
      }
    }
    const hashes: ManifestInfo["hashes"] = {};
    if (raw.hashes && typeof raw.hashes === "object") {
      for (const [k, v] of Object.entries(raw.hashes as Record<string, { server?: string; archive?: string; size?: number }>)) {
        if (v && typeof v.server === "string" && typeof v.archive === "string") hashes[k] = { server: v.server, archive: v.archive, size: v.size };
      }
    }
    let root = "";
    try {
      root = normalizeRel(String(raw.root || ""));
    } catch {
      root = "";
    }
    return { root, files, hashes };
  } catch {
    return null;
  }
}

async function cleanupOldSessions() {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.createdAt > SESSION_TTL_MS) {
      sessions.delete(id);
      await rm(s.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** Разбор загруженного zip без записи в Data. zipAbs — собранный файл из tmp-data (переносится в staging сессии). */
export async function previewRestore(opts: { zipAbs: string; zipName: string; rootRel: string; user: SessionUser }): Promise<PreviewResult> {
  await cleanupOldSessions();
  const rootRel = normalizeRel(opts.rootRel);
  if (!rootRel) throw new Error("Нет файла");
  const sessionId = newId("rs");
  const root = stagingRoot();
  await mkdir(root, { recursive: true });
  const dir = assertInside(root, path.join(root, sessionId));
  await mkdir(dir, { recursive: true });
  try {
    const zipAbs = path.join(dir, "upload.zip");
    try {
      await rename(opts.zipAbs, zipAbs);
    } catch {
      await copyFile(opts.zipAbs, zipAbs);
    }
    const zipSize = (await stat(zipAbs)).size;
    const zipSha = await sha256Of(zipAbs);
    const st = await statfs(dir);
    const free = Number(st.bavail) * Number(st.bsize);
    const limit = Math.min(maxUnpackBytes(), Math.max(0, free - 2 * 1024 ** 3));
    const unpack = path.join(dir, "u");
    const script = path.join(process.cwd(), "scripts", "restore-unzip.py");
    const out = JSON.parse(await runPython([script, zipAbs, unpack, String(limit), "20000", "200"], 30 * 60_000)) as {
      ok: boolean;
      error?: string;
      entries?: { id: string; name: string; size: number; sha256?: string; symlink?: boolean; reject?: string }[];
    };
    if (!out.ok || !out.entries) throw new Error(`Архив не принят: ${out.error || "ошибка"}`);
    const warnings: string[] = [];
    // vd-links.json (не глубже 3 папок) — корень упаковки.
    const manEntry = out.entries
      .filter((e) => !e.symlink && !e.reject && e.sha256 && /(^|\/)vd-links\.json$/i.test(e.name.replace(/\\/g, "/")))
      .sort((a, b) => a.name.length - b.name.length)[0];
    let manifest: ManifestInfo | null = null;
    let packRoot = "";
    if (manEntry) {
      const n = manEntry.name.replace(/\\/g, "/");
      packRoot = n.includes("/") ? n.slice(0, n.lastIndexOf("/")) : "";
      if (packRoot.split("/").length > 3) packRoot = "";
      manifest = parseManifest(await readFile(path.join(unpack, manEntry.id), "utf8"));
      if (!manifest) warnings.push("vd-links.json повреждён — сопоставляем без манифеста (по путям и именам)");
    } else {
      warnings.push("В архиве нет vd-links.json — сопоставляем по путям и именам файлов");
    }
    if (manifest?.root && manifest.root.toLowerCase() !== rootRel.toLowerCase()) {
      throw new Error(`Архив от другого файла: ${manifest.root}. Откройте этот файл в Data и верните архив там.`);
    }
    const entries: ArchiveEntry[] = [];
    const entryAbs: Record<string, string> = {};
    for (const e of out.entries) {
      if (isJunkEntry(e.name)) continue;
      const checked = checkArchiveName(e.name, { symlink: e.symlink });
      let rel = "";
      let rejected = e.reject || "";
      if ("rejected" in checked) rejected = rejected || checked.rejected;
      else {
        const stripped = stripPackRoot(checked.rel, packRoot);
        if (stripped === null) rejected = rejected || "вне папки архива связанных";
        else rel = stripped;
      }
      if (!rejected) {
        try {
          rel = normalizeRel(rel);
        } catch {
          rejected = "некорректный путь";
        }
      }
      entries.push({ id: e.id, name: e.name, rel: rejected ? "" : rel, size: e.size, sha256: e.sha256 || "", rejected: rejected || undefined });
      if (!rejected) entryAbs[e.id] = assertInside(unpack, path.join(unpack, e.id));
    }
    const nameIndex = await dataNameIndex();
    const kinds = new Map<string, "file" | "dir" | null>();
    for (const e of entries) if (e.rel) kinds.set(e.rel, await kindOfRel(e.rel));
    const kindOf = (rel: string) => (kinds.has(rel) ? kinds.get(rel)! : null);
    const serverSha = new Map<string, string>();
    for (const rel of hashCandidates({ entries, manifest, rootRel, kindOf, nameIndex })) {
      try {
        const t = await safeTargetAbs(dataRoot(), rel);
        if (t.exists) serverSha.set(rel, await sha256Of(t.abs));
      } catch {
        continue;
      }
    }
    const planned = planRestore({ entries, manifest, rootRel, kindOf, nameIndex, serverSha });
    // Право записи — по каждому целевому пути (и кандидатам конфликта) до показа превью.
    const deniedMap = new Map<string, string | null>();
    for (const r of planned) {
      for (const t of [r.target, ...(r.candidates || [])]) if (t && !deniedMap.has(t)) deniedMap.set(t, await deniedFor(opts.user, t));
    }
    const rows = markDenied(planned, (rel) => deniedMap.get(rel) ?? null);
    const run = await prisma.dataRestoreRun.create({
      data: {
        userId: opts.user.id,
        userName: opts.user.fullName || opts.user.login,
        rootRel,
        archiveName: opts.zipName.slice(0, 200),
        archiveSha256: zipSha,
        archiveSize: zipSize,
        status: "preview",
      },
    });
    const result: PreviewResult = {
      sessionId,
      runId: run.id,
      rootRel,
      archive: { name: opts.zipName, sha256: zipSha, size: zipSize, files: entries.length },
      manifest: Boolean(manifest),
      rows,
      warnings,
    };
    const session: Session = { ...result, userId: opts.user.id, dir, createdAt: Date.now(), entryAbs };
    sessions.set(sessionId, session);
    await writeFile(path.join(dir, "session.json"), JSON.stringify(session), "utf8");
    await rm(zipAbs, { force: true }).catch(() => {});
    return result;
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}

async function loadSession(sessionId: string): Promise<Session | null> {
  if (!/^rs[a-z0-9]{8,40}$/.test(sessionId)) return null;
  const hit = sessions.get(sessionId);
  if (hit) return hit;
  try {
    const dir = assertInside(stagingRoot(), path.join(stagingRoot(), sessionId));
    const s = JSON.parse(await readFile(path.join(dir, "session.json"), "utf8")) as Session;
    if (Date.now() - s.createdAt > SESSION_TTL_MS) return null;
    sessions.set(sessionId, s);
    return s;
  } catch {
    return null;
  }
}

export async function cancelRestore(sessionId: string, userId: string) {
  const s = await loadSession(sessionId);
  if (!s || s.userId !== userId) return false;
  sessions.delete(sessionId);
  await rm(s.dir, { recursive: true, force: true }).catch(() => {});
  await prisma.dataRestoreRun.updateMany({ where: { id: s.runId, status: "preview" }, data: { status: "cancelled" } });
  return true;
}

async function lockPath() {
  await mkdir(stagingRoot(), { recursive: true });
  return path.join(stagingRoot(), "restore.lock");
}

async function takeLock(runId: string) {
  if (g.vdRestoreLock) throw new Error("Сейчас идёт другой возврат архива — подождите пару минут");
  const p = await lockPath();
  try {
    await writeFile(p, JSON.stringify({ runId, at: Date.now(), pid: process.pid }), { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    const st = await stat(p).catch(() => null);
    if (st && Date.now() - st.mtimeMs < LOCK_STALE_MS) throw new Error("Сейчас идёт другой возврат архива — подождите пару минут");
    await writeFile(p, JSON.stringify({ runId, at: Date.now(), pid: process.pid, stale: true }));
  }
  g.vdRestoreLock = runId;
}

async function releaseLock(runId: string) {
  if (g.vdRestoreLock === runId) g.vdRestoreLock = null;
  const p = await lockPath();
  try {
    const raw = JSON.parse(await readFile(p, "utf8")) as { runId?: string };
    if (raw.runId === runId) await rm(p, { force: true });
  } catch {
    /* нет lock-файла */
  }
}

export function restoreJob(runId: string) {
  return jobs.get(runId) || null;
}

function testFault(): ((i: number) => void) | undefined {
  // Только для репетиции на копии: DATA_RESTORE_TEST_FAULTS=1 и DATA_RESTORE_FAIL_AFTER=N → сбой после N-го шага.
  if (process.env.DATA_RESTORE_TEST_FAULTS !== "1") return undefined;
  const n = Number(process.env.DATA_RESTORE_FAIL_AFTER || "");
  if (!Number.isFinite(n) || n < 1) return undefined;
  return (i: number) => {
    if (i + 1 === n) throw new Error(`Тестовый сбой после шага ${n} (DATA_RESTORE_FAIL_AFTER)`);
  };
}

function missingOf(graph: Awaited<ReturnType<typeof collectLinkGraph>>) {
  if (!graph) return null;
  return graph.links.filter((l) => !l.outside && !l.exists).map((l) => l.rel);
}

/** Запуск применения: проверки синхронно (ошибки — сразу человеку), сама запись — фоновой задачей (статус по runId). */
export async function startApply(opts: { sessionId: string; picks: RestorePick[]; user: SessionUser }) {
  const s = await loadSession(opts.sessionId);
  if (!s) throw new Error("Превью устарело — загрузите архив ещё раз");
  if (s.userId !== opts.user.id) throw new Error("Это превью другого сотрудника");
  const kinds = new Map<string, "file" | "dir" | null>();
  const kindOfSync = (rel: string) => kinds.get(rel) ?? null;
  // Предзаполнить kinds для целей и выбранных папок.
  for (const r of s.rows) {
    for (const t of [r.target, ...(r.candidates || [])]) if (t) kinds.set(t, await kindOfRel(t));
  }
  for (const p of opts.picks) {
    const r = s.rows.find((x) => x.id === p.id);
    if (r && p.addDir !== undefined) {
      try {
        const t = normalizeRel(`${normalizeRel(p.addDir)}/${r.name}`);
        kinds.set(t, await kindOfRel(t));
      } catch {
        continue;
      }
    }
  }
  const { steps, errors } = resolvePicks(s.rows, opts.picks, kindOfSync, normalizeRel);
  if (errors.length) throw new Error(errors.slice(0, 6).join("; "));
  if (!steps.length) throw new Error("Нечего применять: всё без изменений или снято");
  // Повторно на применении: право по каждому целевому пути (в т.ч. выбранные вручную цели и папки).
  await assertWritable(opts.user, steps.map((x) => x.target));
  await takeLock(s.runId);
  const job: ApplyJob = { runId: s.runId, status: "applying", phase: "Проверяю", index: 0, total: steps.length };
  jobs.set(s.runId, job);
  await prisma.dataRestoreRun.update({ where: { id: s.runId }, data: { status: "applying" } });
  void runApply(s, steps, opts.user, job).finally(() => releaseLock(s.runId));
  return { runId: s.runId, steps: steps.length };
}

async function runApply(s: Session, finals: ReturnType<typeof resolvePicks>["steps"], user: SessionUser, job: ApplyJob) {
  const warnings: string[] = [];
  const root = dataRoot();
  const stageDir = path.join(s.dir, "stage");
  const relinked: ApplyReport["relinked"] = [];
  let missingBefore: string[] | null = null;
  try {
    job.phase = "Связи до возврата";
    try {
      missingBefore = missingOf(await collectLinkGraph(s.rootRel, {}));
    } catch (e) {
      warnings.push(`Связи до возврата не прочитаны: ${e instanceof Error ? e.message : String(e)}`);
    }
    // staging: копии + перепривязка путей .blend. Сбой здесь — в Data ничего не записано.
    await mkdir(stageDir, { recursive: true });
    const placed = new Map<string, string>();
    for (const f of finals) placed.set(f.archRel.toLowerCase(), f.target);
    const archByName = new Map<string, string[]>();
    for (const f of finals) {
      const k = baseName(f.target).toLowerCase();
      archByName.set(k, [...(archByName.get(k) || []), f.target]);
    }
    const nameIndex = await dataNameIndex();
    const existsCache = new Map<string, boolean>();
    const placedTargets = new Set(finals.map((f) => f.target.toLowerCase()));
    const existsNow = async (rel: string) => {
      if (placedTargets.has(rel.toLowerCase())) return true;
      if (!existsCache.has(rel)) existsCache.set(rel, (await kindOfRel(rel)) === "file");
      return existsCache.get(rel)!;
    };
    const staged: StagedStep[] = [];
    const canBlender = await blenderAvailable();
    let i = 0;
    for (const f of finals) {
      i += 1;
      job.phase = "Готовлю файлы";
      job.index = i;
      const src = s.entryAbs[f.id];
      if (!src) throw new Error(`${f.archRel}: нет в распакованном архиве`);
      let srcAbs = src;
      if (/\.blend$/i.test(f.target)) {
        if (!canBlender) {
          warnings.push(`${f.target}: Blender недоступен — пути внутри .blend не пересчитаны`);
        } else {
          const dest = assertInside(stageDir, path.join(stageDir, `${f.id}-${baseName(f.target)}`));
          await copyFile(src, dest);
          const deps = await blendDepsViaBlender(dest);
          const relPaths = deps.rows
            .filter((r) => !r.packed && r.filepath.startsWith("//"))
            .map((r) => r.filepath);
          // exists() должен быть синхронным для relinkEdits — заранее спросим диск.
          const known = new Map<string, boolean>();
          for (const raw of relPaths) {
            const t = toDataRel(raw, dirOfRel(f.archRel));
            if (t) known.set(t, await existsNow(t));
          }
          const byName = (name: string) => {
            const k = name.toLowerCase();
            const inRun = archByName.get(k) || [];
            if (inRun.length === 1) return inRun[0];
            if (inRun.length > 1) return "";
            const hits = nameIndex.get(k) || [];
            return hits.length === 1 ? hits[0] : "";
          };
          const { edits, unresolved } = relinkEdits(deps.rows, f.archRel, f.target, {
            placed,
            exists: (rel) => known.get(rel) ?? false,
            byName,
          });
          if (edits.length) {
            const res = await remapViaBlender(dest, edits, await isZstdBlend(dest));
            if (res.applied.length < edits.length) warnings.push(`${f.target}: перепривязано ${res.applied.length} из ${edits.length}`);
          }
          relinked.push({ target: f.target, edits: edits.length, unresolved });
          srcAbs = dest;
        }
      }
      const st = await stat(srcAbs);
      staged.push({ ...f, srcAbs, newSha256: srcAbs === src ? f.sha256 : await sha256Of(srcAbs), newSize: st.size });
    }
    job.phase = "Проверяю цели";
    await assertWritable(user, staged.map((x) => x.target));
    const pre = await precheckSteps(root, staged);
    if (pre.length) throw new Error(pre.slice(0, 6).join("; "));
    job.phase = "Записываю";
    const applied = await applySteps({
      dataRoot: root,
      runId: s.runId,
      steps: staged,
      fault: testFault(),
      onProgress: (n, total) => {
        job.index = n;
        job.total = total;
      },
    });
    // Аудит и версии в БД.
    for (const rec of applied) {
      if (rec.versionId) {
        await prisma.dataFileVersion.create({
          data: {
            id: rec.versionId,
            rel: rec.step.target,
            sha256: rec.oldSha256,
            size: rec.oldSize,
            storedRel: rec.storedRel,
            reason: "restore",
            runId: s.runId,
            userId: user.id,
          },
        });
      }
    }
    await writeActions(s, staged, applied);
    job.phase = "Обновляю связи";
    let missingAfter: string[] | null = null;
    try {
      const info = await loadBlendLinks(s.rootRel, { refresh: true, writeSidecar: true });
      missingAfter = info.links.filter((l) => !l.outside && !l.exists).map((l) => l.rel);
    } catch (e) {
      warnings.push(`Связи после возврата не прочитаны: ${e instanceof Error ? e.message : String(e)}`);
    }
    const fresh = missingBefore && missingAfter ? newMissing(missingBefore, missingAfter) : [];
    await prisma.dataRestoreRun.update({
      where: { id: s.runId },
      data: {
        status: "applied",
        appliedAt: new Date(),
        missingBefore: missingBefore ? missingBefore.length : null,
        missingAfter: missingAfter ? missingAfter.length : null,
        newMissing: fresh.join("\n").slice(0, 4000),
        error: warnings.join("\n").slice(0, 2000),
      },
    });
    job.result = {
      runId: s.runId,
      applied: applied.map((r) => ({
        archRel: r.step.archRel,
        target: r.step.target,
        kind: r.step.kind,
        match: r.step.match,
        oldSha256: r.oldSha256,
        newSha256: r.step.newSha256,
        versionId: r.versionId,
      })),
      relinked,
      missingBefore: missingBefore ? missingBefore.length : null,
      missingAfter: missingAfter ? missingAfter.length : null,
      newMissing: fresh,
      warnings,
    };
    job.status = "applied";
    job.phase = "Готово";
    sessions.delete(s.sessionId);
    await rm(s.dir, { recursive: true, force: true }).catch(() => {});
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const rolled = e instanceof RestoreFailed;
    job.status = rolled ? "rolledback" : "failed";
    job.error = rolled
      ? `${msg}. Откат: возвращено ${e.rolledBack} из ${e.applied.length}${e.rollbackErrors.length ? `; ошибки отката: ${e.rollbackErrors.join("; ")}` : ""}`
      : msg;
    job.phase = rolled ? "Откатил" : "Ошибка";
    await prisma.dataRestoreRun
      .update({ where: { id: s.runId }, data: { status: job.status, error: job.error.slice(0, 2000) } })
      .catch(() => {});
    if (rolled) {
      await writeActions(s, [], [], e.applied.map((a) => a.step.target)).catch(() => {});
    }
  }
}

async function writeActions(
  s: Session,
  staged: StagedStep[],
  applied: Awaited<ReturnType<typeof applySteps>>,
  rolledBackTargets: string[] = [],
) {
  const byId = new Map(applied.map((a) => [a.step.id, a]));
  const stagedIds = new Set(staged.map((x) => x.id));
  const rows = s.rows.map((r) => {
    const a = byId.get(r.id);
    const st = staged.find((x) => x.id === r.id);
    return {
      runId: s.runId,
      archRel: r.archRel.slice(0, 400),
      targetRel: (a?.step.target || st?.target || r.target || "").slice(0, 400),
      action: a ? a.step.kind : stagedIds.has(r.id) ? "skip" : r.action === "unchanged" || r.action === "rejected" || r.action === "denied" ? r.action : "skip",
      matchBy: a?.step.match || r.match,
      oldSha256: a?.oldSha256 || r.oldSha256 || "",
      newSha256: a?.step.newSha256 || r.sha256 || "",
      versionId: a?.versionId || "",
      note: (rolledBackTargets.length ? "откат прогона" : r.note || "").slice(0, 300),
      applied: Boolean(a),
    };
  });
  await prisma.dataRestoreAction.createMany({ data: rows });
}

export async function listRuns(rootRel: string, take = 20) {
  return prisma.dataRestoreRun.findMany({
    where: { rootRel, status: { not: "preview" } },
    orderBy: { createdAt: "desc" },
    take,
    include: { actions: { where: { action: { in: ["replace", "add"] } }, take: 200 } },
  });
}

export async function listVersions(rels: string[]) {
  if (!rels.length) return [];
  return prisma.dataFileVersion.findMany({ where: { rel: { in: rels } }, orderBy: { createdAt: "desc" }, take: 100 });
}

/** «Вернуть эту версию»: текущий файл уходит в новую версию, выбранная — атомарно на место. Ничего не удаляется. */
export async function restoreVersion(versionId: string, user: SessionUser) {
  const v = await prisma.dataFileVersion.findUnique({ where: { id: versionId } });
  if (!v) throw new Error("Нет такой версии");
  await assertWritable(user, [normalizeRel(v.rel)]);
  const runId = newId("vr");
  await takeLock(runId);
  try {
    const root = dataRoot();
    const src = storedAbs(root, v.storedRel);
    await stat(src);
    const t = await safeTargetAbs(root, normalizeRel(v.rel));
    let keepId = "";
    if (t.exists) {
      keepId = newId("v");
      const oldSha = await sha256Of(t.abs);
      const kept = await storeVersion(root, t.abs, keepId);
      await prisma.dataFileVersion.create({
        data: { id: keepId, rel: v.rel, sha256: oldSha, size: t.size, storedRel: kept.storedRel, reason: "before-version-restore", userId: user.id },
      });
    }
    await atomicPlace(src, t.abs, runId);
    await prisma.dataFileVersion.update({ where: { id: v.id }, data: { restoredAt: new Date() } });
    return { rel: v.rel, keptVersionId: keepId };
  } finally {
    await releaseLock(runId);
  }
}
