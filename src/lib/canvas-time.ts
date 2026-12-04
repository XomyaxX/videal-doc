/** Время раздела «Холст»: всегда Asia/Omsk, «дд.мм.гггг чч:мм», независимо от таймзоны браузера. */
const parts = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Omsk",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function fmtOmsk(value: string | number | Date) {
  const p = Object.fromEntries(parts.formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
}
