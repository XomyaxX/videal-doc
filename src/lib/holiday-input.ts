/** short_day — рабочий предпраздничный день с сокращением (dayOff=false, shortMinutes>0). */
export const HOLIDAY_KINDS = ["federal", "transfer", "regional", "corporate", "workday_override", "short_day"];
const KINDS = HOLIDAY_KINDS;

/** Сокращение рабочего дня для вида short_day: целое число минут 1–479 (8-часовой день минус хотя бы 1 минута). */
export const SHORT_MINUTES_MIN = 1;
export const SHORT_MINUTES_MAX = 479;
export const SHORT_DAY_MINUTES_ERROR = `Для сокращённого дня укажите сокращение рабочего дня целым числом минут от ${SHORT_MINUTES_MIN} до ${SHORT_MINUTES_MAX} (обычно 60). 0 — это полный день: выберите другой тип записи.`;

/**
 * Проверка минут сокращения по СЫРОМУ значению из запроса/формы (до parseHolidayBody, который режет диапазон).
 * Для kind=short_day — только целое 1–479, иначе текст ошибки (API отвечает 400). Для остальных видов — null.
 */
export function shortDayMinutesError(kind: unknown, minutes: unknown): string | null {
  if (String(kind ?? "") !== "short_day") return null;
  const n = typeof minutes === "number" ? minutes : typeof minutes === "string" && minutes.trim() !== "" ? Number(minutes.trim()) : NaN;
  if (!Number.isInteger(n) || n < SHORT_MINUTES_MIN || n > SHORT_MINUTES_MAX) return SHORT_DAY_MINUTES_ERROR;
  return null;
}

export function parseHolidayBody(body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (body.title !== undefined) out.title = String(body.title || "").trim().slice(0, 200);
  if (body.kind !== undefined) out.kind = KINDS.includes(String(body.kind)) ? String(body.kind) : "federal";
  if (body.region !== undefined) out.region = String(body.region || "RU").slice(0, 20);
  if (body.dayOff !== undefined) out.dayOff = !!body.dayOff;
  if (body.greet !== undefined) out.greet = !!body.greet;
  if (body.shortMinutes !== undefined) {
    const m = Math.round(Number(body.shortMinutes));
    out.shortMinutes = Number.isFinite(m) && m > 0 ? Math.min(m, SHORT_MINUTES_MAX) : 0;
  }
  if (body.greetText !== undefined) out.greetText = String(body.greetText || "").trim().slice(0, 1000) || null;
  return out;
}

