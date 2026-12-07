import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui";
import { HolidaysAdmin } from "./HolidaysAdmin";

export const dynamic = "force-dynamic";

export default async function HolidaysPage() {
  await requirePermission("calendar.holidays");
  const rows = await prisma.holiday.findMany({ where: { deletedAt: null }, orderBy: { ymd: "asc" } });
  return (
    <div>
      <PageHeader title="Праздники" subtitle="Производственный календарь: выходные, переносы, корпоративные даты и поздравления" />
      <HolidaysAdmin
        rows={rows.map((r) => ({ id: r.id, ymd: r.ymd, title: r.title, kind: r.kind, dayOff: r.dayOff, greet: r.greet, greetText: r.greetText || "", shortMinutes: r.shortMinutes }))}
      />
    </div>
  );
}
