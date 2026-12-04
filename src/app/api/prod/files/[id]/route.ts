import { NextRequest, NextResponse } from "next/server";
import { readFile, unlink } from "fs/promises";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userCan } from "@/lib/types";
import { canSeeProdTask, shareRoot } from "@/lib/prod";
import { assertInside, fileRoot } from "@/lib/files";
import { canAccessPipeTask } from "@/lib/pipe-server";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const rec = await prisma.taskFile.findUnique({
    where: { id },
    include: { task: { include: { assignee: { include: { department: true } } } } },
  });
  if (!rec) return NextResponse.json({ error: "Нет файла" }, { status: 404 });
  if (rec.task.kind === "pipe") {
    if (!(await canAccessPipeTask(session.user, rec.task.id))) {
      return NextResponse.json({ error: "Нет права" }, { status: 403 });
    }
  } else if (!canSeeProdTask(session.user, rec.task)) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const root = rec.task.kind === "pipe" ? fileRoot() : shareRoot();
  const buf = await readFile(assertInside(root, rec.absPath));
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": rec.mimeType || "application/octet-stream",
      "Content-Disposition": `${req.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${asciiName(rec.originalName)}"; filename*=UTF-8''${encodeURIComponent(rec.originalName)}`,
      "Content-Length": String(buf.length),
    },
  });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const rec = await prisma.taskFile.findUnique({ where: { id }, include: { task: true } });
  if (!rec) return NextResponse.json({ error: "Нет файла" }, { status: 404 });
  if (rec.task.kind !== "pipe") {
    return NextResponse.json({ error: "Удаление доступно только для файлов пайплайна" }, { status: 400 });
  }
  if (rec.task.deletedAt) return NextResponse.json({ error: "Задача удалена" }, { status: 400 });
  if (!(await canAccessPipeTask(session.user, rec.task.id))) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  try {
    await unlink(assertInside(fileRoot(), rec.absPath));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") return NextResponse.json({ error: "Не удалось удалить файл с диска" }, { status: 500 });
  }
  await prisma.taskFile.delete({ where: { id: rec.id } });
  await prisma.taskEvent.create({
    data: { taskId: rec.task.id, userId: session.user.id, action: "file-delete", body: rec.originalName },
  });
  return NextResponse.json({ ok: true });
}

function asciiName(n: string) {
  return n.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
}
