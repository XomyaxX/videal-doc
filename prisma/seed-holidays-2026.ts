/** Идемпотентно: праздники РФ 2026 (ТК РФ ст.112) в Holiday, upsert по ymd. Переносы — вручную. */
import { PrismaClient } from "@prisma/client";
import { BUILTIN_HOLIDAYS } from "../src/lib/holiday-days";

const prisma = new PrismaClient();
async function main() {
  for (const h of BUILTIN_HOLIDAYS) {
    const ex = await prisma.holiday.findUnique({ where: { ymd: h.ymd } });
    if (ex) {
      console.log(`exists ${h.ymd} ${ex.title} dayOff=${ex.dayOff} greet=${ex.greet}`);
      continue;
    }
    await prisma.holiday.create({
      data: { ymd: h.ymd, title: h.title, kind: h.kind, region: "RU", dayOff: h.dayOff, greet: h.greet, createdById: "system" },
    });
    console.log(`created ${h.ymd} ${h.title}`);
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
