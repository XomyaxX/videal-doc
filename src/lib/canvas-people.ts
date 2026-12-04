/**
 * Кандидаты в участники и @упоминания (SCHEMA v1.2 §3.3, бриф sharing п.3): только активные сотрудники
 * (deletedAt = null, status ≠ 'dismissed' — isAssignableEmployee). Отдаём id, ФИО, должность, отдел, аватар.
 * Телефонов, email, табельных и прочих ПДн нет.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { fullName, initials } from "./names";
import { isAssignableEmployee } from "./work-board-graph";

export type CanvasPerson = {
  id: string;
  name: string;
  initials: string;
  position: string;
  department: string;
  avatar: string | null;
};

export const personSelect = {
  id: true,
  lastName: true,
  firstName: true,
  middleName: true,
  photoFileId: true,
  status: true,
  deletedAt: true,
  position: { select: { name: true } },
  department: { select: { name: true } },
} satisfies Prisma.UserSelect;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

export function toPerson(u: PersonRow): CanvasPerson {
  return {
    id: u.id,
    name: fullName(u),
    initials: initials(u),
    position: u.position?.name ?? "",
    department: u.department?.name ?? "",
    avatar: u.photoFileId ? `/api/files/${u.photoFileId}` : null,
  };
}

export async function searchCanvasPeople(q: string, take = 20): Promise<CanvasPerson[]> {
  const words = q.trim().slice(0, 60).split(/\s+/).filter(Boolean).slice(0, 3);
  const rows = await prisma.user.findMany({
    where: {
      deletedAt: null,
      status: { not: "dismissed" },
      AND: words.map((w) => ({ OR: [{ lastName: { contains: w } }, { firstName: { contains: w } }, { middleName: { contains: w } }] })),
    },
    select: personSelect,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: Math.min(50, take),
  });
  return rows.filter(isAssignableEmployee).map(toPerson);
}

/** Активные сотрудники по id (для участников и упоминаний); уволенные/удалённые отбрасываются. */
export async function activePeopleByIds(ids: string[]): Promise<Map<string, CanvasPerson>> {
  const uniq = [...new Set(ids)].slice(0, 100);
  if (!uniq.length) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: uniq } }, select: personSelect });
  return new Map(rows.filter(isAssignableEmployee).map((r) => [r.id, toPerson(r)]));
}
