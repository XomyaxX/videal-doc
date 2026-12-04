import { addYmd, officeYmd } from "@/lib/dates";
import { isOfficeWorkday } from "@/lib/holiday-days";
import {
  canPlan,
  fmtMinutes,
  type DayTotals,
  totals,
  totalsTone,
  type PlanActor,
} from "@/lib/pipe-day";

/** Потолок объёма месяца: 16 часов × 31 день. parseMinutes для месяца передаёт этот max. */
export const PIPE_MONTH_MAX_MIN = 16 * 60 * 31;

/** Типы кадровых заявок, которые считаются отпуском (в названии есть «отпуск»). */
export const PIPE_MONTH_VACATION_TYPES = ["vacation", "unpaid_leave", "study_leave"] as const;
/** Одобрение — только статус «Согласовано». Отклонение (rejected) и возврат (rework) снимают вычет. Отдельного статуса «отменено» в HrRequest нет. */
export const PIPE_MONTH_VACATION_STATUS = "accepted";

export type VacationSpan = { userId: string; fromYmd: string; toYmd: string };

export function isMonthVacationType(type: string) {
  return (PIPE_MONTH_VACATION_TYPES as readonly string[]).includes(type);
}

/** Интервал отпуска из payload заявки (from/to, как в leaveCoversYmd). Иначе null. */
export function vacationSpanFromRequest(type: string, payloadJson: string, userId: string): VacationSpan | null {
  if (!isMonthVacationType(type)) return null;
  let p: Record<string, string> = {};
  try {
    p = JSON.parse(payloadJson || "{}") as Record<string, string>;
  } catch {
    p = {};
  }
  const fromYmd = (p.from || "").trim();
  const toYmd = (p.to || p.from || "").trim();
  if (!fromYmd || !toYmd) return null;
  return { userId, fromYmd, toYmd };
}

export function approvedVacationSpans(
  rows: { userId: string; type: string; status: string; payloadJson: string }[],
): VacationSpan[] {
  const out: VacationSpan[] = [];
  for (const r of rows) {
    if (r.status !== PIPE_MONTH_VACATION_STATUS) continue;
    const span = vacationSpanFromRequest(r.type, r.payloadJson, r.userId);
    if (span) out.push(span);
  }
  return out;
}

export function isOnApprovedVacation(list: VacationSpan[], userId: string, ymd: string) {
  return list.some((v) => v.userId === userId && v.fromYmd <= ymd && ymd <= v.toYmd);
}

export function vacationLabel(list: VacationSpan[], userId: string): string | null {
  const mine = list.filter((v) => v.userId === userId).sort((a, b) => a.fromYmd.localeCompare(b.fromYmd));
  if (!mine.length) return null;
  const fmt = (ymd: string) => {
    const [, m, d] = ymd.split("-");
    return `${d}.${m}`;
  };
  return mine
    .map((v) => (v.fromYmd === v.toYmd ? `отпуск ${fmt(v.fromYmd)}` : `отпуск ${fmt(v.fromYmd)}–${fmt(v.toYmd)}`))
    .join(", ");
}

