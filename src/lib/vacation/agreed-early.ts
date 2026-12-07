import { rightStartsOn } from "./rules";
import type { PeriodDraft } from "./types";

/**
 * «По соглашению сторон» относится только к частям, которые начинаются раньше права на отпуск
 * (дата приёма + 6 месяцев). Остальным agreedEarly снимается, даже если клиент прислал true.
 */
export function applyConfirmSoft<T extends PeriodDraft>(periods: T[], hireYmd: string | null | undefined): T[] {
  if (!hireYmd) return periods.map((p) => ({ ...p, agreedEarly: false }));
  const right = rightStartsOn(hireYmd);
  return periods.map((p) => ({ ...p, agreedEarly: p.startYmd < right }));
}
