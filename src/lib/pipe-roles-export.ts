/**
 * Итог месяца по сотрудникам для зарплат: CSV (UTF-8 BOM, «;» для Excel) и xlsx (ExcelJS, уже в проекте).
 * Права — как у полного плана месяца: лид/планировщик отдела, руководство пайплайна, админ (rolePlanFullView). Сотруднику — 403.
 * Для закрытого месяца план берётся из снимка закрытия; факт считается подтверждённым (неподтверждённое — отдельной колонкой).
 */
import { prisma } from "./prisma";
import { shortName } from "./names";
import { planActor, resolveDept } from "./pipe-day-server";
import { fmtRoleQty, monthEnd, monthStart, type RolePlanPayload, type PipeRole, ROLE_UNIT } from "./pipe-roles";
import { loadPipeRoles, rolePlanFullView } from "./pipe-roles-server";
import type { SessionUser } from "./types";

export type SalaryRow = {
  employee: string;
  role: PipeRole;
  roleLabel: string;
  slot: string;
  periodFrom: string;
  periodTo: string;
  unit: "сек" | "шт";
  plan: number;
  planText: string;
  factConfirmed: number;
  factPending: number;
  factText: string;
  /** Подтверждённый факт к плану, %; пусто, если плана нет. */
  pct: number | null;
  confirmedBy: string;
  confirmedAt: string;
  monthStatus: "закрыт" | "открыт";
  note: string;
};

export type SalaryTotals = { role: PipeRole; roleLabel: string; unit: "сек" | "шт"; plan: number; factConfirmed: number; factPending: number; pct: number | null };

export type SalaryExport = {
  dept: string;
  month: string;
  monthStatus: "закрыт" | "открыт";
  rows: SalaryRow[];
  totals: SalaryTotals[];
};

export type ConfirmInfo = { assignId: string; confirmedById: string | null; confirmedAt: Date | null };

const omsk = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Omsk", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function fmtOmsk(d: Date): string {
  return omsk.format(d).replace("T", " ");
}

/** Чистая сборка строк из плана месяца и сведений о подтверждении. Не назначенные слоты и «ожидает CRM» в выгрузку не идут. */
export function buildSalaryExport(payload: RolePlanPayload, confirms: ConfirmInfo[], whoName: (id: string) => string): SalaryExport {
  const monthStatus = payload.locked ? "закрыт" : "открыт";
  const first = monthStart(payload.month);
  const last = monthEnd(payload.month);
  const byAssign = new Map<string, ConfirmInfo[]>();
  for (const c of confirms) {
    if (!c.confirmedById || !c.confirmedAt) continue;
    byAssign.set(c.assignId, [...(byAssign.get(c.assignId) || []), c]);
  }
  const rows: SalaryRow[] = [];
  for (const g of payload.groups) {
    for (const r of g.rows) {
      if (r.unassigned || r.pendingCrm) continue;
      const cs = byAssign.get(r.assignId) || [];
      const who = [...new Set(cs.map((c) => whoName(c.confirmedById as string)))].sort((a, b) => a.localeCompare(b, "ru")).join(", ");
      const when = cs.length ? fmtOmsk(new Date(Math.max(...cs.map((c) => (c.confirmedAt as Date).getTime())))) : "";
      const unit = ROLE_UNIT[r.role] === "pictures" ? "шт" : "сек";
      const confirmed = r.factConfirmed;
      const pending = r.factPending;
      const sharedPool = r.role === "director" && payload.directorMode === "shared" && payload.directorPool !== "split";
      rows.push({
        employee: r.name,
        role: r.role,
        roleLabel: g.label,
        slot: r.slotKey ? (payload.nameSlots.find((s) => s.key === r.slotKey)?.label || r.slotKey) : "",
        periodFrom: r.startsOn > first ? r.startsOn : first,
        periodTo: r.endsOn && r.endsOn < last ? r.endsOn : last,
        unit,
        plan: r.plan,
        planText: fmtRoleQty(r.role, r.plan),
        factConfirmed: confirmed,
        factPending: pending,
        factText: fmtRoleQty(r.role, confirmed),
        pct: r.pct, // как на экране: % от подтверждённого факта
        confirmedBy: who,
        confirmedAt: when,
        monthStatus,
        note: sharedPool ? "общий пул: план одинаков у всех режиссёров, в итог идёт один раз" : "",
      });
    }
  }
  const totals: SalaryTotals[] = payload.groups.map((g) => {
    const rs = rows.filter((x) => x.role === g.role);
    const factConfirmed = rs.reduce((s, x) => s + x.factConfirmed, 0);
    const factPending = rs.reduce((s, x) => s + x.factPending, 0);
    // план и % роли — как в шапке плана на экране (общий пул режиссёров считается один раз)
    return { role: g.role, roleLabel: g.label, unit: ROLE_UNIT[g.role] === "pictures" ? "шт" : "сек", plan: g.plan, factConfirmed, factPending, pct: g.pct };
  });
  return { dept: payload.dept, month: payload.month, monthStatus, rows, totals };
}

