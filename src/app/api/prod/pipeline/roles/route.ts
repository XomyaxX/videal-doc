import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { userCan } from "@/lib/types";
import { auditRequestIp } from "@/lib/audit";
import { loadPipeRoles } from "@/lib/pipe-roles-server";
import { runRoleAction } from "@/lib/pipe-roles-actions";
import { fmtRoleQty } from "@/lib/pipe-roles";
import { salaryExportCsv, salaryExportXlsx, loadSalaryExport } from "@/lib/pipe-roles-export";
import { isMonthKey } from "@/lib/pipe-month";

function bad(msg: string, status = 400) {
  return NextResponse.json({ error: msg }, { status });
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) return bad("Нет права", 403);
  const sp = req.nextUrl.searchParams;
  const dept = sp.get("dept") || "maksarg";
  const data = await loadPipeRoles(session.user, dept, sp.get("date"));
  if (!data) return bad("Нет доступа к отделу", 403);
  const kind = sp.get("export");
  if (kind === "salary-csv" || kind === "salary-xlsx") {
    const month = sp.get("month") || data.month;
    if (!isMonthKey(month)) return bad("Неверный месяц");
    const res = await loadSalaryExport(session.user, dept, month);
    if (!res.ok) return bad(res.error, res.status);
    const name = `salary-${res.data.dept}-${res.data.month}`;
    if (kind === "salary-csv") {
      return new NextResponse(salaryExportCsv(res.data), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
      });
    }
    return new NextResponse(new Uint8Array(await salaryExportXlsx(res.data)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      },
    });
  }
  if (kind === "csv" || kind === "xlsx") {
    // экран «как есть» (без подтверждений и периодов); для зарплат — export=salary-csv|salary-xlsx
    if (!data.fullView) return bad("Выгрузка доступна лиду отдела и администратору", 403);
    const lines = [
      ["Роль", "Сотрудник", "План", "Факт подтверждённый", "Не подтверждено", "%", "Примечание"],
      ...data.groups.flatMap((g) =>
        g.rows.map((r) => [g.label, r.name, r.planLabel, r.factLabel, r.factPending > 0 ? fmtRoleQty(r.role, r.factPending) : "", r.pct === null ? "—" : `${r.pct}%`, r.note || r.awayLabel || ""]),
      ),
    ];
    if (kind === "csv") {
      const csv = lines.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
      return new NextResponse("\uFEFF" + csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="plan-${data.dept}-${data.month}.csv"`,
        },
      });
    }
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("План");
    lines.forEach((row) => ws.addRow(row));
    ws.getRow(1).font = { bold: true };
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="plan-${data.dept}-${data.month}.xlsx"`,
      },
    });
  }
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) return bad("Нет права", 403);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await runRoleAction(session.user, body, auditRequestIp(req));
  return NextResponse.json(r.json, { status: r.status });
}
