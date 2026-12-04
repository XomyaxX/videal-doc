import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userCan } from "@/lib/types";
import { canAccessPipeTask } from "@/lib/pipe-server";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id }, select: { id: true, kind: true, deletedAt: true } });
  if (!task) return NextResponse.json({ error: "Нет задачи" }, { status: 404 });
  if (task.kind !== "pipe") return NextResponse.json({ error: "Только для задач пайплайна" }, { status: 400 });
  if (task.deletedAt) return NextResponse.json({ error: "Задача удалена" }, { status: 400 });
  if (!(await canAccessPipeTask(session.user, id))) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  const ids = body?.orderedIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x: unknown) => typeof x === "string")) {
    return NextResponse.json({ error: "orderedIds: string[]" }, { status: 400 });
  }
  if (new Set(ids).size !== ids.length) return NextResponse.json({ error: "Дубли в orderedIds" }, { status: 400 });
  const files = await prisma.taskFile.findMany({
    where: { taskId: id },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    select: { id: true },
  });
  const own = new Set(files.map((f) => f.id));
  if (!ids.every((x: string) => own.has(x))) {
    return NextResponse.json({ error: "Файл не из этой задачи" }, { status: 400 });
  }
  const rest = files.map((f) => f.id).filter((x) => !ids.includes(x));
  const order = [...ids, ...rest];
  await prisma.$transaction(order.map((fid, i) => prisma.taskFile.update({ where: { id: fid }, data: { sortOrder: i } })));
  return NextResponse.json({ ok: true, orderedIds: order });
}
