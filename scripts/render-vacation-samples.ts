/**
 * Образцы листа ознакомления и уведомления ст. 123 на вымышленных данных.
 *   npx tsx scripts/render-vacation-samples.ts /path/to/out
 */
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { buildAckSheet } from "../src/lib/vacation/ack-data";
import { ackDocx } from "../src/lib/vacation/ack-docx";
import { notice123Doc } from "../src/lib/vacation/notice-123";
import { notice123Docx } from "../src/lib/vacation/notice-123-docx";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { VacationAckDocument } from "../src/lib/vacation/ack-pdf";
import { VacationNotice123Document } from "../src/lib/vacation/notice-123-pdf";
import { rasterPdfPages } from "../src/lib/pdf/raster";

async function renderVacationAckPdf(sheet: Parameters<typeof VacationAckDocument>[0]["sheet"]): Promise<Buffer> {
  const buf = await renderToBuffer(createElement(VacationAckDocument, { sheet }) as never);
  return Buffer.from(buf);
}

async function renderVacationNotice123Pdf(doc: Parameters<typeof VacationNotice123Document>[0]["doc"]): Promise<Buffer> {
  const buf = await renderToBuffer(createElement(VacationNotice123Document, { doc }) as never);
  return Buffer.from(buf);
}
import type { PeriodDraft, VacationPerson } from "../src/lib/vacation/types";

const FIRST = ["Алексей", "Борис", "Вера", "Галина", "Дмитрий", "Елена", "Жанна", "Игорь", "Кирилл", "Лариса"];
const LAST = ["Тестов", "Примеров", "Образцов", "Макетный", "Условный", "Фиктивный"];
const MID = ["Александрович", "Борисовна", "Викторович", "Геннадьевна", "Дмитриевна"];
const POS = ["монтажёр", "оператор", "режиссёр", "продюсер", "художник", "звукорежиссёр"];

function fictionalPeople(n: number): VacationPerson[] {
  const out: VacationPerson[] = [];
  for (let i = 0; i < n; i++) {
    let lastName = LAST[i % LAST.length];
    let firstName = FIRST[i % FIRST.length];
    let middleName = MID[i % MID.length];
    if (i === 3) {
      lastName = "Александров-Макетный";
      firstName = "Константин";
      middleName = "Геннадьевич";
    }
    out.push({
      userId: `sample-${i + 1}`,
      name: `${lastName} ${firstName} ${middleName}`,
      hireYmd: "2019-03-01",
      allowance: 28,
      priorUsed: 0,
      position: POS[i % POS.length],
      department: i % 2 ? "постпродакшн" : "съёмочная группа",
      personnelNumber: String(1000 + i),
      lastName,
      firstName,
      middleName,
      status: "active",
      deletedAt: null,
    });
  }
  return out;
}

function periodsFor(people: VacationPerson[]): PeriodDraft[] {
  const out: PeriodDraft[] = [];
  people.forEach((p, i) => {
    const month = 5 + (i % 6);
    const start = `2027-${String(month).padStart(2, "0")}-${String(1 + (i % 10)).padStart(2, "0")}`;
    const endDay = 1 + (i % 10) + 13;
    const end = `2027-${String(month).padStart(2, "0")}-${String(Math.min(endDay, 28)).padStart(2, "0")}`;
    out.push({ id: `p-${p.userId}-a`, userId: p.userId, startYmd: start, endYmd: end, source: "manual" });
    if (i % 3 === 0) {
      out.push({ id: `p-${p.userId}-b`, userId: p.userId, startYmd: "2027-11-01", endYmd: "2027-11-14", source: "manual" });
    }
  });
  return out;
}

async function main() {
  const outDir = path.resolve(process.argv[2] || "samples");
  await mkdir(outDir, { recursive: true });
  const people = fictionalPeople(30);
  const periods = periodsFor(people);
  const sheet = buildAckSheet({
    year: 2027,
    title: "График отпусков (образец, вымышленные данные)",
    approvedYmd: "2026-12-15",
    people,
    periods,
  });
  const ackPdf = await renderVacationAckPdf(sheet);
  const ackDoc = await ackDocx(sheet);
  await writeFile(path.join(outDir, "ack-list-30.pdf"), ackPdf);
  await writeFile(path.join(outDir, "ack-list-30.docx"), ackDoc);
  const pages = await rasterPdfPages(ackPdf);
  for (let i = 0; i < pages.length; i++) {
    await writeFile(path.join(outDir, `ack-list-30-p${i + 1}.png`), pages[i]);
  }
  const first = people[0];
  const part = periods.find((p) => p.userId === first.userId)!;
  const doc = notice123Doc({
    year: 2027,
    issuedYmd: "2026-12-07",
    scheduleTitle: sheet.title,
    person: { name: first.name, position: first.position },
    period: { id: part.id || "p-sample", startYmd: part.startYmd, endYmd: part.endYmd },
  });
  const nPdf = await renderVacationNotice123Pdf(doc);
  const nDoc = await notice123Docx(doc);
  await writeFile(path.join(outDir, "notice-123-sample.pdf"), nPdf);
  await writeFile(path.join(outDir, "notice-123-sample.docx"), nDoc);
  const nPages = await rasterPdfPages(nPdf);
  for (let i = 0; i < nPages.length; i++) {
    await writeFile(path.join(outDir, `notice-123-sample-p${i + 1}.png`), nPages[i]);
  }
  console.log(`samples → ${outDir} ackPages=${pages.length} noticePages=${nPages.length} rows=${sheet.rows.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
