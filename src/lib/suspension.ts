import { prisma } from "./prisma";
import { officeYmd } from "./dates";

export type ActiveSuspension = {
  id: string;
  userId: string;
  fromYmd: string;
  toYmd: string;
  reason: string;
  createdById: string;
  readOnly: boolean;
};

export const SUSPENDED_RO_ERROR = "Вы отстранены, доступен только просмотр";

export function fmtYmdRu(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${d}.${m}.${y}`;
}

export function suspendedMarkError(s: { toYmd: string }) {
  return `Вы отстранены от работы до ${fmtYmdRu(s.toYmd)} включительно. Отметка прихода недоступна.`;
}

export async function activeSuspension(userId: string, ymd = officeYmd()): Promise<ActiveSuspension | null> {
  if (!userId) return null;
  try {
    const row = await prisma.userSuspension.findFirst({
      where: { userId, liftedAt: null, fromYmd: { lte: ymd }, toYmd: { gte: ymd } },
      orderBy: { createdAt: "desc" },
    });
    return row
      ? {
          id: row.id,
          userId: row.userId,
          fromYmd: row.fromYmd,
          toYmd: row.toYmd,
          reason: row.reason,
          createdById: row.createdById,
          readOnly: row.readOnly,
        }
      : null;
  } catch {
    return null;
  }
}

export async function suspendedUserIds(ymd = officeYmd()): Promise<Set<string>> {
  try {
    const rows = await prisma.userSuspension.findMany({
      where: { liftedAt: null, fromYmd: { lte: ymd }, toYmd: { gte: ymd } },
      select: { userId: true },
    });
    return new Set(rows.map((r) => r.userId));
  } catch {
    return new Set();
  }
}

/** All non-lifted suspensions touching [from..to], for timesheet / duty lists. */
export async function suspensionsInRange(from: string, to: string, userIds?: string[]) {
  try {
    return await prisma.userSuspension.findMany({
      where: {
        liftedAt: null,
        fromYmd: { lte: to },
        toYmd: { gte: from },
        ...(userIds ? { userId: { in: userIds } } : {}),
      },
      select: { userId: true, fromYmd: true, toYmd: true },
    });
  } catch {
    return [];
  }
}

export function suspendedOn(list: { userId: string; fromYmd: string; toYmd: string }[], userId: string, ymd: string) {
  return list.some((s) => s.userId === userId && s.fromYmd <= ymd && ymd <= s.toYmd);
}

export const SUSPENDED_SHORT = "отстр.";
