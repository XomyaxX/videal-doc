import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userCan } from "@/lib/types";
import { isPipeManager, userPipeDepts, type PipeDept } from "@/lib/pipe-board";
import { buildPipeProjectReportPdf } from "@/lib/pdf/pipe-report";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  const projectId = String(req.nextUrl.searchParams.get("projectId") || "");
  const p = await prisma.pipeProject.findUnique({ where: { id: projectId } });
  if (!p) return NextResponse.json({ error: "Нет проекта" }, { status: 404 });
  const manager = isPipeManager(session.user);
  const visible =
    userPipeDepts(session.user).includes(p.dept as PipeDept) && (manager || (p.published && !!p.completedAt));
  if (!visible) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  let buf: Buffer | null = null;
  if (p.reportPath) buf = await fs.readFile(p.reportPath).catch(() => null);
  if (!buf) {
    try {
      buf = (await buildPipeProjectReportPdf(projectId)).buffer;
    } catch (e) {
      console.error("pipe report", e);
      return NextResponse.json({ error: "Отчёт не найден" }, { status: 404 });
    }
  }
  const name = `pipe-report-${projectId}.pdf`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(`Отчёт ${p.name}.pdf`)}`,
      "Cache-Control": "no-store",
    },
  });
}
