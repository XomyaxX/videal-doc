import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { Ao1Document } from "./ao1";
import { loadAo1Bundle } from "./ao1-data";
import { FundMemoDocument, type FundPdfData } from "./funds";
import { LetterDocument, type LetterPdfData } from "./letter";
import { ClearanceDocument, type ClearancePdfData } from "./clearance";
import { DutyDocument, type DutyPdfData } from "./duty";
import { JournalDocument, type JournalPdfData } from "./journal";
import { TimesheetDocument, type TimesheetPdfData } from "./timesheet";
import { TmcDocument, type TmcPdfData } from "./tmc";
import { AssignmentDocument, type AssignmentPdfData } from "./assignment";
import { WriteOffDocument, type WriteOffPdfData } from "./writeoff";
import { InventoryStatementDocument } from "./inventory-statement";
import type { InventoryStatement } from "@/lib/inventory-statement";

export async function renderAdvancePdf(reportId: string): Promise<Buffer> {
  const { data } = await loadAo1Bundle(reportId);
  const element = createElement(Ao1Document, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderFundPdf(data: FundPdfData): Promise<Buffer> {
  const element = createElement(FundMemoDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderLetterPdf(data: LetterPdfData): Promise<Buffer> {
  const element = createElement(LetterDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderClearancePdf(data: ClearancePdfData): Promise<Buffer> {
  const element = createElement(ClearanceDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderDutyPdf(data: DutyPdfData): Promise<Buffer> {
  const element = createElement(DutyDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderJournalPdf(data: JournalPdfData): Promise<Buffer> {
  const element = createElement(JournalDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderTmcPdf(data: TmcPdfData): Promise<Buffer> {
  const element = createElement(TmcDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderAssignmentPdf(data: AssignmentPdfData): Promise<Buffer> {
  const element = createElement(AssignmentDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderTimesheetPdf(data: TimesheetPdfData): Promise<Buffer> {
  const element = createElement(TimesheetDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderWriteOffPdf(data: WriteOffPdfData): Promise<Buffer> {
  const element = createElement(WriteOffDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderInventoryStatementPdf(data: InventoryStatement): Promise<Buffer> {
  const element = createElement(InventoryStatementDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderCanvasPdf(data: import("./canvas").CanvasPdfData): Promise<Buffer> {
  const { CanvasPdfDocument } = await import("./canvas");
  const element = createElement(CanvasPdfDocument, { data }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

/**
 * Холст, дизайн-файл (engine=yjs): PDF собирает пакет export-import (svg2pdf + jsPDF), страница = top-level frame
 * или frameIds, 1 px = 1 pt, кириллица — DejaVu из src/fonts (SCHEMA §2.3 №15, №18). renderCanvasPdf (мудборд) не меняется.
 */
export async function renderCanvasYjsPdf(
  fileId: string,
  target?: { rootId?: unknown; nodeIds?: unknown; frameIds?: unknown },
): Promise<{ pdf: Buffer; warning: string | null }> {
  const { exportDesignPdf } = await import("@/lib/canvas/export");
  const { pdf, warning } = await exportDesignPdf(fileId, target);
  return { pdf: Buffer.from(pdf), warning };
}

export async function renderVacationAckPdf(sheet: import("@/lib/vacation/ack-data").AckSheet): Promise<Buffer> {
  const { VacationAckDocument } = await import("@/lib/vacation/ack-pdf");
  const element = createElement(VacationAckDocument, { sheet }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}

export async function renderVacationNotice123Pdf(doc: import("@/lib/vacation/notice-123").Notice123Doc): Promise<Buffer> {
  const { VacationNotice123Document } = await import("@/lib/vacation/notice-123-pdf");
  const element = createElement(VacationNotice123Document, { doc }) as never;
  const buf = await renderToBuffer(element);
  return Buffer.from(buf);
}
