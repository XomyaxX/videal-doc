import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { auditRemote, auditRequestIp } from "@/lib/audit";
import { FolderZipError, folderZipResponse, planFolderZip } from "@/lib/data-folder-zip";
import { canViewData, normalizeRel } from "@/lib/share-data";

export const dynamic = "force-dynamic";
export const maxDuration = 1800;

/** GET /api/data/zip?p=<rel>[&check=1] — download a /data folder as zip (streamed). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужен вход" }, { status: 401 });
  if (!canViewData(session.user)) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  let rel = "";
  try {
    rel = normalizeRel(req.nextUrl.searchParams.get("p") || "");
  } catch {
    return NextResponse.json({ error: "Некорректный путь" }, { status: 400 });
  }
  const check = req.nextUrl.searchParams.get("check") === "1";
  try {
    const plan = await planFolderZip(rel);
    if (check) {
      return NextResponse.json({ ok: true, files: plan.files.length, bytes: plan.bytes });
    }
    await auditRemote({
      user: session.user,
      action: "data.folder.zip",
      entity: "data",
      entityId: rel.slice(0, 200),
      details: `${rel} · ${plan.files.length} файлов · ${plan.bytes} B`,
      ip: auditRequestIp(req),
    });
    return await folderZipResponse(plan, req.signal);
  } catch (e) {
    if (e instanceof FolderZipError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Не удалось собрать архив" }, { status: 500 });
  }
}
