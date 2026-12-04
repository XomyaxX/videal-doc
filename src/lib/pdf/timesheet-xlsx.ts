import ExcelJS from "exceljs";
import { fmtMinutes, isRestDay, LEAVE_LEGEND, weekdayShort, type TimesheetRow } from "@/lib/timesheet-export";

const FILL = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const GREY = FILL("FFE5E7EB");
const LEAVE = FILL("FFDBEAFE");
const HOLIDAY = FILL("FFFDE8E8");
const NONE = FILL("FFFEE2E2");
const FORGOT = FILL("FFFEF3C7");
const OPEN = FILL("FFF3F4F6");
const thin: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFBFBFBF" } },
  left: { style: "thin", color: { argb: "FFBFBFBF" } },
  bottom: { style: "thin", color: { argb: "FFBFBFBF" } },
  right: { style: "thin", color: { argb: "FFBFBFBF" } },
};

export async function renderTimesheetXlsx(opts: { month: string; scope: string; days: string[]; rows: TimesheetRow[] }): Promise<Buffer> {
  const { month, scope, days, rows } = opts;
  const [yy, mm] = month.split("-");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Видеал.Док";
  const ws = wb.addWorksheet(`Табель ${mm}.${yy}`, {
    views: [{ state: "frozen", xSplit: 3, ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const nCols = 3 + days.length + 1;
  const totalCol = nCols;

  ws.mergeCells(1, 1, 1, nCols);
  ws.getCell(1, 1).value = `Табель учёта рабочего времени за ${mm}.${yy} — ${scope}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, nCols);
  ws.getCell(2, 1).value = "Время — Омск (UTC+6), приход и уход";
  ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF6B7280" } };

  const h1 = ws.getRow(3);
  const h2 = ws.getRow(4);
  const heads = ["№", "Отдел", "ФИО"];
  heads.forEach((t, i) => {
    ws.mergeCells(3, i + 1, 4, i + 1);
    h1.getCell(i + 1).value = t;
  });
  days.forEach((d, i) => {
    const c = 4 + i;
    h1.getCell(c).value = Number(d.slice(8));
    h2.getCell(c).value = weekdayShort(d);
    if (isRestDay(d)) {
      h1.getCell(c).fill = GREY;
      h2.getCell(c).fill = GREY;
    }
  });
  ws.mergeCells(3, totalCol, 4, totalCol);
  h1.getCell(totalCol).value = "Итого часов";
  for (const r of [h1, h2]) {
    for (let c = 1; c <= nCols; c++) {
      const cell = r.getCell(c);
      cell.font = { bold: true, size: 9 };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = thin;
    }
  }

  let rowNo = 5;
  let prevDept = "";
  rows.forEach((r, idx) => {
    if (r.dept !== prevDept) {
      ws.mergeCells(rowNo, 1, rowNo, nCols);
      const sc = ws.getCell(rowNo, 1);
      sc.value = r.dept;
      sc.font = { bold: true };
      sc.fill = FILL("FFEFF6FF");
      prevDept = r.dept;
      rowNo++;
    }
    const row = ws.getRow(rowNo);
    row.getCell(1).value = idx + 1;
    row.getCell(2).value = r.dept;
    row.getCell(3).value = r.name;
    days.forEach((d, i) => {
      const cell = row.getCell(4 + i);
      const v = r.cells[d];
      cell.value = v?.text ?? "";
      const rest = isRestDay(d);
      if (v?.kind === "holiday") cell.fill = HOLIDAY;
      else if (v?.kind === "leave") cell.fill = LEAVE;
      else if (v?.kind === "none") cell.fill = NONE;
      else if (v?.kind === "forgot") cell.fill = FORGOT;
      else if (v?.kind === "open") cell.fill = OPEN;
      else if (rest) cell.fill = GREY;
    });
    const t = row.getCell(totalCol);
    t.value = `${fmtMinutes(r.minutes)} (смен: ${r.daysFull})`;
    t.font = { bold: true, size: 9 };
    for (let c = 1; c <= nCols; c++) {
      const cell = row.getCell(c);
      cell.border = thin;
      if (c > 3) cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      if (c > 3 && c < totalCol) cell.font = { size: 8 };
    }
    rowNo++;
  });

  ws.getColumn(1).width = 4;
  ws.getColumn(2).width = 16;
  ws.getColumn(3).width = 28;
  for (let i = 0; i < days.length; i++) ws.getColumn(4 + i).width = 11;
  ws.getColumn(totalCol).width = 20;

  rowNo += 1;
  const legend: [string, ExcelJS.Fill | null, string][] = [
    ["Обозначения", null, ""],
    ["ЧЧ:ММ–ЧЧ:ММ", null, "приход–уход (Омск), входит в итог"],
    ["ЧЧ:ММ–", OPEN, "нет отметки ухода — в итог не входит"],
    ["… забыл", FORGOT, "уход проставлен по «забыл отметить», входит в итог до зафиксированного времени"],
    ["нет", NONE, "рабочий день без отметки"],
    ["—", GREY, "выходной / праздник"],
    ...LEAVE_LEGEND.map(([k, v]) => [k, LEAVE, v] as [string, ExcelJS.Fill, string]),
  ];
  for (const [k, fill, v] of legend) {
    const a = ws.getCell(rowNo, 3);
    a.value = k;
    if (!v) a.font = { bold: true };
    if (fill) a.fill = fill;
    ws.mergeCells(rowNo, 4, rowNo, Math.min(nCols, 20));
    ws.getCell(rowNo, 4).value = v;
    rowNo++;
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
