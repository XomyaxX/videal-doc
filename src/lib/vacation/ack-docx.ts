import { fmtRu } from "./dates";
import type { AckSheet } from "./ack-data";
import { packDocx, wCell, wRow, wTable, wText } from "./docx-zip";

const COLS = [600, 2400, 1800, 2760, 900, 900];

export async function ackDocx(sheet: AckSheet): Promise<Buffer> {
  const approved = sheet.approvedYmd ? fmtRu(sheet.approvedYmd) : "—";
  const head = [
    wText(sheet.orgName, { bold: true, size: 28, align: "center" }),
    wText(`Лист ознакомления с графиком отпусков на ${sheet.year} год`, { bold: true, size: 28, align: "center" }),
    wText(`№ ${sheet.docNumber} от ${approved}. ${sheet.title}`, { align: "center", after: 200 }),
  ].join("");
  const header = wRow(
    [
      wCell("№", COLS[0], { header: true, align: "center" }),
      wCell("ФИО", COLS[1], { header: true }),
      wCell("Должность", COLS[2], { header: true }),
      wCell("Периоды отпуска", COLS[3], { header: true }),
      wCell("С графиком ознакомлен(а)", COLS[4], { header: true, align: "center" }),
      wCell("Подпись, дата", COLS[5], { header: true, align: "center" }),
    ].join(""),
    true,
  );
  const rows = sheet.rows
    .map((row) =>
      wRow(
        [
          wCell(String(row.n), COLS[0], { align: "center" }),
          wCell(row.name, COLS[1]),
          wCell(row.position || "—", COLS[2]),
          wCell(row.periodsText, COLS[3]),
          wCell("", COLS[4]),
          wCell("", COLS[5]),
        ].join(""),
      ),
    )
    .join("");
  return packDocx(head + wTable(header + rows));
}
