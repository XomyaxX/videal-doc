import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { audit, auditRequestIp } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { suspendBlocked } from "@/lib/suspension-guard";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; sid: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id, sid } = await params;
  const blocked = await suspendBlocked(session.user, id);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const row = await prisma.userSuspension.findFirst({ where: { id: sid, userId: id } });
  if (!row) return NextResponse.json({ error: "Не найдено" }, { status: 404 });
  if (row.liftedAt) return NextResponse.json({ ok: true, already: true });
  await prisma.userSuspension.update({
    where: { id: sid },
    data: { liftedAt: new Date(), liftedById: session.user.id },
  });
  await audit({
    userId: session.user.id,
    action: "user.suspend_lift",
    entity: "user",
    entityId: id,
    details: JSON.stringify({ suspensionId: sid }),
    ip: auditRequestIp(req),
  });
  await notify({ userId: id, title: "Отстранение снято", body: "Можно снова отмечаться и работать.", link: "/", urgency: "info" }).catch(() => {});
  return NextResponse.json({ ok: true });
}
