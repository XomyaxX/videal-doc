export const HOLIDAY_KINDS = ["federal", "transfer", "regional", "corporate", "workday_override"];
const KINDS = HOLIDAY_KINDS;

export function parseHolidayBody(body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (body.title !== undefined) out.title = String(body.title || "").trim().slice(0, 200);
  if (body.kind !== undefined) out.kind = KINDS.includes(String(body.kind)) ? String(body.kind) : "federal";
  if (body.region !== undefined) out.region = String(body.region || "RU").slice(0, 20);
  if (body.dayOff !== undefined) out.dayOff = !!body.dayOff;
  if (body.greet !== undefined) out.greet = !!body.greet;
  if (body.greetText !== undefined) out.greetText = String(body.greetText || "").trim().slice(0, 1000) || null;
  return out;
}

