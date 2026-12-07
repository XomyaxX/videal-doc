import { inferGender } from "./gender";
import { isOfficeYmd, officeYmd } from "./dates";

export const RESIGN_TYPE = "resign";
export const RESIGN_NOTICE_CALENDAR_DAYS = 14;

export const HR_TYPES: {
  id: string;
  name: string;
  title: string;
  fields: Array<
    | "date"
    | "dateTo"
    | "from"
    | "to"
    | "reason"
    | "body"
    | "subject"
    | "basis"
    | "arrived"
    | "due"
    | "notifyReason"
    | "makeup"
    | "lastDay"
  >;
}[] = [
  {
    id: "time_off",
    name: "Отгул",
    title: "Заявление на отгул",
    fields: ["date", "basis", "reason"],
  },
  {
    id: "day_swap",
    name: "Замена рабочего дня",
    title: "Заявление о замене рабочего дня",
    fields: ["from", "to", "reason"],
  },
  {
    id: "unpaid_leave",
    name: "Отпуск без содержания",
    title: "Заявление на отпуск без сохранения заработной платы",
    fields: ["from", "to", "reason"],
  },
  {
    id: "vacation",
    name: "Ежегодный отпуск",
    title: "Заявление на ежегодный оплачиваемый отпуск",
    fields: ["from", "to"],
  },
  {
    id: "study_leave",
    name: "Учебный отпуск",
    title: "Заявление на учебный отпуск",
    fields: ["from", "to"],
  },
  {
    id: "sick",
    name: "Больничный",
    title: "Заявление об отсутствии по болезни",
    fields: ["from", "to", "reason"],
  },
  {
    id: "late",
    name: "Опоздание",
    title: "Объяснительная записка об опоздании",
    fields: ["date", "arrived", "due", "reason", "notifyReason", "makeup"],
  },
  {
    id: "explainer",
    name: "Объяснительная",
    title: "Объяснительная записка",
    fields: ["date", "body"],
  },
  {
    id: "memo",
    name: "Служебная записка",
    title: "Служебная записка",
    fields: ["subject", "body"],
  },
  {
    id: "remote",
    name: "Работа вне офиса",
    title: "Заявление о работе вне офиса",
    fields: ["from", "to", "reason"],
  },
  {
    id: "resign",
    name: "Увольнение (по собственному желанию)",
    title: "Заявление на увольнение по собственному желанию",
    fields: ["lastDay", "reason"],
  },
];

export const HR_WITHDRAWN = "withdrawn";

/** Статусы, из которых автор может отозвать заявление. */
export const HR_REVOCABLE_STATUSES = ["review"] as const;

/** Статусы, из которых автор может отправить заявление руководителю. */
export const HR_SUBMITTABLE_STATUSES = ["draft", "signed", "rework"] as const;

/** Статусы, из которых руководитель может принять, отклонить или вернуть заявление. */
export const HR_DECIDABLE_STATUSES = ["review"] as const;

/** Виды заявлений-отпусков: согласованное заявление можно отозвать до начала периода (payload.from). */
export const HR_REVOCABLE_AFTER_ACCEPT_TYPES = ["vacation", "unpaid_leave", "study_leave"] as const;

export const HR_WITHDRAW_STARTED_ERROR = "Отпуск уже начался — отозвать согласованное заявление нельзя";

export function hrStatusUpdateConflict(action: "withdraw" | "submit" | "decide"): string {
  if (action === "withdraw") return "Отозвать можно только заявление на рассмотрении или согласованный отпуск до его начала";
  if (action === "submit") return "Отправить можно только черновик, подписанное или возвращённое заявление";
  return "Решение можно принять только по заявлению на рассмотрении";
}

export const HR_STATUS: Record<string, { label: string; tone: "draft" | "wait" | "ok" | "warn" | "bad" }> = {
  draft: { label: "Черновик", tone: "draft" },
  signed: { label: "Скан приложен", tone: "wait" },
  review: { label: "У руководителя", tone: "wait" },
  accepted: { label: "Согласовано", tone: "ok" },
  rejected: { label: "Отклонено", tone: "bad" },
  rework: { label: "На доработке", tone: "warn" },
  withdrawn: { label: "Отозвано", tone: "draft" },
};

/** Статусы во входящих руководителя. withdrawn в очередь не входит. */
export const HR_INBOX_STATUSES = ["review", "accepted", "rejected", "rework"] as const;

export const HR_BASIS = [
  { id: "overtime", label: "за ранее отработанное время" },
  { id: "family", label: "по семейным обстоятельствам" },
  { id: "other", label: "иное" },
];

export function hrType(id: string) {
  return HR_TYPES.find((t) => t.id === id);
}

