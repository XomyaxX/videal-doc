import { fullName } from "@/lib/names";
import { sendMail, siteUrl } from "@/lib/mail";
import { notify } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { holidaysForYear } from "./holidays-for";
import { deliverVacationTransition, type VacationMailKind, type VacationMailMember } from "./notify-mail";

export async function sendVacationTransitionMails(opts: { scheduleId: string; year: number; kind: VacationMailKind }) {
  const [members, periods, holidays] = await Promise.all([
    prisma.vacationMember.findMany({
      where: { scheduleId: opts.scheduleId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            lastName: true,
            firstName: true,
            middleName: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    }),
    prisma.vacationPeriod.findMany({ where: { scheduleId: opts.scheduleId }, orderBy: { startYmd: "asc" } }),
    holidaysForYear(opts.year),
  ]);
  const packed: VacationMailMember[] = members.map((m) => ({
    userId: m.userId,
    email: m.user.email || "",
    name: fullName(m.user),
    status: m.user.status,
    deletedAt: m.user.deletedAt,
    periods: periods
      .filter((p) => p.userId === m.userId)
      .map((p) => ({ userId: p.userId, startYmd: p.startYmd, endYmd: p.endYmd })),
  }));
  return deliverVacationTransition(
    { kind: opts.kind, year: opts.year, scheduleId: opts.scheduleId, holidays, members: packed },
    { notify, sendMail, siteUrl },
  );
}