const HEADERS = ["Сотрудник", "Роль", "Слот", "Период с", "Период по", "Ед.", "План", "План (текст)", "Факт подтверждённый", "Факт не подтверждён", "Факт (текст)", "%", "Кто подтвердил", "Когда подтверждено (Омск)", "Статус месяца", "Примечание"];

function rowCells(r: SalaryRow): (string | number)[] {
  return [r.employee, r.roleLabel, r.slot, r.periodFrom, r.periodTo, r.unit, r.plan, r.planText, r.factConfirmed, r.factPending, r.factText, r.pct === null ? "" : r.pct, r.confirmedBy, r.confirmedAt, r.monthStatus, r.note];
}

function csvCell(v: string | number): string {
  let t = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; // защита от формул Excel
  return `"${t.replace(/"/g, '""')}"`;
}

/** CSV для Excel: UTF-8 с BOM, разделитель «;», строки через CRLF. */
export function salaryExportCsv(data: SalaryExport): string {
  const lines = [HEADERS, ...data.rows.map(rowCells)].map((row) => row.map(csvCell).join(";"));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export async function salaryExportXlsx(data: SalaryExport): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Итог месяца");
  ws.addRow(HEADERS);
  for (const r of data.rows) ws.addRow(rowCells(r));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.columns.forEach((c, i) => { c.width = [30, 20, 18, 12, 12, 6, 10, 14, 14, 14, 14, 6, 26, 22, 14, 40][i] || 12; });
  const tw = wb.addWorksheet("Итоги по ролям");
  tw.addRow(["Роль", "Ед.", "План", "Факт подтверждённый", "Факт не подтверждён", "%", "Месяц", "Статус месяца"]);
  for (const t of data.totals) tw.addRow([t.roleLabel, t.unit, t.plan, t.factConfirmed, t.factPending, t.pct === null ? "" : t.pct, data.month, data.monthStatus]);
  tw.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type SalaryLoad = { ok: true; data: SalaryExport } | { ok: false; status: number; error: string };

/** Загрузка с проверкой прав: только planner отдела / админ / суперадмин (как правка и закрытие месяца). */
export async function loadSalaryExport(user: SessionUser, rawDept: string | null | undefined, month: string): Promise<SalaryLoad> {
  const actor = await planActor(user);
  const dept = resolveDept(user, actor, rawDept);
  if (!dept) return { ok: false, status: 403, error: "Нет доступа к отделу" };
  if (!rolePlanFullView(user, actor, dept)) return { ok: false, status: 403, error: "Итог месяца для зарплат доступен лиду отдела и администратору" };
  const payload = await loadPipeRoles(user, dept, `${month}-01`);
  if (!payload) return { ok: false, status: 403, error: "Нет доступа к отделу" };
  const facts = await prisma.pipeRoleFact.findMany({
    where: { dept, ymd: { gte: monthStart(month), lte: monthEnd(month) }, status: "confirmed" },
    select: { assignId: true, confirmedById: true, confirmedAt: true },
  });
  const ids = [...new Set(facts.map((f) => f.confirmedById).filter(Boolean) as string[])];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, lastName: true, firstName: true, middleName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, shortName(u)]));
  return { ok: true, data: buildSalaryExport(payload, facts, (id) => names.get(id) || "—") };
}