/** Календарная дата office YYYY-MM-DD плюс N календарных дней (без сдвига часового пояса). */
export function addOfficeCalendarDays(ymd: string, days: number): string {
  if (!isOfficeYmd(ymd)) throw new Error("Неверная дата");
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Последний рабочий день по умолчанию: сегодня (Asia/Omsk) + 14 календарных дней, ст. 80 ТК РФ. */
export function defaultLastWorkingDay(now = new Date()): string {
  return addOfficeCalendarDays(officeYmd(now), RESIGN_NOTICE_CALENDAR_DAYS);
}

/** Последний рабочий день раньше, чем сегодня+14 (Asia/Omsk). Не блокирует отправку. */
export function isResignShortNotice(lastDay: string, now = new Date()): boolean {
  const day = String(lastDay || "").trim();
  if (!isOfficeYmd(day)) return false;
  return day < defaultLastWorkingDay(now);
}

export const RESIGN_SHORT_NOTICE_HINT = "по согласованию с работодателем";

/** Согласованный отпуск, который ещё не начался (сегодня по Omsk строго раньше payload.from). */
export function isAcceptedLeaveNotStarted(
  row: { type: string; status: string; payloadJson?: string | null },
  now = new Date(),
): boolean {
  if (row.status !== "accepted") return false;
  if (!(HR_REVOCABLE_AFTER_ACCEPT_TYPES as readonly string[]).includes(row.type)) return false;
  let from = "";
  try {
    const p = JSON.parse(row.payloadJson || "{}") as Record<string, unknown>;
    from = String(p.from || "").trim();
  } catch {
    return false;
  }
  if (!isOfficeYmd(from)) return false;
  return officeYmd(now) < from;
}

/**
 * Статусы, из которых можно отозвать заявление сейчас, исходя из НАБЛЮДАЕМОГО статуса строки.
 * review — как раньше; accepted — только отпуск до начала. Условный update идёт ровно по наблюдаемому статусу,
 * поэтому гонка «отзыв ↔ accept» по-прежнему даёт одного победителя.
 */
export function hrWithdrawFromStatuses(
  row: { type: string; status: string; payloadJson?: string | null },
  now = new Date(),
): readonly string[] {
  if ((HR_REVOCABLE_STATUSES as readonly string[]).includes(row.status)) return HR_REVOCABLE_STATUSES;
  if (isAcceptedLeaveNotStarted(row, now)) return ["accepted"];
  return [];
}

/** Автор может отозвать своё заявление в review, а согласованный отпуск — до начала периода. */
export function revokeHrGuard(
  actorId: string,
  row: { authorId: string; status: string; type?: string; payloadJson?: string | null },
  now = new Date(),
): { ok: true } | { ok: false; status: 403 | 409; error: string } {
  if (actorId !== row.authorId) {
    return { ok: false, status: 403, error: "Нельзя отозвать чужое заявление" };
  }
  if (hrWithdrawFromStatuses({ type: row.type || "", status: row.status, payloadJson: row.payloadJson }, now).length) {
    return { ok: true };
  }
  if (
    row.status === "accepted" &&
    (HR_REVOCABLE_AFTER_ACCEPT_TYPES as readonly string[]).includes(row.type || "")
  ) {
    return { ok: false, status: 409, error: HR_WITHDRAW_STARTED_ERROR };
  }
  return { ok: false, status: 409, error: hrStatusUpdateConflict("withdraw") };
}

export function validateHrPayload(
  type: string,
  payload: Record<string, string>,
  now = new Date(),
): string | null {
  if (type !== RESIGN_TYPE) return null;
  const lastDay = String(payload.lastDay || "").trim();
  const reason = String(payload.reason || "").trim();
  if (!isOfficeYmd(lastDay)) return "Укажите дату последнего рабочего дня";
  if (lastDay < officeYmd(now)) return "Дата последнего рабочего дня не может быть в прошлом";
  if (!reason) return "Укажите основание";
  if (reason.length > 2000) return "Основание слишком длинное";
  return null;
}

/**
 * Подача и согласование заявления, включая увольнение по собственному желанию,
 * не меняют статус/доступ сотрудника и не создают обходной лист, письма третьим лицам
 * или иные кадровые автоматические действия. Это по-прежнему ручное решение.
 */
export function hrApprovalTouchesEmployment(_type: string): false {
  return false;
}

export function ruDate(iso: string) {
  if (!iso) return "«__» ________ 20__ г.";
  const [y, m, d] = iso.split("-");
  const months = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ];
  const mi = Number(m) - 1;
  return `«${Number(d)}» ${months[mi] || m} ${y} г.`;
}

function ruTime(t: string) {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || "");
  if (!m) return "_____";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

