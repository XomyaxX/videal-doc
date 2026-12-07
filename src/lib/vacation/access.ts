import type { PermissionCode } from "@/lib/permissions";
import type { VacationStatus } from "./types";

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
