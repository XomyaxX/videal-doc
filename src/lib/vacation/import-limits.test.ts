import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { checkContentLength, checkTextRows, checkXlsxZip, IMPORT_MAX_ROWS, safeCell } from "./import-limits";
import { textFromXlsx } from "./xlsx";

async function smallXlsx(sheets = 1): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (let i = 0; i < sheets; i++) wb.addWorksheet(`L${i}`).addRow(["Иванов Иван", "монтажёр", "01.02.2020", "01.04-14.04"]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test("Content-Length: нет → 411, больше 2 МБ → 413, норма → ok", () => {
  assert.equal(checkContentLength(null).ok, false);
  const big = checkContentLength(String(3 * 1024 * 1024));
  assert.ok(!big.ok && big.status === 413);
  assert.equal(checkContentLength("1000").ok, true);
});

test("строк больше лимита → 413", () => {
  assert.equal(checkTextRows("a\nb\nc").ok, true);
  const r = checkTextRows("x\n".repeat(IMPORT_MAX_ROWS + 5));
  assert.ok(!r.ok && r.status === 413);
});

test("csv ровно 2000 строк: с завершающим переводом строки и без — принимается, 2001 — 413", () => {
  assert.equal(checkTextRows("x\n".repeat(IMPORT_MAX_ROWS)).ok, true);
  assert.equal(checkTextRows("x\r\n".repeat(IMPORT_MAX_ROWS)).ok, true);
  assert.equal(checkTextRows(Array(IMPORT_MAX_ROWS).fill("x").join("\n")).ok, true);
  const over = checkTextRows("x\n".repeat(IMPORT_MAX_ROWS + 1));
  assert.ok(!over.ok && over.status === 413);
  const overNoTail = checkTextRows(Array(IMPORT_MAX_ROWS + 1).fill("x").join("\n"));
  assert.ok(!overNoTail.ok && overNoTail.status === 413);
});

test("xlsx на 2001 строку не обрезается молча, а отклоняется как csv; 2000 — принимается", async () => {
  async function rowsXlsx(n: number): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("L");
    for (let i = 0; i < n; i++) ws.addRow([`Иванов ${i}`, "монтажёр", "01.02.2020", "01.04-14.04"]);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const okText = await textFromXlsx(await rowsXlsx(IMPORT_MAX_ROWS));
  assert.equal(checkTextRows(okText).ok, true);
  const overText = await textFromXlsx(await rowsXlsx(IMPORT_MAX_ROWS + 1));
  const over = checkTextRows(overText);
  assert.ok(!over.ok && over.status === 413 && /2000/.test(over.error));
});

test("xlsx: нормальный проходит, не-zip и 21 лист — отказ", async () => {
  const buf = await smallXlsx();
  assert.equal(checkXlsxZip(buf).ok, true);
  assert.match(await textFromXlsx(buf), /Иванов/);
  assert.equal(checkXlsxZip(Buffer.from("ФИО;должность\n")).ok, false);
  const many = checkXlsxZip(await smallXlsx(21));
  assert.ok(!many.ok && many.status === 413);
});

test("xlsx: заявленный распакованный размер > 30 МБ (zip-бомба) → 413", async () => {
  const buf = await smallXlsx();
  let eocd = buf.length - 22;
  while (buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const cd = buf.readUInt32LE(eocd + 16);
  buf.writeUInt32LE(40 * 1024 * 1024, cd + 24);
  const r = checkXlsxZip(buf);
  assert.ok(!r.ok && r.status === 413);
});

test("экспорт: формулы экранируются", () => {
  for (const s of ["=1+1", "+7", "-2", "@SUM(A1)", "\tx", "\rx"]) assert.equal(safeCell(s), `'${s}`);
  assert.equal(safeCell("Иванов"), "Иванов");
  assert.equal(safeCell(5), 5);
});
