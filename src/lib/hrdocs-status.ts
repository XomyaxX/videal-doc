import type { PrismaClient } from "@prisma/client";
import {
  HR_DECIDABLE_STATUSES,
  HR_REVOCABLE_STATUSES,
  HR_SUBMITTABLE_STATUSES,
  HR_REVOCABLE_AFTER_ACCEPT_TYPES,
  HR_WITHDRAWN,
  HR_WITHDRAW_STARTED_ERROR,
  hrStatusUpdateConflict,
  hrWithdrawFromStatuses,
  isAcceptedLeaveNotStarted,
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

function ruShortDate(iso: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

function leavePeriodLabel(payloadJson: string | null | undefined): string {
  try {
    const p = JSON.parse(payloadJson || "{}") as Record<string, string>;
    const a = ruShortDate(p.from);
    const b = ruShortDate(p.to) || a;
    if (!a) return "";
    return a === b ? a : `${a}–${b}`;
  } catch {
    return "";
  }
}

/**
 * Отзыв заявления автором.
 * - review — как раньше;
 * - accepted — только отпуск (HR_REVOCABLE_AFTER_ACCEPT_TYPES) до начала периода; руководителю уходит
 *   внутреннее уведомление, табель пересчитывать не нужно: он собирается из status="accepted" при каждом чтении.
 * Условный updateMany идёт по наблюдаемому статусу — гонка с accept/повторным отзывом даёт 409 без уведомления.
 */
export async function withdrawHrRequest(
  db: StatusClient,
  row: {
    id: string;
    managerId: string;
    number: string;
    title: string;
    status?: string;
    type?: string;
    payloadJson?: string | null;
  },
  notify: HrNotifyFn,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
  const legacy = row.status === undefined;
  const from = legacy
    ? HR_REVOCABLE_STATUSES
    : hrWithdrawFromStatuses({ type: row.type || "", status: row.status!, payloadJson: row.payloadJson }, now);
  const wasAccepted = !legacy && row.status === "accepted";
  const count = from.length
    ? await tryHrStatusUpdate(db, { id: row.id, from, data: { status: HR_WITHDRAWN } })
    : 0;
  if (count === 0) {
    const startedLeave =
      wasAccepted && from.length === 0 && (HR_REVOCABLE_AFTER_ACCEPT_TYPES as readonly string[]).includes(row.type || "");
    return {
      ok: false,
      status: 409,
      error: startedLeave ? HR_WITHDRAW_STARTED_ERROR : hrStatusUpdateConflict("withdraw"),
    };
  }
  if (wasAccepted) {
    const period = leavePeriodLabel(row.payloadJson);
    await notify({
      userId: row.managerId,
      title: "Согласованный отпуск отозван",
      body: `${row.number} · ${row.title}${period ? ` (${period})` : ""}: автор отозвал заявление до начала отпуска, табель пересчитан`,
      link: `/statements/${row.id}`,
      urgency: "normal",
    });
    return { ok: true };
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
