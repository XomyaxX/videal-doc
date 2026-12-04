/**
 * Разовое (идемпотентное) отстранение Лаптева 2026-11-03 … 2026-11-07 включительно, read-only.
 * Запуск: npx tsx prisma/suspend-laptev-20261103.ts
 */
import { PrismaClient } from "@prisma/client";
import { dutyRoster, pickByWorkday, pickCleanPair, isWorkday, isCleanDay, addDaysYmd } from "../src/lib/duty";

const prisma = new PrismaClient();
const LOGIN = "laptev";
const EXPECT_ID = "cmtcq533l000712e0k3dwu1na";
const FROM = "2026-11-03";
const TO = "2026-11-07";
const VOID_DAY = "2026-11-03";
const REASON = "Отстранение по решению руководства (до пятницы)";
const SEED_ID = "susp_laptev_20261103";

function parseList(raw: string) {
  try {
    const p = JSON.parse(raw || "[]");
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

async function main() {
  const user = await prisma.user.findFirst({ where: { login: LOGIN, deletedAt: null }, include: { role: true } });
  if (!user) throw new Error("laptev not found");
  if (user.id !== EXPECT_ID) throw new Error(`unexpected id ${user.id}`);
  console.log(`user: ${user.lastName} ${user.firstName} ${user.middleName} · role=${user.role.code} · status=${user.status}`);

  // 0) users.suspend in DB roles admin/manager (presets only seed new DBs); sublead — explicitly not.
  for (const code of ["admin", "manager"]) {
    const r = await prisma.role.findUnique({ where: { code } });
    if (!r) continue;
    const list = parseList(r.permissions);
    if (!list.includes("users.suspend")) {
      list.push("users.suspend");
      await prisma.role.update({ where: { id: r.id }, data: { permissions: JSON.stringify(list) } });
      console.log(`role ${code}: +users.suspend`);
    } else console.log(`role ${code}: users.suspend already`);
  }
  const sub = await prisma.role.findUnique({ where: { code: "sublead" } });
  if (sub) {
    const list = parseList(sub.permissions);
    if (list.includes("users.suspend")) {
      await prisma.role.update({ where: { id: sub.id }, data: { permissions: JSON.stringify(list.filter((p) => p !== "users.suspend")) } });
      console.log("role sublead: -users.suspend");
    } else console.log("role sublead: no users.suspend (ok)");
  }

  // 1) suspension row
  const existing = await prisma.userSuspension.findFirst({
    where: { userId: user.id, liftedAt: null, fromYmd: { lte: FROM }, toYmd: { gte: FROM } },
  });
  let created = false;
  let susp = existing;
  if (!susp) {
    susp = await prisma.userSuspension.create({
      data: { id: SEED_ID, userId: user.id, fromYmd: FROM, toYmd: TO, reason: REASON, createdById: "system", readOnly: true },
    });
    created = true;
  }
  console.log(`suspension: ${susp.id} ${susp.fromYmd}..${susp.toYmd} readOnly=${susp.readOnly} createdById=${susp.createdById} ${created ? "CREATED" : "exists"}`);

  if (created) {
    await prisma.auditLog.create({
      data: {
        userId: null,
        action: "user.suspend",
        entity: "user",
        entityId: user.id,
        details: JSON.stringify({ actor: "system", suspensionId: susp.id, fromYmd: FROM, toYmd: TO, reason: REASON, readOnly: true }),
      },
    });
    await prisma.notification.create({
      data: {
        userId: user.id,
        title: "Отстранение от работы",
        body: `С 03.11.2026 по 07.11.2026 включительно. Причина: ${REASON}. Отметки прихода/ухода недоступны. Доступен только просмотр.`,
        link: "/",
        urgency: "urgent",
      },
    });
  }

  // 2) duty 03..07: rotation is computed; suspended person drops from slots in code.
  //    Here: drop explicit overrides naming him, and log dates he would have had.
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" }, select: { dutyOverrides: true } });
  let overrides: Record<string, { clean?: string[]; trash?: string }> = {};
  try {
    overrides = JSON.parse(settings?.dutyOverrides || "{}");
  } catch {
    overrides = {};
  }
  const [men, women] = await Promise.all([dutyRoster("m"), dutyRoster("f")]);
  const dates: string[] = [];
  let changedOverrides = false;
  for (let d = FROM; d <= TO; d = addDaysYmd(d, 1)) {
    if (isWorkday(d) && pickByWorkday(men, d, overrides)?.id === user.id) dates.push(`${d}:trash`);
    if (isCleanDay(d) && pickCleanPair(women, d, overrides).some((p) => p.id === user.id)) dates.push(`${d}:clean`);
    const o = overrides[d];
    if (o?.trash === user.id) {
      delete o.trash;
      changedOverrides = true;
    }
    if (o?.clean?.includes(user.id)) {
      o.clean = o.clean.filter((x) => x !== user.id);
      changedOverrides = true;
    }
    if (o && !o.trash && !o.clean?.length) delete overrides[d];
  }
  if (changedOverrides) {
    await prisma.appSettings.update({ where: { id: "default" }, data: { dutyOverrides: JSON.stringify(overrides) } });
  }
  const dutyLogged = await prisma.auditLog.findFirst({ where: { action: "duty.unassign_suspended", entityId: user.id } });
  if (!dutyLogged) {
    await prisma.auditLog.create({
      data: {
        userId: null,
        action: "duty.unassign_suspended",
        entity: "duty",
        entityId: user.id,
        details: JSON.stringify({ actor: "system", period: `${FROM}..${TO}`, slots: dates, overridesChanged: changedOverrides }),
      },
    });
    // уведомить руководство: слоты пусты (авто-переназначения нет)
    if (dates.length) {
      const admins = await prisma.user.findMany({
        where: { deletedAt: null, status: "active", role: { code: { in: ["superadmin", "admin"] } }, id: { not: user.id } },
        select: { id: true },
      });
      for (const a of admins) {
        await prisma.notification.create({
          data: {
            userId: a.id,
            title: "Дежурство: слот пуст",
            body: `Лаптев А. отстранён 03–07.11 — снят с дежурств: ${dates.join(", ")}. Назначьте замену на /duty.`,
            link: "/duty",
            urgency: "info",
          },
        });
      }
    }
  }
  console.log(`duty slots removed (${FROM}..${TO}): ${dates.length ? dates.join(", ") : "none"}; overrides changed: ${changedOverrides}`);

  // 3) void attendance 03.11
  const day = await prisma.attendanceDay.findUnique({ where: { userId_ymd: { userId: user.id, ymd: VOID_DAY } } });
  if (day) {
    await prisma.auditLog.create({
      data: {
        userId: null,
        action: "attendance.void_suspended",
        entity: "attendance",
        entityId: day.id,
        details: JSON.stringify({ actor: "system", ...day }),
      },
    });
    await prisma.attendanceDay.delete({ where: { id: day.id } });
    console.log(`attendance ${VOID_DAY}: VOIDED (inAt=${day.inAt?.toISOString() || "-"} outAt=${day.outAt?.toISOString() || "-"} src=${day.inSource})`);
  } else console.log(`attendance ${VOID_DAY}: none`);
  const flags = await prisma.attendanceFlag.updateMany({
    where: { userId: user.id, ymd: { gte: FROM, lte: TO }, resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
  console.log(`flags resolved ${FROM}..${TO}: ${flags.count}`);
  const after = await prisma.user.findUnique({ where: { id: user.id }, include: { role: true } });
  console.log(`role after: ${after?.role.code} (${after?.role.name}) · status=${after?.status}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
