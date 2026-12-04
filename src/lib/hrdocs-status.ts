import type { PrismaClient } from "@prisma/client";
import {
  HR_DECIDABLE_STATUSES,
  HR_REVOCABLE_STATUSES,
  HR_SUBMITTABLE_STATUSES,
  HR_WITHDRAWN,
  hrStatusUpdateConflict,
} from "./hrdocs";

type StatusClient = Pick<PrismaClient, "hrRequest">;

export type HrNotifyFn = (opts: {
  userId: string;
  title: string;
  body: string;
  link: string;
  urgency: "normal" | "urgent";
}) => Promise<unknown> | unknown;

/** Условный update: меняет статус только если он всё ещё в списке допустимых. 0 — гонка или устаревший статус. */
export async function tryHrStatusUpdate(
  db: StatusClient,
  args: {
    id: string;
    from: readonly string[];
    data: { status: string; managerNote?: string };
  },
): Promise<number> {
  const result = await db.hrRequest.updateMany({
    where: { id: args.id, status: { in: [...args.from] } },
    data: args.data,
  });
  return result.count;
}

export async function withdrawHrRequest(
  db: StatusClient,
  row: { id: string; managerId: string; number: string; title: string },
  notify: HrNotifyFn,
): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
  const count = await tryHrStatusUpdate(db, {
    id: row.id,
    from: HR_REVOCABLE_STATUSES,
    data: { status: HR_WITHDRAWN },
  });
  if (count === 0) {
    return { ok: false, status: 409, error: hrStatusUpdateConflict("withdraw") };
  }
  await notify({
    userId: row.managerId,
    title: "Заявление отозвано",
    body: `${row.number} · ${row.title}`,
    link: `/statements/${row.id}`,
    urgency: "normal",
  });
  return { ok: true };
}

export async function decideHrRequest(
  db: StatusClient,
  row: {
    id: string;
    authorId: string;
    number: string;
    action: "accept" | "reject" | "rework";
    note: string;
  },
  notify: HrNotifyFn,
): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
  const next = row.action === "accept" ? "accepted" : row.action === "reject" ? "rejected" : "rework";
  const count = await tryHrStatusUpdate(db, {
    id: row.id,
    from: HR_DECIDABLE_STATUSES,
    data: { status: next, managerNote: row.note },
  });
  if (count === 0) {
    return { ok: false, status: 409, error: hrStatusUpdateConflict("decide") };
  }
  await notify({
    userId: row.authorId,
    title:
      next === "accepted" ? "Заявление согласовано" : next === "rejected" ? "Заявление отклонено" : "Заявление вернули",
    body: next === "accepted" ? `${row.number}: распечатайте, подпишите и передайте руководителю` : row.note || row.number,
    link: `/statements/${row.id}`,
    urgency: next === "rejected" || next === "rework" ? "urgent" : "normal",
  });
  return { ok: true };
}

export { HR_DECIDABLE_STATUSES, HR_REVOCABLE_STATUSES, HR_SUBMITTABLE_STATUSES };
