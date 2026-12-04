import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { userCan } from "@/lib/types";
import { prisma } from "@/lib/prisma";
import { audit, auditRequestIp } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { officeYmd } from "@/lib/dates";
import { fmtYmdRu } from "@/lib/suspension";
import { resolveActorName, suspendBlocked } from "@/lib/suspension-guard";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await params;
  if (id !== session.user.id && !userCan(session.user, "users.suspend") && !userCan(session.user, "users.manage")) {
    return NextResponse.json({ error: "Нет права" }, { status: 403 });
  }
  const rows = await prisma.userSuspension.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" } });
  const items = await Promise.all(
    rows.map(async (r) => ({ ...r, createdByName: await resolveActorName(r.createdById) })),
  );
  return NextResponse.json({ items });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await params;
  const blocked = await suspendBlocked(session.user, id);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { fromYmd?: string; toYmd?: string; reason?: string } | null;
  const today = officeYmd();
  const fromYmd = String(body?.fromYmd || today).trim();
  const toYmd = String(body?.toYmd || "").trim();
  const reason = String(body?.reason || "").trim().slice(0, 500);
  if (!YMD.test(fromYmd) || !YMD.test(toYmd)) return NextResponse.json({ error: "Укажите даты" }, { status: 400 });
  if (fromYmd > toYmd) return NextResponse.json({ error: "Дата «с» позже даты «по»" }, { status: 400 });
  if (toYmd < today) return NextResponse.json({ error: "Период уже прошёл" }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "Укажите причину" }, { status: 400 });
  const overlap = await prisma.userSuspension.findFirst({
    where: { userId: id, liftedAt: null, fromYmd: { lte: toYmd }, toYmd: { gte: fromYmd } },
  });
  if (overlap) return NextResponse.json({ error: "Уже есть отстранение на эти даты" }, { status: 409 });
  const row = await prisma.userSuspension.create({
    data: { userId: id, fromYmd, toYmd, reason, createdById: session.user.id, readOnly: true },
  });
  await audit({
    userId: session.user.id,
    action: "user.suspend",
    entity: "user",
    entityId: id,
    details: JSON.stringify({ suspensionId: row.id, fromYmd, toYmd, reason }),
    ip: auditRequestIp(req),
  });
  await notify({
    userId: id,
    title: "Отстранение от работы",
    body: `С ${fmtYmdRu(fromYmd)} по ${fmtYmdRu(toYmd)} включительно. Причина: ${reason}. Доступен только просмотр.`,
    link: "/",
    urgency: "urgent",
  }).catch(() => {});
  return NextResponse.json({ ok: true, item: row });
}
