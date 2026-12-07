import type { PermissionCode } from "@/lib/permissions";
import type { VacationStatus, VacationView } from "./types";

const MANAGE: PermissionCode[] = ["docs.manage", "users.manage", "hrdocs.review"];

export function canManageVacations(user: { roleCode: string; permissions: string[] }): boolean {
  if (user.roleCode === "superadmin") return true;
  return MANAGE.some((code) => user.permissions.includes(code));
}

export function employeeMayEditStatus(status: VacationStatus): boolean {
  return status === "draft" || status === "collecting";
}

export const STATUS_LABEL: Record<VacationStatus, string> = {
  draft: "Черновик",
  collecting: "Сбор пожеланий",
  review: "На согласовании",
  approved: "Утверждён",
};

export const STATUS_FLOW: Record<VacationStatus, VacationStatus[]> = {
  draft: ["collecting"],
  collecting: ["draft", "review"],
  review: ["collecting", "approved"],
  approved: ["review"],
};

export function preselectHired(hireYmd: string | null, year: number): boolean {
  return Boolean(hireYmd && hireYmd < `${year}-01-01`);
}

/** Читать график может кадровик/админ или участник графика. Остальным — 403. */
export function canReadSchedule(
  actor: { id: string; roleCode: string; permissions: string[] },
  memberIds: readonly string[],
): boolean {
  return canManageVacations(actor) || memberIds.includes(actor.id);
}

/**
 * Вид графика для рядового участника: свои данные полностью; у коллег — только ФИО, должность,
 * подразделение и полоски (нужны для ленты и лимита одновременных отпусков).
 * Табельные номера, даты приёма, учтённые дни коллег и журнал изменений скрыты.
 */
export function redactViewForMember(view: VacationView, actorId: string): VacationView {
  return {
    ...view,
    people: view.people.map((p) =>
      p.userId === actorId ? p : { ...p, personnelNumber: "", hireYmd: null, priorUsed: undefined, status: undefined, deletedAt: undefined },
    ),
    changes: [],
  };
}

export type ScheduleDeleteCheck = { ok: true } | { ok: false; needsTitle: true; message: string };

/**
 * Удаление графика (мягкое, с копией частей в журнале). Черновик, сбор пожеланий и согласование — сразу после
 * подтверждения в окне. Утверждённый — только если введено точное название графика (второе подтверждение).
 */
export function scheduleDeleteCheck(status: VacationStatus, title: string, confirmTitle: unknown): ScheduleDeleteCheck {
  if (status !== "approved") return { ok: true };
  const typed = typeof confirmTitle === "string" ? confirmTitle.trim() : "";
  if (typed && typed === title.trim()) return { ok: true };
  return { ok: false, needsTitle: true, message: `График утверждён. Чтобы удалить, введите точное название: «${title}»` };
}

export const SCHEDULE_TITLE_MAX = 200;
