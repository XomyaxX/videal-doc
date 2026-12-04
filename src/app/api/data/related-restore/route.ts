// Возврат архива «Связанных файлов» v2: применение выбранного в превью, отмена, статус, история и версии.
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { auditRemote, auditRequestIp } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { relatedRestoreEnabled, restoreAccess } from "@/lib/data-related-restore";
import { cancelRestore, listRuns, listVersions, restoreJob, restoreVersion, startApply } from "@/lib/restore-v2/server";
import type { RestorePick } from "@/lib/restore-v2/match";
import { normalizeRel } from "@/lib/share-data";

export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  // История и версии: флаг, круг (scope), data.view, активная учётка.
  const acc = restoreAccess(session.user);
  if (!acc.view) return NextResponse.json({ error: acc.reason, disabled: !relatedRestoreEnabled() }, { status: 403 });
  const runId = req.nextUrl.searchParams.get("run") || "";
  if (runId) {
    const job = restoreJob(runId);
    if (job) return NextResponse.json(job);
    const run = await prisma.dataRestoreRun.findUnique({ where: { id: runId } });
    if (!run) return NextResponse.json({ error: "Нет такого возврата" }, { status: 404 });
    return NextResponse.json({ runId, status: run.status, phase: run.status, index: 0, total: 0, error: run.error || undefined });
  }
  let rel = "";
  try {
    rel = normalizeRel(req.nextUrl.searchParams.get("p") || "");
  } catch {
    return NextResponse.json({ error: "Некорректный путь" }, { status: 400 });
  }
  if (!rel) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  const runs = await listRuns(rel);
  const rels = [...new Set([rel, ...runs.flatMap((r) => r.actions.map((a) => a.targetRel)).filter(Boolean)])];
  const versions = await listVersions(rels);
  return NextResponse.json({ runs, versions });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Писать в Data нельзя" }, { status: 403 });
  // Применение, отмена, «Вернуть эту версию»: флаг, круг (scope), data.work, активная учётка; путь — ещё раз в server.ts.
  const acc = restoreAccess(session.user);
  if (!acc.apply) return NextResponse.json({ error: acc.reason, disabled: !relatedRestoreEnabled() }, { status: 403 });
  const body = (await req.json().catch(() => null)) as {
    op?: string;
    sessionId?: string;
    picks?: RestorePick[];
    versionId?: string;
  } | null;
  const op = String(body?.op || "");
  try {
    if (op === "apply") {
      const picks = Array.isArray(body?.picks)
        ? body!.picks!.slice(0, 20000).map((p) => ({
            id: String(p.id || ""),
            apply: Boolean(p.apply),
            target: p.target ? String(p.target) : undefined,
            addDir: p.addDir !== undefined && p.addDir !== null ? String(p.addDir) : undefined,
          }))
        : [];
      const res = await startApply({ sessionId: String(body?.sessionId || ""), picks, user: session.user });
      await auditRemote({
        user: session.user,
        action: "data.related.restore",
        entity: "data",
        entityId: res.runId,
        details: `run=${res.runId} steps=${res.steps}`,
        ip: auditRequestIp(req),
        throttle: false,
      });
      return NextResponse.json({ ok: true, ...res }, { status: 202 });
    }
    if (op === "cancel") {
      await cancelRestore(String(body?.sessionId || ""), session.user.id);
      return NextResponse.json({ ok: true });
    }
    if (op === "version-restore") {
      const res = await restoreVersion(String(body?.versionId || ""), session.user);
      await auditRemote({
        user: session.user,
        action: "data.related.version.restore",
        entity: "data",
        entityId: res.rel.slice(0, 200),
        details: `version=${body?.versionId} kept=${res.keptVersionId}`,
        ip: auditRequestIp(req),
        throttle: false,
      });
      return NextResponse.json({ ok: true, ...res });
    }
    return NextResponse.json({ error: "Неизвестная операция" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 400 });
  }
}