export function isMonthKey(month: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function monthOfYmd(ymd: string) {
  return ymd.slice(0, 7);
}

export function monthStart(month: string) {
  return `${month}-01`;
}

export function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

export function daysInMonth(month: string): string[] {
  const end = monthEnd(month);
  const out: string[] = [];
  for (let d = monthStart(month); d <= end; d = addYmd(d, 1)) out.push(d);
  return out;
}

/** Дата увольнения по User.deletedAt (Омск). Нет deletedAt — не увольняем, даже при status=dismissed. */
export function dismissedFromYmd(deletedAt: Date | string | null | undefined): string | null {
  if (!deletedAt) return null;
  const d = typeof deletedAt === "string" ? new Date(deletedAt) : deletedAt;
  if (Number.isNaN(d.getTime())) return null;
  return officeYmd(d);
}

export function isSuspendedOn(
  list: { userId: string; fromYmd: string; toYmd: string }[],
  userId: string,
  ymd: string,
) {
  return list.some((s) => s.userId === userId && s.fromYmd <= ymd && ymd <= s.toYmd);
}

export function isMonthPlanWorkday(
  ymd: string,
  opts: {
    userId: string;
    deletedAt?: Date | string | null;
    suspensions: { userId: string; fromYmd: string; toYmd: string }[];
    vacations?: VacationSpan[];
  },
) {
  if (!isOfficeWorkday(ymd)) return false;
  const from = dismissedFromYmd(opts.deletedAt);
  if (from && ymd >= from) return false;
  if (isSuspendedOn(opts.suspensions, opts.userId, ymd)) return false;
  if (isOnApprovedVacation(opts.vacations || [], opts.userId, ymd)) return false;
  return true;
}

export function workdaysForUser(
  month: string,
  fromYmd: string,
  opts: {
    userId: string;
    deletedAt?: Date | string | null;
    suspensions: { userId: string; fromYmd: string; toYmd: string }[];
    vacations?: VacationSpan[];
  },
) {
  const start = monthStart(month);
  const end = monthEnd(month);
  const from = fromYmd > start ? fromYmd : start;
  return daysInMonth(month).filter((ymd) => ymd >= from && ymd <= end && isMonthPlanWorkday(ymd, opts));
}

/** Остаток минут — на первые дни (или первых людей), чтобы сумма сошлась. */
export function spreadMinutes(minutes: number, slots: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const n = slots.length;
  const total = Math.max(0, Math.round(minutes));
  if (n === 0 || total === 0) return out;
  const base = Math.floor(total / n);
  const rem = total % n;
  slots.forEach((id, i) => out.set(id, base + (i < rem ? 1 : 0)));
  return out;
}

export type MonthShareIn = { userId: string; minutes: number; manual: boolean };

/** Ручные доли сохраняем; авто — поровну на членов команды без ручной доли. Висящие ручные (не в команде) не раскидываем. */
export function rebalanceShares(
  totalMinutes: number,
  shares: MonthShareIn[],
  teamUserIds: string[],
): { shares: MonthShareIn[]; leftover: number } {
  const team = new Set(teamUserIds);
  const byId = new Map(shares.map((s) => [s.userId, { ...s }]));
  const next: MonthShareIn[] = [];
  let manualSum = 0;
  for (const id of teamUserIds) {
    const prev = byId.get(id);
    if (prev?.manual) {
      next.push({ userId: id, minutes: prev.minutes, manual: true });
      manualSum += prev.minutes;
    } else {
      next.push({ userId: id, minutes: 0, manual: false });
    }
  }
  // ручные доли людей, которых уже нет в команде — висящий остаток
  let leftover = 0;
  for (const s of shares) {
    if (s.manual && !team.has(s.userId)) {
      next.push({ userId: s.userId, minutes: s.minutes, manual: true });
      leftover += s.minutes;
      manualSum += s.minutes;
    }
  }
  const auto = next.filter((s) => !s.manual && team.has(s.userId));
  const rest = Math.max(0, totalMinutes - manualSum);
  if (auto.length === 0) {
    leftover += rest;
  } else {
    const spread = spreadMinutes(rest, auto.map((s) => s.userId));
    for (const s of auto) s.minutes = spread.get(s.userId) ?? 0;
  }
  return { shares: next, leftover };
}

export type ExistingDay = { userId: string; ymd: string; planMin: number; planAt: Date | string | null };
export type PrevAlloc = { userId: string; ymd: string; minutes: number };

/** Пустой день или авто-раскладка, которая ещё совпадает с ведомостью — можно переписать. Остальное — ручное. */
export function isAutoDayPlan(entry: ExistingDay | undefined, prev: PrevAlloc | undefined) {
  if (!entry) return true;
  if (prev && entry.planMin === prev.minutes) return true;
  if (entry.planMin === 0 && !entry.planAt) return true;
  return false;
}

export type AllocPerson = {
  userId: string;
  minutes: number;
  deletedAt?: Date | string | null;
};

export type PersonMonthStat = {
  userId: string;
  shareMin: number;
  manualMin: number;
  autoMin: number;
  frozenAutoMin: number;
  /** Ручные дневные планы больше доли — авто не добавляем. */
  overrun: boolean;
  overrunBy: number;
};

export type MonthAllocResult = {
  /** Новые авто-дни начиная с today (прошлые не входят). */
  allocs: { userId: string; ymd: string; minutes: number }[];
  /** Авто-дни прошлого, которые оставляем как есть. */
  frozen: { userId: string; ymd: string; minutes: number }[];
  /** Минуты, которые некуда было посадить (нет рабочих дней). */
  leftover: number;
  leftoverByUser: { userId: string; minutes: number }[];
  stats: PersonMonthStat[];
};

/** Перебор есть только при заданной доле (> 0) и ручных дневных планах больше неё. Пустая доля (0) — не перебор. */
export function isMonthOverrun(manualMin: number, shareMin: number) {
  return shareMin > 0 && manualMin > shareMin;
}

export function monthOverrunHint(manualMin: number, shareMin: number): string | null {
  if (!isMonthOverrun(manualMin, shareMin)) return null;
  return `Ручные дневные планы ${fmtMinutes(manualMin)} больше доли ${fmtMinutes(shareMin)} на ${fmtMinutes(manualMin - shareMin)}`;
}

/**
 * Сколько минут человека входит в план проекта: ручные (не больше доли) + авто. Перебор доли не входит.
 * Доля не задана (0): план строки = сумма дневных планов за месяц (ручные + уже стоящие авто), перебора нет.
 */
export function countedMonthPlanMin(shareMin: number, manualMin: number, autoMin: number) {
  if (shareMin <= 0) return Math.max(0, manualMin) + Math.max(0, autoMin);
  if (manualMin > shareMin) return shareMin;
  return Math.min(shareMin, manualMin + autoMin);
}

/** Сумма плана проекта: не больше заданного объёма. Объём не задан (0) — просто сумма планов строк. */
export function projectCountedPlanMin(
  totalMinutes: number,
  people: { shareMin: number; manualMin: number; autoMin: number }[],
) {
  const raw = people.reduce((s, p) => s + countedMonthPlanMin(p.shareMin, p.manualMin, p.autoMin), 0);
  if (totalMinutes <= 0) return raw;
  return Math.min(totalMinutes, raw);
}

/**
 * Раскладка долей на рабочие дни. Прошедшие дни (ymd < today) не трогаем.
 * Ручные дневные планы не перезаписываются: их минуты вычитаются из доли, остаток — на пустые будущие рабочие дни.
 */
export function allocateMonth(opts: {
  month: string;
  today: string;
  shares: AllocPerson[];
  suspensions: { userId: string; fromYmd: string; toYmd: string }[];
  vacations?: VacationSpan[];
  entries: ExistingDay[];
  prevAllocs: PrevAlloc[];
}): MonthAllocResult {
  const { month, today, shares, suspensions, entries, prevAllocs } = opts;
  const vacations = opts.vacations || [];
  const entryBy = new Map(entries.map((e) => [`${e.userId}:${e.ymd}`, e]));
  const prevBy = new Map(prevAllocs.map((a) => [`${a.userId}:${a.ymd}`, a]));
  const allocs: MonthAllocResult["allocs"] = [];
  const frozen: MonthAllocResult["frozen"] = [];
  const leftoverByUser: { userId: string; minutes: number }[] = [];
  const stats: PersonMonthStat[] = [];
  let leftover = 0;

  for (const share of shares) {
    const personOpts = { userId: share.userId, deletedAt: share.deletedAt, suspensions, vacations };
    const monthDays = daysInMonth(month);
    let frozenAutoMin = 0;
    let manualMin = 0;
    for (const ymd of monthDays) {
      const e = entryBy.get(`${share.userId}:${ymd}`);
      const prev = prevBy.get(`${share.userId}:${ymd}`);
      const auto = isAutoDayPlan(e, prev);
      if (ymd < today) {
        if (prev) frozen.push({ userId: share.userId, ymd, minutes: prev.minutes });
        if (auto) frozenAutoMin += prev?.minutes ?? e?.planMin ?? 0;
        else manualMin += e?.planMin ?? 0;
        continue;
      }
      if (!auto) manualMin += e?.planMin ?? 0;
    }
    // Доля не задана (0) — перебора нет: план строки = сумма дневных планов.
    const overrun = isMonthOverrun(manualMin, share.minutes);
    const overrunBy = overrun ? manualMin - share.minutes : 0;
    const remain = overrun ? 0 : Math.max(0, share.minutes - manualMin - frozenAutoMin);
    const autoDays: string[] = [];
    if (!overrun) {
      for (const ymd of workdaysForUser(month, today, personOpts)) {
        const e = entryBy.get(`${share.userId}:${ymd}`);
        const prev = prevBy.get(`${share.userId}:${ymd}`);
        if (isAutoDayPlan(e, prev)) autoDays.push(ymd);
      }
    }
    let autoPlaced = 0;
    if (remain > 0 && autoDays.length === 0) {
      leftover += remain;
      leftoverByUser.push({ userId: share.userId, minutes: remain });
    } else if (remain > 0) {
      const spread = spreadMinutes(remain, autoDays);
      for (const ymd of autoDays) {
        const minutes = spread.get(ymd) ?? 0;
        if (minutes > 0) {
          allocs.push({ userId: share.userId, ymd, minutes });
          autoPlaced += minutes;
        }
      }
    }
    stats.push({
      userId: share.userId,
      shareMin: share.minutes,
      manualMin,
      autoMin: frozenAutoMin + autoPlaced,
      frozenAutoMin,
      overrun,
      overrunBy,
    });
  }
  return { allocs, frozen, leftover, leftoverByUser, stats };
}

export function monthPlanError(actor: PlanActor, dept: string): string | null {
  if (!canPlan(actor, dept)) return "Нет права планировать в этом отделе";
  return null;
}

export type MonthShareView = {
  userId: string;
  name: string;
  minutes: number;
  manual: boolean;
  inTeam: boolean;
  /** План, входящий в итог проекта (не больше доли). */
  planMin: number;
  factMin: number;
  pct: number | null;
  tone: ReturnType<typeof totalsTone>;
  dayPlanMin: number;
  manualMin: number;
  autoMin: number;
  overrun: boolean;
  /** Плана нет, но факт есть — «вне плана», в процент не входит. */
  extra: boolean;
  overrunHint: string | null;
  vacationLabel: string | null;
};

export type MonthPlanView = {
  month: string;
  totalMinutes: number;
  exists: boolean;
  shares: MonthShareView[];
  totals: DayTotals;
  tone: ReturnType<typeof totalsTone>;
  leftover: number;
};

export function monthShareViews(
  shares: {
    userId: string;
    name: string;
    minutes: number;
    manual: boolean;
    inTeam: boolean;
    factMin: number | null;
    manualMin?: number;
    autoMin?: number;
    dayPlanMin?: number;
    vacationLabel?: string | null;
  }[],
  final: boolean,
  totalMinutes = 0,
): { shares: MonthShareView[]; totals: DayTotals; tone: ReturnType<typeof totalsTone> } {
  const views: MonthShareView[] = shares.map((s) => {
    const manualMin = s.manualMin ?? 0;
    const autoMin = s.autoMin ?? 0;
    const dayPlanMin = s.dayPlanMin ?? manualMin + autoMin;
    const planMin = countedMonthPlanMin(s.minutes, manualMin, autoMin);
    const t = totals([{ planMin, factMin: s.factMin }]);
    return {
      userId: s.userId,
      name: s.name,
      minutes: s.minutes,
      manual: s.manual,
      inTeam: s.inTeam,
      planMin,
      factMin: s.factMin ?? 0,
      pct: t.pct,
      tone: totalsTone(t, final),
      dayPlanMin,
      manualMin,
      autoMin,
      overrun: isMonthOverrun(manualMin, s.minutes),
      extra: planMin === 0 && (s.factMin ?? 0) > 0,
      overrunHint: monthOverrunHint(manualMin, s.minutes),
      vacationLabel: s.vacationLabel ?? null,
    };
  });
  const counted = projectCountedPlanMin(
    totalMinutes,
    views.map((s) => ({ shareMin: s.minutes, manualMin: s.manualMin, autoMin: s.autoMin })),
  );
  const factMin = views.reduce((s, x) => s + (x.factMin || 0), 0);
  const t = totals([{ planMin: counted, factMin }]);
  // Итог проекта показывает весь факт строк, даже когда плана нет (тогда процента нет — «вне плана»).
  const shown: DayTotals = counted > 0 ? t : { ...t, factMin };
  return { shares: views, totals: shown, tone: totalsTone(shown, final) };
}

export function actorStub(over: Partial<PlanActor> = {}): PlanActor {
  return {
    id: over.id || "u",
    roleCode: over.roleCode || "employee",
    permissions: over.permissions || [],
    pipeDepts: over.pipeDepts || [],
    plannerDepts: over.plannerDepts || [],
    readOnly: over.readOnly,
  };
}
