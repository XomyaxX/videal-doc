import { prisma } from "@/lib/prisma";
import type { HolidayMark } from "./types";

export async function holidaysForYear(year: number): Promise<HolidayMark[]> {
  const rows = await prisma.holiday.findMany({
    where: { deletedAt: null, ymd: { gte: `${year}-01-01`, lte: `${year + 1}-01-31` } },
    orderBy: { ymd: "asc" },
    select: { ymd: true, title: true, dayOff: true, kind: true },
  });
  return rows.map((r) => ({ ymd: r.ymd, title: r.title, dayOff: r.dayOff, kind: r.kind }));
}
