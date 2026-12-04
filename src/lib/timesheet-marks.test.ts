import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTimesheetXlsx } from "./pdf/timesheet-xlsx";
import type { TimesheetRow } from "./timesheet-export";

function rows(): TimesheetRow[] {
  return [
    {
      id: "u1",
      name: "Тестов Александр",
      dept: "Программирование",
      minutes: 540,
      daysFull: 1,
      cells: {
        "2026-11-09": { text: "09:02–18:05", kind: "time" },
        "2026-11-10": { text: "09:15–18:10", kind: "time" },
        "2026-11-11": { text: "09:00–18:00 забыл", kind: "forgot" },
        "2026-11-12": { text: "09:03–", kind: "open" },
      },
    },
  ];
}

async function sheetText() {
  const buf = await renderTimesheetXlsx({
    month: "2026-11",
    scope: "все отделы",
    days: ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12"],
    rows: rows(),
  });
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const texts: string[] = [];
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.value != null) texts.push(String(cell.value));
    });
  });
  return texts;
}

test("xlsx табеля: в ячейках и легенде нет пометок QR и правка", async () => {
  const texts = await sheetText();
  const blob = texts.join("\n");
  assert.match(blob, /09:02–18:05/);
  assert.match(blob, /09:00–18:00 забыл/);
  assert.match(blob, /приход–уход \(Омск\), входит в итог/);
  assert.match(blob, /рабочий день без отметки/);
  assert.match(blob, /Время — Омск \(UTC\+6\), приход и уход/);
  assert.doesNotMatch(blob, /QR/);
  assert.doesNotMatch(blob, /правка/i);
});
