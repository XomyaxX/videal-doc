import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { userCan } from "@/lib/types";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { refreshHolidays, holidaysBetween } from "@/lib/holidays";
import { BUILTIN_HOLIDAYS } from "@/lib/holiday-days";
import { parseHolidayBody, shortDayMinutesError } from "@/lib/holiday-input";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const y = new Date().getFullYear();
  const from = req.nextUrl.searchParams.get("from") || `${y}-01-01`;
  const to = req.nextUrl.searchParams.get("to") || `${y}-12-31`;
  if (!YMD.test(from.slice(0, 10)) || !YMD.test(to.slice(0, 10))) return NextResponse.json({ error: "from/to" }, { status: 400 });
  await refreshHolidays();
  return NextResponse.json({ holidays: holidaysBetween(from.slice(0, 10), to.slice(0, 10)) });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "calendar.holidays")) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === "load_ru") {
    const year = String(body.year || new Date().getFullYear());
    let n = 0;
    for (const h of BUILTIN_HOLIDAYS.filter((x) => x.ymd.startsWith(year))) {
      const ex = await prisma.holiday.findUnique({ where: { ymd: h.ymd } });
      if (ex && !ex.deletedAt) continue;
      await prisma.holiday.upsert({
        where: { ymd: h.ymd },
        create: { ymd: h.ymd, title: h.title, kind: h.kind, region: "RU", dayOff: h.dayOff, greet: h.greet, createdById: session.user.id },
        update: { title: h.title, kind: h.kind, dayOff: h.dayOff, greet: h.greet, deletedAt: null },
      });
      n++;
    }
    await audit({ userId: session.user.id, action: "holiday.create", entity: "Holiday", details: `load_ru ${year}: ${n}` });
    await refreshHolidays(true);
    return NextResponse.json({ ok: true, added: n });
  }
  const ymd = String(body.ymd || "");
  if (!YMD.test(ymd)) return NextResponse.json({ error: "Дата" }, { status: 400 });
  const data = parseHolidayBody(body);
  if (!data.title) return NextResponse.json({ error: "Название" }, { status: 400 });
  const shortErr = shortDayMinutesError(data.kind, body.shortMinutes);
  if (shortErr) return NextResponse.json({ error: shortErr }, { status: 400 });
  const ex = await prisma.holiday.findUnique({ where: { ymd } });
  if (ex && !ex.deletedAt) return NextResponse.json({ error: "На эту дату уже есть запись" }, { status: 409 });
  const row = ex
    ? await prisma.holiday.update({ where: { ymd }, data: { kind: "federal", region: "RU", dayOff: true, greet: true, greetText: null, shortMinutes: 0, ...data, deletedAt: null } })
    : await prisma.holiday.create({ data: { ymd, title: String(data.title), ...data, createdById: session.user.id } });
  await audit({ userId: session.user.id, action: "holiday.create", entity: "Holiday", entityId: row.id, details: `${ymd} ${row.title}` });
  await refreshHolidays(true);
  return NextResponse.json(row);
}
