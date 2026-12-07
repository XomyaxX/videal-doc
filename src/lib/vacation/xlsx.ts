import ExcelJS from "exceljs";
import { fmtRu, MONTH_NOM } from "./dates";
import { measurePeriod } from "./rules";
import type { VacationView } from "./types";
import { IMPORT_MAX_ROWS, safeCell } from "./import-limits";

function addSafeRow(ws: ExcelJS.Worksheet, values: unknown[]) {
  return ws.addRow(values.map(safeCell));
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${String(value.getDate()).padStart(2, "0")}.${String(value.getMonth() + 1).padStart(2, "0")}.${value.getFullYear()}`;
  }
  if (typeof value === "object") {
    if ("text" in value && value.text) return String(value.text);
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
  }
  return String(value);
}

export async function textFromXlsx(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) return "";
  const lines: string[] = [];
  ws.eachRow((row) => {
    // Не обрезаем молча: строка сверх лимита остаётся, и checkTextRows отклоняет файл («Больше 2000 строк»), как csv.
    if (lines.length > IMPORT_MAX_ROWS) return;
    const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellText);
    const line = values.join(";").replace(/;+$/g, "");
    if (line.trim()) lines.push(line);
  });
  return lines.join("\n");
}

export async function vacationWorkbook(view: VacationView, orgName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Видеал.Док";
  const ws = wb.addWorksheet("Т-7");
  ws.mergeCells("A1:H1");
  ws.getCell("A1").value = "Унифицированная форма № Т-7";
  ws.getCell("A1").alignment = { horizontal: "right" };
  ws.mergeCells("A2:H2");
  ws.getCell("A2").value = safeCell(orgName || "ООО «Видеаль Медиа»");
  ws.getCell("A2").font = { bold: true, size: 14 };
  ws.mergeCells("A3:H3");
  ws.getCell("A3").value = "ГРАФИК ОТПУСКОВ";
  ws.getCell("A3").font = { bold: true, size: 16 };
  ws.mergeCells("A4:H4");
  ws.getCell("A4").value = `на ${view.year} год · утвердить не позднее ${fmtRu(view.approvalDeadline)} (ст. 123 ТК РФ)`;
  ws.addRow([]);
  const header = ws.addRow(["Подразделение", "Должность", "Фамилия, имя, отчество", "Табельный номер", "Календарных дней", "Дата начала", "Дата окончания", "Примечание"]);
  header.font = { bold: true };
  header.alignment = { wrapText: true };
  for (const person of view.people) {
    const parts = view.periods.filter((p) => p.userId === person.userId);
    if (!parts.length) {
      addSafeRow(ws, [person.department, person.position, person.name, person.personnelNumber, 0, "", "", person.hireYmd ? `приём ${fmtRu(person.hireYmd)}` : "нет даты приёма"]);
      continue;
    }
    for (const part of parts) {
      const measured = measurePeriod(part.startYmd, part.endYmd, view.holidays);
      const note = [
        part.agreedEarly ? "по соглашению сторон (ст. 122)" : "",
        measured.holidayDays ? `праздники +${measured.holidayDays}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      addSafeRow(ws, [person.department, person.position, person.name, person.personnelNumber, measured.vacationDays, fmtRu(part.startYmd), fmtRu(part.endYmd), note]);
    }
  }
  ws.columns = [{ width: 24 }, { width: 28 }, { width: 32 }, { width: 16 }, { width: 18 }, { width: 16 }, { width: 18 }, { width: 36 }];
  ws.views = [{ state: "frozen", ySplit: 6 }];

  const ribbon = wb.addWorksheet("Лента");
  ribbon.addRow(["Сотрудник", ...MONTH_NOM.map((m, i) => `${m} ${i === 0 ? view.year : ""}`.trim())]);
  ribbon.getRow(1).font = { bold: true };
  for (const person of view.people) {
    const cells = MONTH_NOM.map((_, index) => {
      const month = String(index + 1).padStart(2, "0");
      const prefix = `${view.year}-${month}`;
      const nextPrefix = index === 11 ? `${view.year + 1}-01` : "";
      return view.periods
        .filter((p) => p.userId === person.userId && (p.startYmd.startsWith(prefix) || (nextPrefix && p.endYmd.startsWith(nextPrefix) && p.startYmd.startsWith(`${view.year}-12`))))
        .map((p) => `${fmtRu(p.startYmd).slice(0, 5)}–${fmtRu(p.endYmd).slice(0, 5)}`)
        .join(", ");
    });
    addSafeRow(ribbon, [person.name, ...cells]);
  }
  ribbon.getColumn(1).width = 32;
  for (let i = 2; i <= 13; i++) ribbon.getColumn(i).width = 18;
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
