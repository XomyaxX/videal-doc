import { isYmd, parts, ymdFromParts } from "./dates";

export type ParsedPeriod = {
  raw: string;
  startYmd: string;
  endYmd: string;
  hintDays: number | null;
};

export type ParsedRow = {
  raw: string;
  rawName: string;
  position: string;
  hireRaw: string;
  hireYmd: string | null;
  periods: ParsedPeriod[];
  errors: string[];
};

function expandYear(token: string): number {
  const n = Number(token);
  if (token.length <= 2) return n >= 70 ? 1900 + n : 2000 + n;
  return n;
}

function tryYmd(y: number, m: number, d: number): string | null {
  const ymd = ymdFromParts(y, m, d);
  return parts(ymd) ? ymd : null;
}

/** Один кусок вида «01.04-14.04», «0.3.05-16.05», «15.02.--28.02», «01.11-14.11-14», «25.12-07.01». */
export function parsePeriodToken(raw: string, year: number): { ok: true; period: ParsedPeriod } | { ok: false; error: string } {
  const original = raw.trim();
  if (!original) return { ok: false, error: "пустой период" };
  let s = original.replace(/[–—−]/g, "-");
  let hint: number | null = null;
  const paren = s.match(/\(\s*(\d{1,3})\s*(?:дн\.?|дня|день|календар\w*)?\s*\)\s*$/i);
  if (paren && paren.index !== undefined) {
    hint = Number(paren[1]);
    s = s.slice(0, paren.index).trim();
  }
  const word = s.match(/(\d{1,3})\s*дн\.?\s*$/i);
  if (word && word.index !== undefined) {
    hint = Number(word[1]);
    s = s.slice(0, word.index).trim();
  }
  s = s.replace(/\s+/g, "").replace(/-{2,}/g, "-");
  s = s.replace(/^0\.(\d{1,2})\.(\d{1,2})(?=-)/, "$1.$2");
  s = s.replace(/\.+(?=-)/g, "");
  const m = s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?-(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?:-(\d{1,3}))?$/);
  if (!m) return { ok: false, error: `не разобрать «${original}»` };
  const d1 = Number(m[1]);
  const mo1 = Number(m[2]);
  const d2 = Number(m[4]);
  const mo2 = Number(m[5]);
  if (m[7] && hint == null) hint = Number(m[7]);
  const y1 = m[3] ? expandYear(m[3]) : year;
  let y2 = m[6] ? expandYear(m[6]) : m[3] ? y1 : year;
  if (!m[6] && mo2 < mo1) y2 = y1 + 1;
  const startYmd = tryYmd(y1, mo1, d1);
  const endYmd = tryYmd(y2, mo2, d2);
  if (!startYmd || !endYmd) return { ok: false, error: `несуществующая дата «${original}»` };
  if (endYmd < startYmd) return { ok: false, error: `конец раньше начала «${original}»` };
  return { ok: true, period: { raw: original, startYmd, endYmd, hintDays: hint } };
}

function splitPeriods(tail: string): string[] {
  return tail
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function rowFromParts(raw: string, rawName: string, position: string, hireRaw: string, tail: string, year: number): ParsedRow {
  const hire = hireRaw.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const hireYmd = hire ? tryYmd(Number(hire[3]), Number(hire[2]), Number(hire[1])) : null;
  const errors: string[] = [];
  if (!rawName.trim()) errors.push("нет ФИО");
  if (hireRaw.trim() && !hireYmd) errors.push(`не разобрать дату приёма «${hireRaw.trim()}»`);
  const periods: ParsedPeriod[] = [];
  for (const token of splitPeriods(tail)) {
    const parsed = parsePeriodToken(token, year);
    if (parsed.ok) periods.push(parsed.period);
    else errors.push(parsed.error);
  }
  if (!tail.trim()) errors.push("нет периодов отпуска");
  return { raw, rawName: rawName.trim(), position: position.trim(), hireRaw: hireRaw.trim(), hireYmd, periods, errors };
}

function isHeader(line: string): boolean {
  const l = line.toLowerCase();
  return (l.includes("фио") || l.includes("сотрудник")) && !/\d{1,2}\.\d{1,2}\.\d{4}/.test(l);
}

/** Текст владельца, CSV с «;» или таблица без шапки. */
export function parseScheduleText(text: string, year: number): ParsedRow[] {
  const rows: ParsedRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#") || isHeader(raw)) continue;
    const owner = raw.match(/^(.+?),\s*(.+?),\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*:\s*(.*)$/);
    if (owner) {
      rows.push(rowFromParts(raw, owner[1], owner[2], owner[3], owner[4], year));
      continue;
    }
    const cells = raw.split(/[;\t]/).map((s) => s.trim());
    if (cells.length >= 4) {
      rows.push(rowFromParts(raw, cells[0], cells[1], cells[2], cells.slice(3).join(", "), year));
      continue;
    }
    if (cells.length === 1 && raw.includes(",")) {
      const bits = raw.split(",").map((s) => s.trim());
      const hireIdx = bits.findIndex((b) => /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(b.replace(/:$/, "")));
      if (hireIdx >= 1) {
        const hireRaw = bits[hireIdx].replace(/:$/, "");
        rows.push(rowFromParts(raw, bits[0], bits.slice(1, hireIdx).join(", "), hireRaw, bits.slice(hireIdx + 1).join(", "), year));
        continue;
      }
    }
    rows.push({ raw, rawName: raw, position: "", hireRaw: "", hireYmd: null, periods: [], errors: [`не разобрать строку «${raw}»`] });
  }
  return rows;
}

export function assertParsedYmd(ymd: string): boolean {
  return isYmd(ymd);
}
