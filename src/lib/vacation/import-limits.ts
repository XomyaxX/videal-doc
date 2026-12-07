/** Лимиты загрузки документа графика отпусков (xlsx/csv/txt). Проверяются ДО разбора ExcelJS. */
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_MAX_SHEETS = 20;
export const IMPORT_MAX_ZIP_ENTRIES = 500;
export const IMPORT_MAX_UNZIPPED_BYTES = 30 * 1024 * 1024;

export const XLSX_MIME = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
  "application/zip",
  "",
]);
export const TEXT_MIME = new Set(["text/plain", "text/csv", "application/csv", "application/vnd.ms-excel", ""]);

export type LimitResult = { ok: true } | { ok: false; status: number; error: string };
const ok: LimitResult = { ok: true };
const fail = (status: number, error: string): LimitResult => ({ ok: false, status, error });

/** Заголовок Content-Length: нет или больше лимита (+64 КБ на multipart-обвязку) — отказ до чтения тела. */
export function checkContentLength(raw: string | null): LimitResult {
  if (raw == null || raw === "") return fail(411, "Не указан размер запроса");
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fail(400, "Некорректный размер запроса");
  if (n > IMPORT_MAX_BYTES + 64 * 1024) return fail(413, "Файл больше 2 МБ");
  return ok;
}

export function checkTextRows(text: string): LimitResult {
  if (Buffer.byteLength(text, "utf8") > IMPORT_MAX_BYTES) return fail(413, "Текст больше 2 МБ");
  // Завершающий перевод строки не создаёт строку: 2000 строк + "\n" в конце — это 2000.
  const body = text.replace(/\r?\n$/, "");
  let lines = 1;
  for (let i = 0; i < body.length; i++) if (body.charCodeAt(i) === 10 && ++lines > IMPORT_MAX_ROWS) break;
  if (lines > IMPORT_MAX_ROWS) return fail(413, `Больше ${IMPORT_MAX_ROWS} строк`);
  return ok;
}

/** Сигнатура zip и центральный каталог: число записей, листов и заявленный распакованный размер. */
export function checkXlsxZip(buf: Buffer): LimitResult {
  if (buf.length > IMPORT_MAX_BYTES) return fail(413, "Файл больше 2 МБ");
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return fail(400, "Это не файл xlsx");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return fail(400, "Повреждённый xlsx");
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdOff === 0xffffffff) return fail(400, "xlsx в формате zip64 не принимаем");
  if (total > IMPORT_MAX_ZIP_ENTRIES) return fail(413, "В xlsx слишком много частей");
  if (cdOff + cdSize > buf.length) return fail(400, "Повреждённый xlsx");
  let pos = cdOff, unzipped = 0, sheets = 0;
  for (let n = 0; n < total; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) return fail(400, "Повреждённый xlsx");
    const usize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extra = buf.readUInt16LE(pos + 30);
    const comment = buf.readUInt16LE(pos + 32);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    if (usize === 0xffffffff) return fail(400, "xlsx в формате zip64 не принимаем");
    unzipped += usize;
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) sheets++;
    pos += 46 + nameLen + extra + comment;
  }
  if (unzipped > IMPORT_MAX_UNZIPPED_BYTES) return fail(413, "xlsx после распаковки больше 30 МБ");
  if (sheets > IMPORT_MAX_SHEETS) return fail(413, `В xlsx больше ${IMPORT_MAX_SHEETS} листов`);
  return ok;
}

/** Защита от формул в выгрузке: строка, начинающаяся с = + - @ TAB CR, пишется с апострофом. */
export function safeCell<T>(value: T): T | string {
  return typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