function minutesLate(due: string, arrived: string) {
  const a = /^(\d{1,2}):(\d{2})/.exec(arrived || "");
  const d = /^(\d{1,2}):(\d{2})/.exec(due || "");
  if (!a || !d) return 0;
  return Number(a[1]) * 60 + Number(a[2]) - (Number(d[1]) * 60 + Number(d[2]));
}

function minutesWord(n: number) {
  const abs = Math.abs(n);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return `${abs} минуту`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${abs} минуты`;
  return `${abs} минут`;
}

function makeupLine(date: string, from: string, to: string) {
  const when = date ? ruDate(date) : "«___» __________ 20__ г.";
  const a = from ? ruTime(from) : "_____";
  const b = to ? ruTime(to) : "_____";
  return `${when} с ${a} до ${b}.`;
}

export type LetterWho = {
  gender?: string | null;
  login?: string | null;
  firstName?: string | null;
  middleName?: string | null;
};

export function letterBody(type: string, p: Record<string, string>, who?: LetterWho): string[] {
  const basis = HR_BASIS.find((b) => b.id === p.basis)?.label || p.basis || "";
  switch (type) {
    case "time_off":
      return [
        `Прошу предоставить отгул ${ruDate(p.date)}${p.dateTo && p.dateTo !== p.date ? ` по ${ruDate(p.dateTo)}` : ""}${basis ? ` ${basis}` : ""}${p.reason ? ` (${p.reason})` : ""}.`,
      ];
    case "day_swap":
      return [
        `Прошу заменить рабочий день ${ruDate(p.from)} на ${ruDate(p.to)}${p.reason ? ` в связи с тем, что ${p.reason}` : ""}.`,
      ];
    case "unpaid_leave":
      return [
        `Прошу предоставить отпуск без сохранения заработной платы с ${ruDate(p.from)} по ${ruDate(p.to)}${p.reason ? ` по причине: ${p.reason}` : ""}.`,
      ];
    case "vacation":
      return [`Прошу предоставить ежегодный оплачиваемый отпуск с ${ruDate(p.from)} по ${ruDate(p.to)}.`];
    case "study_leave":
      return [`Прошу предоставить учебный отпуск с ${ruDate(p.from)} по ${ruDate(p.to)}.`];
    case "sick":
      return [
        `Прошу учесть период нетрудоспособности с ${ruDate(p.from)} по ${ruDate(p.to)}${p.reason ? ` (${p.reason})` : ""}.`,
      ];
    case "late": {
      const g = who?.gender === "m" || who?.gender === "f" ? who.gender : inferGender(who || {});
      const pribyl = g === "f" ? "прибыла" : "прибыл";
      const smogla = g === "f" ? "не смогла" : "не смог";
      const mins = minutesLate(p.due, p.arrived);
      const minsText = mins > 0 ? minutesWord(mins) : p.minutes || "_____ минут";
      const lines = [
        `${p.date ? ruDate(p.date) : "«__» ________ 20__ г."} я ${pribyl} на работу в ${ruTime(p.arrived)} вместо установленного времени начала рабочего дня — ${ruTime(p.due)}. Опоздание составило ${minsText}.`,
        `Причина опоздания: ${p.reason || "________________"}.${
          p.notifyReason ? ` Своевременно предупредить руководителя ${smogla} по причине ${p.notifyReason}.` : ""
        }`,
        "Приношу извинения за опоздание. Обязуюсь отработать пропущенное рабочее время в полном объёме в следующие даты:",
        makeupLine(p.makeup1Date, p.makeup1From, p.makeup1To),
        makeupLine(p.makeup2Date, p.makeup2From, p.makeup2To),
        makeupLine(p.makeup3Date, p.makeup3From, p.makeup3To),
        "В дальнейшем обязуюсь соблюдать установленный режим рабочего времени и своевременно сообщать о возможных задержках.",
      ];
      return lines;
    }
    case "explainer":
      return [
        p.date ? `По факту события ${ruDate(p.date)} сообщаю следующее.` : "Сообщаю следующее.",
        p.body || "",
      ].filter(Boolean);
    case "memo":
      return [p.subject ? `Тема: ${p.subject}` : "", p.body || ""].filter(Boolean);
    case "remote":
      return [
        `Прошу разрешить работу вне офиса с ${ruDate(p.from)} по ${ruDate(p.to)}${p.reason ? ` (${p.reason})` : ""}.`,
      ];
    case "resign":
      return [
        `Прошу уволить меня по собственному желанию в соответствии со статьёй 80 Трудового кодекса Российской Федерации. Последний рабочий день — ${ruDate(p.lastDay)}.`,
        p.reason ? `Основание: ${p.reason}.` : "",
      ].filter(Boolean);
    default:
      return [p.body || p.reason || ""];
  }
}
