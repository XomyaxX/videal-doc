import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { userCan } from "@/lib/types";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { refreshHolidays } from "@/lib/holidays";
import { parseHolidayBody } from "@/lib/holiday-input";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session || !userCan(session.user, "calendar.holidays")) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data = parseHolidayBody(body);
  if (data.title === "") return NextResponse.json({ error: "Название" }, { status: 400 });
  const row = await prisma.holiday.update({ where: { id }, data }).catch(() => null);
  if (!row) return NextResponse.json({ error: "Не найдено" }, { status: 404 });
  await audit({ userId: session.user.id, action: "holiday.update", entity: "Holiday", entityId: id, details: `${row.ymd} ${JSON.stringify(data)}` });
  await refreshHolidays(true);
  return NextResponse.json(row);
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session || !userCan(session.user, "calendar.holidays")) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  const { id } = await ctx.params;
  const row = await prisma.holiday.update({ where: { id }, data: { deletedAt: new Date() } }).catch(() => null);
  if (!row) return NextResponse.json({ error: "Не найдено" }, { status: 404 });
  await audit({ userId: session.user.id, action: "holiday.delete", entity: "Holiday", entityId: id, details: `${row.ymd} ${row.title}` });
  await refreshHolidays(true);
  return NextResponse.json({ ok: true });
}
