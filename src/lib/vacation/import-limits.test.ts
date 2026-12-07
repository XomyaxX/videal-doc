import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { checkContentLength, checkTextRows, checkXlsxZip, IMPORT_MAX_ROWS, safeCell } from "./import-limits";
import { dayToPx, dayWidthFor, movedPeriod, pxToDay, resizedPeriod, snapDays, spanPx, visibleDays } from "./gestures";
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

/* Лента: пиксели ↔ дни при дробной ширине дня (масштаб «Год» / «Квартал» / «Месяц»). */
const TIMELINE_2027 = 396; // 01.01.2027–31.01.2028

test("лента: ширина дня от контейнера, «Год» помещается без прокрутки", () => {
  assert.equal(visibleDays("year", TIMELINE_2027), 396);
  assert.equal(visibleDays("quarter", TIMELINE_2027), 92);
  assert.equal(visibleDays("month", TIMELINE_2027), 31);
  assert.equal(dayWidthFor(0, TIMELINE_2027, "year", 22), 22);
  for (let avail = 600; avail <= 1800; avail += 7) {
    const w = dayWidthFor(avail, TIMELINE_2027, "year", 22);
    assert.ok(w > 0 && TIMELINE_2027 * w <= avail - 0.999, `year ${avail}`);
    assert.ok(92 * dayWidthFor(avail, TIMELINE_2027, "quarter", 22) <= avail, `quarter ${avail}`);
    assert.ok(31 * dayWidthFor(avail, TIMELINE_2027, "month", 22) <= avail, `month ${avail}`);
  }
});

test("лента: px → день и день → px сходятся на дробной ширине дня", () => {
  for (const w of [22, 2.3966, 2.7, 10.31, 30.6, 0.1 * 3]) {
    for (let i = 0; i < TIMELINE_2027; i++) {
      const x = dayToPx(i, w);
      assert.equal(pxToDay(x, w, TIMELINE_2027), i, `w=${w} i=${i} левый край`);
      assert.equal(pxToDay(x + w * 0.5, w, TIMELINE_2027), i, `w=${w} i=${i} середина`);
      assert.equal(pxToDay(x + w * 0.999, w, TIMELINE_2027), i, `w=${w} i=${i} правый край`);
    }
    assert.equal(pxToDay(-5, w, TIMELINE_2027), 0);
    assert.equal(pxToDay(1e6, w, TIMELINE_2027), TIMELINE_2027 - 1);
  }
  assert.equal(pxToDay(10, 0, TIMELINE_2027), 0);
});

test("лента: сдвиг мыши округляется к ближайшему дню в любом масштабе", () => {
  for (const w of [2.3966, 10.31, 30.6, 22]) {
    for (let k = -40; k <= 40; k++) {
      assert.equal(snapDays(k * w, w), k, `w=${w} k=${k}`);
      assert.equal(snapDays(k * w + 0.49 * w, w), k, `w=${w} k=${k} +0.49`);
      assert.equal(snapDays(k * w - 0.49 * w, w), k, `w=${w} k=${k} -0.49`);
    }
  }
  // «Год» на 1366: ~2,4 px в дне — 1 px мало, 1,3 px уже день.
  assert.equal(snapDays(1.1, 2.4), 0);
  assert.equal(snapDays(1.3, 2.4), 1);
  assert.equal(snapDays(-1.3, 2.4), -1);
  assert.ok(Object.is(snapDays(-0.4, 2.4), 0), "без -0");
  assert.equal(snapDays(50, 0), 0);
  const p = { id: "p", userId: "u", startYmd: "2027-04-01", endYmd: "2027-04-14" };
  assert.deepEqual([movedPeriod(p, snapDays(5.4 * 2.4, 2.4)).startYmd, movedPeriod(p, snapDays(5.4 * 2.4, 2.4)).endYmd], ["2027-04-06", "2027-04-19"]);
  assert.equal(resizedPeriod(p, "end", snapDays(-2.6 * 10.31, 10.31)).endYmd, "2027-04-11");
});

test("лента: полоска занимает свои дни, соседние части не наезжают", () => {
  const w = 2.3966;
  const a = spanPx(90, 103, w);
  const b = spanPx(104, 110, w);
  assert.ok(Math.abs(a.width - 14 * w) < 1e-9);
  assert.ok(Math.abs(a.left + a.width - b.left) < 1e-9);
  assert.equal(pxToDay(a.left + a.width - 0.01, w, TIMELINE_2027), 103);
  assert.equal(pxToDay(b.left + 0.01, w, TIMELINE_2027), 104);
});
