/**
 * План отдела пайплайна по ролям (Максарг): нормы, рабочие дни, факт, права.
 * Чистые функции без БД — их используют сервер, клиент и тесты.
 */
import { daysInMonth, isMonthKey, monthEnd, monthStart } from "@/lib/pipe-month";
import { addYmd } from "@/lib/dates";
import { isYmd, type DayStatus, type PlanActor, canPlanRoles, isSuperadmin } from "@/lib/pipe-day";

export const PIPE_ROLES = ["prompt_director", "director", "concept_artist"] as const;
export type PipeRole = (typeof PIPE_ROLES)[number];

export const PIPE_ROLE_LABEL: Record<PipeRole, string> = {
  prompt_director: "Промт-режиссёр",
  director: "Режиссёр",
  concept_artist: "Концепт-художник",
};

export type RoleUnit = "seconds" | "pictures";
export type DirectorMode = "shared" | "assigned";
export type DirectorPool = "shared" | "split";
export type FactStatus = "submitted" | "confirmed";

export const ROLE_UNIT: Record<PipeRole, RoleUnit> = {
  prompt_director: "seconds",
  director: "seconds",
  concept_artist: "pictures",
};

/** Норма промт-режиссёра по умолчанию: 20 минут готового видео в месяц. */
export const DEFAULT_PROMPT_MINUTES_PER_MONTH = 20;
/** Норма концепт-художника: 17 картинок за рабочий день. */
export const DEFAULT_CONCEPT_PER_WORKDAY = 17;


/** Слоты сопоставления имён, которые владелец ещё должен подтвердить. Без хардкода людей. */
export const ROLE_NAME_SLOTS = [
  { key: "alexander", label: "Александр" },
  { key: "mikhail", label: "Михаил" },
  { key: "kirill", label: "Кирилл" },
  /** Человека ещё нет в CRM: пустой слот, закрепляется когда появится; до того в пул не входит. */
  { key: "denis", label: "Денис (ожидается)" },
] as const;
export type RoleNameSlotKey = (typeof ROLE_NAME_SLOTS)[number]["key"];
export type RoleNameBinding = { userId: string; startsOn?: string };
export type RoleNameMap = Partial<Record<RoleNameSlotKey, RoleNameBinding>>;

export function isRoleNameSlotKey(v: unknown): v is RoleNameSlotKey {
  return ROLE_NAME_SLOTS.some((s) => s.key === v);
}

export function roleNameSlotLabel(key: string): string | null {
  return ROLE_NAME_SLOTS.find((s) => s.key === key)?.label ?? null;
}

/** Разбор nameMapJson. Пустое, мусор и пустой userId → слот не назначен. Чужие ключи отбрасываются. */
export function parseNameMap(raw: unknown): RoleNameMap {
  let src: unknown = raw;
  if (typeof raw === "string") {
    try { src = raw.trim() ? JSON.parse(raw) : {}; } catch { return {}; }
  }
  if (!src || typeof src !== "object" || Array.isArray(src)) return {};
  const out: RoleNameMap = {};
  for (const slot of ROLE_NAME_SLOTS) {
    const row = (src as Record<string, unknown>)[slot.key];
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const userId = String((row as { userId?: unknown }).userId || "").trim();
    if (!userId) continue;
    const startsOn = String((row as { startsOn?: unknown }).startsOn || "").trim();
    out[slot.key] = startsOn ? { userId, startsOn } : { userId };
  }
  return out;
}

export function nameSlotState(map: RoleNameMap, key: RoleNameSlotKey): { status: "unassigned" } | { status: "assigned"; userId: string; startsOn?: string } {
  const b = map[key];
  if (!b?.userId) return { status: "unassigned" };
  return b.startsOn ? { status: "assigned", userId: b.userId, startsOn: b.startsOn } : { status: "assigned", userId: b.userId };
}


/** Настройки плана по ролям отдела (то, что владелец «переключает»). */
export type RoleSettings = {
  directorMode: DirectorMode;
  directorPool: DirectorPool;
  directorFactEnabled: boolean;
  nameMap: RoleNameMap;
};

/** Значения по умолчанию = текущее поведение: общий пул целиком, закрепления нет, факт режиссёра выкл, слоты не назначены. */
export const DEFAULT_ROLE_SETTINGS: RoleSettings = {
  directorMode: "shared",
  directorPool: "shared",
  directorFactEnabled: false,
  nameMap: {},
};

export function readRoleSettings(row: { directorMode?: string | null; directorPool?: string | null; directorFactEnabled?: boolean | null; nameMapJson?: string | null } | null | undefined): RoleSettings {
  return {
    directorMode: row?.directorMode === "assigned" ? "assigned" : "shared",
    directorPool: row?.directorPool === "split" ? "split" : "shared",
    directorFactEnabled: Boolean(row?.directorFactEnabled),
    nameMap: parseNameMap(row?.nameMapJson),
  };
}

/** Применить частичный ввод к текущим настройкам. Неуказанное остаётся как было; мусор отвергается ошибкой. */
export function mergeRoleSettings(was: RoleSettings, input: Record<string, unknown>): { ok: true; settings: RoleSettings } | { ok: false; error: string } {
  const next: RoleSettings = { ...was, nameMap: { ...was.nameMap } };
  if (input.directorMode !== undefined) {
    if (input.directorMode !== "shared" && input.directorMode !== "assigned") return { ok: false, error: "directorMode: shared или assigned" };
    next.directorMode = input.directorMode;
  }
  if (input.directorPool !== undefined) {
    if (input.directorPool !== "shared" && input.directorPool !== "split") return { ok: false, error: "directorPool: shared или split" };
    next.directorPool = input.directorPool;
  }
  if (input.directorFactEnabled !== undefined) {
    if (typeof input.directorFactEnabled !== "boolean") return { ok: false, error: "directorFactEnabled: true или false" };
    next.directorFactEnabled = input.directorFactEnabled;
  }
  if (input.nameMap !== undefined) next.nameMap = parseNameMap(input.nameMap);
  return { ok: true, settings: next };
}

/** Делит пул (секунды или штуки) поровну между режиссёрами; остаток у последних. */
export function splitDirectorPool(total: number, directorCount: number, directorIndex: number): number {
  if (directorCount <= 0) return 0;
  if (directorIndex < 0 || directorIndex >= directorCount) return 0;
  const parts = spreadInt(Math.max(0, Math.round(total)), directorCount);
  return parts[directorIndex] ?? 0;
}

export type RoleNorm = {
  role: PipeRole;
  /** Для промт-режиссёра — минуты в месяц; для концепта — картинки за рабочий день; у режиссёра не используется. */
  amount: number;
  period: "month" | "workday" | "derived_prompt_fact";
  /** Дата, с которой норма действует (включительно). */
  effectiveFrom: string;
};

export type RoleAssign = {
  id: string;
  role: PipeRole;
  userId: string | null;
  name: string;
  startsOn: string;
  endsOn?: string | null;
  /** «уточняется» — владелец ещё не подтвердил, кто это. */
  clarify?: boolean;
  /** Строка-заглушка, человека ещё нет в CRM (Кирилл, Денис). */
  pendingCrm?: boolean;
};

const MAX_FACT_SECONDS = 16 * 60 * 60;

export type ParseMinSec = { ok: true; seconds: number | null } | { ok: false; error: string };

/**
 * Формат мин:сек для готового видео. «20:00» = 20 минут, «0:45» = 45 секунд.
 * Голое число — минуты («20» = 20:00). Пусто → «не внесено».
 */
export function parseMinSec(raw: unknown, max = MAX_FACT_SECONDS): ParseMinSec {
  if (raw === null || raw === undefined) return { ok: true, seconds: null };
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0) return { ok: false, error: "Время — целое число секунд ≥ 0" };
    if (raw > max) return { ok: false, error: `Не больше ${fmtMinSec(max)}` };
    return { ok: true, seconds: raw };
  }
  if (typeof raw !== "string") return { ok: false, error: "Неверное время" };
  const s = raw.trim().toLowerCase().replace(/,/g, ".");
  if (!s) return { ok: true, seconds: null };
  let total: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,3})[:.](\d{2})$/))) {
    const min = Number(m[1]);
    const sec = Number(m[2]);
    if (sec > 59) return { ok: false, error: "Секунды в мин:сек — от 00 до 59" };
    total = min * 60 + sec;
  } else if ((m = s.match(/^(\d{1,4})\s*(?:м|мин|min)?$/))) {
    total = Number(m[1]) * 60;
  } else {
    return { ok: false, error: "Формат мин:сек (например 20:00) или минуты (20)" };
  }
  if (total > max) return { ok: false, error: `Не больше ${fmtMinSec(max)}` };
  return { ok: true, seconds: total };
}

/** 1200 → «20:00», 45 → «0:45», null → «—». */
export function fmtMinSec(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "—";
  const sign = seconds < 0 ? "−" : "";
  const a = Math.abs(Math.round(seconds));
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

export function fmtRoleQty(role: PipeRole, qty: number | null | undefined) {
  if (ROLE_UNIT[role] === "pictures") {
    if (qty === null || qty === undefined) return "—";
    return String(qty);
  }
  return fmtMinSec(qty);
}

/**
 * Шапка планировщика: итог «на подтверждении» по ролям (внесённый, но ещё не подтверждённый лидом факт).
 * Только числа групп, которые экран и так уже отдаёт (без имён и строк). Показывать — только fullView (см. RolePlan).
 * Единицы разные (мин:сек у режиссёров, штуки у концепт-художников), поэтому общую сумму не считаем — по ролям.
 */
export function pendingSummary(
  groups: ReadonlyArray<{ role: PipeRole; label: string; factPending?: number | null; factPendingDay?: number | null }>,
  scope: "month" | "day" = "month",
): { empty: boolean; items: { role: PipeRole; label: string; qty: number; qtyLabel: string }[]; text: string } {
  const val = (g: { factPending?: number | null; factPendingDay?: number | null }) => Number(scope === "day" ? g.factPendingDay : g.factPending) || 0;
  const items = groups
    .filter((g) => val(g) > 0)
    .map((g) => ({ role: g.role, label: g.label, qty: val(g), qtyLabel: fmtRoleQty(g.role, val(g)) }));
  return {
    empty: items.length === 0,
    items,
    text: items.length ? items.map((i) => `${i.label} ${i.qtyLabel}`).join(" · ") : "нет",
  };
}

export function parsePictures(raw: unknown, max = 500): ParseMinSec & { pictures?: number | null } {
  // reuse shape: ok + seconds field used as pictures count for simplicity? Better separate.
  if (raw === null || raw === undefined || raw === "") return { ok: true, seconds: null };
  const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: "Количество — целое число ≥ 0" };
  if (n > max) return { ok: false, error: `Не больше ${max}` };
  return { ok: true, seconds: n };
}

export function isPipeRole(raw: string | null | undefined): raw is PipeRole {
  return (PIPE_ROLES as readonly string[]).includes(String(raw));
}

/** Последняя норма роли, действующая на дату (effectiveFrom ≤ ymd). Закрытый месяц подставляет снимок сам. */
export function normOn(norms: RoleNorm[], role: PipeRole, ymd: string): RoleNorm | null {
  const list = norms
    .filter((n) => n.role === role && n.effectiveFrom <= ymd)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return list[list.length - 1] || null;
}

export function officeWorkdaysInMonth(month: string, isWorkday: (ymd: string) => boolean): string[] {
  if (!isMonthKey(month)) return [];
  return daysInMonth(month).filter((d) => isWorkday(d));
}

/**
 * Личные рабочие дни в месяце: пересечение офисных рабочих дней с периодом назначения,
 * минус больничные / отпуска / отстранения. endsOn — последний день назначения (включительно),
 * например день перед увольнением.
 */
export function personalWorkdays(opts: {
  month: string;
  startsOn: string;
  endsOn?: string | null;
  officeWorkdays: string[];
  awayYmds?: string[];
}): string[] {
  const from = [monthStart(opts.month), opts.startsOn].sort()[1];
  const to = [monthEnd(opts.month), opts.endsOn || monthEnd(opts.month)].sort()[0];
  if (from > to) return [];
  const away = new Set(opts.awayYmds || []);
  return opts.officeWorkdays.filter((d) => d >= from && d <= to && !away.has(d));
}

function spreadInt(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(total / n);
  const rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i >= n - rem ? 1 : 0));
}

/**
 * План промт-режиссёра по рабочим дням ОФИСА (секунды): норма месяца делится по дням накопительным округлением,
 * поэтому любые периоды-части месяца (смена человека в слоте, увольнение) в сумме дают ровно норму — ни секунды не теряется.
 * Смена нормы в середине месяца: серии дней с одной нормой считаются отдельно (итог серии = норма × дни серии / дни офиса).
 */
export function promptOfficeDayPlan(opts: { officeWorkdays: string[]; norms: RoleNorm[] }): Record<string, number> {
  const out: Record<string, number> = {};
  const N = opts.officeWorkdays.length;
  if (!N) return out;
  const segs: { amount: number; days: string[] }[] = [];
  for (const d of opts.officeWorkdays) {
    const n = normOn(opts.norms, "prompt_director", d);
    const amount = n && n.period === "month" ? n.amount : 0;
    const last = segs[segs.length - 1];
    if (last && last.amount === amount) last.days.push(d);
    else segs.push({ amount, days: [d] });
  }
  for (const seg of segs) {
    const total = Math.round((seg.amount * 60 * seg.days.length) / N);
    const m = seg.days.length;
    let prev = 0;
    seg.days.forEach((d, i) => {
      const cum = Math.round((total * (i + 1)) / m);
      out[d] = cum - prev;
      prev = cum;
    });
  }
  return out;
}

/**
 * План промт-режиссёра в секундах: сумма плана по его личным рабочим дням (см. promptOfficeDayPlan).
 * Полный месяц = норма; доля по датам; отстранения/отпуск/больничный и праздники выпадают из дней.
 */
export function promptMonthPlan(opts: {
  month: string;
  startsOn: string;
  endsOn?: string | null;
  norms: RoleNorm[];
  officeWorkdays: string[];
  awayYmds?: string[];
}): { planSeconds: number; perDay: Record<string, number> } {
  const days = personalWorkdays(opts);
  const perDay: Record<string, number> = {};
  if (!opts.officeWorkdays.length || !days.length) return { planSeconds: 0, perDay };
  const office = promptOfficeDayPlan({ officeWorkdays: opts.officeWorkdays, norms: opts.norms });
  let planSeconds = 0;
  for (const d of days) {
    perDay[d] = office[d] ?? 0;
    planSeconds += perDay[d];
  }
  return { planSeconds, perDay };
}

/** Последний день назначения с учётом увольнения (dismissedFrom — первый день без сотрудника, как в плане месяца по User.deletedAt). */
export function effectiveEndsOn(endsOn: string | null | undefined, dismissedFrom: string | null | undefined): string | null {
  if (!dismissedFrom) return endsOn || null;
  const lastDay = addYmd(dismissedFrom, -1);
  if (!endsOn) return lastDay;
  return endsOn < lastDay ? endsOn : lastDay;
}

/**
 * Назначение «аннулировано»: последний день раньше первого (увольнение до начала роли или снятие человека
 * до старта). Такая строка — не период «с 16.12 по 02.12», а несостоявшееся назначение: в плане не показывается,
 * в списке режиссёров/держателей не участвует. Если у неё уже есть факт — не скрываем, чтобы не потерять данные.
 */
export function isAnnulledPeriod(startsOn: string, endsOn: string | null | undefined): boolean {
  return Boolean(endsOn) && (endsOn as string) < startsOn;
}

/** Факт можно вносить только за дни назначения: startsOn ≤ ymd ≤ endsOn. */
export function ymdInAssignPeriod(startsOn: string, endsOn: string | null | undefined, ymd: string): boolean {
  return ymd >= startsOn && (!endsOn || ymd <= endsOn);
}

/** План концепт-художника в картинках: норма за каждый личный рабочий день (со своей effectiveFrom). */
export function conceptMonthPlan(opts: {
  month: string;
  startsOn: string;
  endsOn?: string | null;
  norms: RoleNorm[];
  officeWorkdays: string[];
  awayYmds?: string[];
}): { planPictures: number; perDay: Record<string, number> } {
  const days = personalWorkdays(opts);
  const perDay: Record<string, number> = {};
  let planPictures = 0;
  for (const d of days) {
    const n = normOn(opts.norms, "concept_artist", d);
    const amount = n && n.period === "workday" ? Math.round(n.amount) : 0;
    perDay[d] = amount;
    planPictures += amount;
  }
  return { planPictures, perDay };
}

export type PromptFactPart = { assignId: string; name: string; confirmedQty: number; pendingQty: number };

export function directorPlanFromPromptFacts(opts: {
  mode: DirectorMode;
  /** При mode=shared: shared — каждый видит весь пул (по умолчанию); split — пул делится поровну. */
  pool?: DirectorPool;
  /** Число режиссёров и индекс этого режиссёра (0-based), нужны только при pool=split. */
  directorCount?: number;
  directorIndex?: number;
  parts: PromptFactPart[];
  /** При mode=assigned — id назначений ПР, закреплённых за этим режиссёром. */
  linkedAssignIds?: string[];
  monthTitle?: string;
}): { planSeconds: number; hint: string; poolSeconds: number } {
  const mine = opts.mode === "assigned"
    ? opts.parts.filter((p) => (opts.linkedAssignIds || []).includes(p.assignId))
    : opts.parts;
  const poolSeconds = mine.reduce((s, p) => s + (p.confirmedQty || 0), 0);
  const split = opts.mode === "shared" && opts.pool === "split";
  const count = Math.max(1, opts.directorCount || 1);
  const index = opts.directorIndex ?? 0;
  const planSeconds = split ? splitDirectorPool(poolSeconds, count, index) : poolSeconds;
  const month = opts.monthTitle || "месяц";
  const named = mine.filter((p) => p.confirmedQty > 0);
  const sum = named.map((p) => `${p.name} ${fmtMinSec(p.confirmedQty)}`).join(" + ");
  const pending = mine.reduce((s, p) => s + (p.pendingQty || 0), 0);
  let modeHint: string;
  if (opts.mode === "assigned") {
    modeHint = "Только факт промт-режиссёров, закреплённых за этим режиссёром.";
  } else if (split) {
    modeHint = count === 2
      ? `Пул делится поровну между двумя режиссёрами: этому ${fmtMinSec(planSeconds)} из ${fmtMinSec(poolSeconds)}.`
      : `Пул делится поровну между ${count} режиссёрами: этому ${fmtMinSec(planSeconds)} из ${fmtMinSec(poolSeconds)}.`;
  } else {
    modeHint = "Общий пул — эту цифру видит каждый режиссёр.";
  }
  let hint: string;
  if (!named.length) {
    hint = `План режиссёра равен подтверждённому факту промт-режиссёров за ${month}. Пока подтверждённого факта нет, план 0:00. ${modeHint}`;
  } else if (named.length === 1) {
    hint = `Сумма подтверждённого факта промт-режиссёров за ${month}: ${sum}. ${modeHint}`;
  } else {
    hint = `Сумма подтверждённого факта промт-режиссёров за ${month}: ${sum} = ${fmtMinSec(poolSeconds)}. ${modeHint}`;
  }
  if (pending > 0) hint += ` Ещё не подтверждено: ${fmtMinSec(pending)}.`;
  return { planSeconds, hint, poolSeconds };
}

export type DirectorPeriod = { id: string; startsOn: string; endsOn: string | null };
export type PromptPoolPart = { assignId: string; confirmedQty: number; startsOn: string; endsOn: string | null };
export type DirectorLinkPeriod = { directorId: string; promptId: string; startsOn: string; endsOn: string | null };

/** Целые доли, сумма которых ровно target: floor + наибольшие остатки (при равенстве — по порядку). */
export function largestRemainder(exact: number[], target: number): number[] {
  const norm = exact.map((x) => Math.round(x * 1e6) / 1e6);
  const out = norm.map((x) => Math.floor(x));
  let rest = target - out.reduce((a, b) => a + b, 0);
  const order = norm.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest--) out[order[k].i] += 1;
  return out;
}

/**
 * Пул режиссёров с учётом дат (решение владельца: пропорционально датам назначения и ПР, и режиссёров).
 * Модель: подтверждённый факт каждого ПР раскладывается поровну на рабочие дни офиса его периода в месяце
 * (fact / дней ПР); в каждый день эту долю получают режиссёры, чьё назначение (с учётом увольнения) покрывает день:
 *  - shared/shared — каждый присутствующий режиссёр целиком (общий пул: у всех одна цифра, если все были весь месяц);
 *  - shared/split — поровну между присутствующими в этот день; сумма долей = пулу дней, когда был хоть один режиссёр;
 *  - assigned — только по закреплениям (PipeRoleLink), действующим в этот день (startsOn/endsOn), целиком.
 * Отсутствия режиссёра (отпуск/отстранение) долю не меняют — только даты назначения и увольнение.
 * Округление: в split — наибольшие остатки (сумма = целому), иначе — до секунды/штуки у каждого.
 */
export function directorPoolShares(opts: {
  mode: DirectorMode;
  pool: DirectorPool;
  officeWorkdays: string[];
  directors: DirectorPeriod[];
  parts: PromptPoolPart[];
  links?: DirectorLinkPeriod[];
}): { shares: Record<string, number>; poolSeconds: number; distributed: number; presentDays: Record<string, number> } {
  const days = opts.officeWorkdays;
  const poolSeconds = opts.parts.reduce((s, p) => s + Math.max(0, p.confirmedQty || 0), 0);
  const exact = new Map<string, number>(opts.directors.map((d) => [d.id, 0]));
  const presentDays: Record<string, number> = {};
  for (const d of opts.directors) presentDays[d.id] = days.filter((y) => ymdInAssignPeriod(d.startsOn, d.endsOn, y)).length;
  let covered = 0;
  for (const p of opts.parts) {
    const qty = Math.max(0, p.confirmedQty || 0);
    if (!qty) continue;
    let pDays = days.filter((y) => ymdInAssignPeriod(p.startsOn, p.endsOn, y));
    if (!pDays.length) pDays = days.length ? [...days] : []; // факт вне дней офиса (крайний случай) — по всему месяцу
    if (!pDays.length) continue;
    const perDay = qty / pDays.length;
    for (const y of pDays) {
      const present = opts.directors.filter((d) => ymdInAssignPeriod(d.startsOn, d.endsOn, y));
      if (opts.mode === "assigned") {
        for (const d of present) {
          const linked = (opts.links || []).some((l) => l.directorId === d.id && l.promptId === p.assignId && ymdInAssignPeriod(l.startsOn, l.endsOn, y));
          if (linked) exact.set(d.id, (exact.get(d.id) || 0) + perDay);
        }
        continue;
      }
      if (!present.length) continue;
      covered += perDay;
      const share = opts.pool === "split" ? perDay / present.length : perDay;
      for (const d of present) exact.set(d.id, (exact.get(d.id) || 0) + share);
    }
  }
  const ids = opts.directors.map((d) => d.id);
  const shares: Record<string, number> = {};
  if (opts.mode === "shared" && opts.pool === "split") {
    const target = Math.round(Math.round(covered * 1e6) / 1e6);
    const ints = largestRemainder(ids.map((id) => exact.get(id) || 0), target);
    ids.forEach((id, i) => (shares[id] = ints[i]));
  } else {
    for (const id of ids) shares[id] = Math.round(Math.round((exact.get(id) || 0) * 1e6) / 1e6);
  }
  const distributed = opts.mode === "shared" && opts.pool !== "split"
    ? Math.round(Math.round(covered * 1e6) / 1e6)
    : ids.reduce((s, id) => s + shares[id], 0);
  return { shares, poolSeconds, distributed, presentDays };
}

export function monthPct(plan: number, fact: number | null): number | null {
  if (plan <= 0) return null;
  return Math.round(((fact || 0) / plan) * 100);
}

export function roleTone(plan: number, fact: number | null, closed: boolean): DayStatus | "none" {
  if (plan <= 0 && (fact === null || fact === 0)) return "noplan";
  if (plan <= 0 && (fact || 0) > 0) return "extra";
  if (fact === null) return closed ? "missed" : "empty";
  if (fact > plan) return "over";
  if (fact === plan) return "done";
  if (closed) return "missed";
  return "progress";
}

export function canSubmitRoleFact(actor: PlanActor, opts: {
  dept: string;
  targetUserId: string | null;
  pendingCrm?: boolean;
  /** Неназначенный слот имени (Александр/Михаил/Кирилл). */
  unassigned?: boolean;
  role?: PipeRole;
  /** По умолчанию выкл: режиссёры свой факт не вносят. */
  directorFactEnabled?: boolean;
  confirmed: boolean;
  locked: boolean;
  ymd: string;
  today: string;
}) {
  if (actor.readOnly) return false;
  if (opts.pendingCrm || opts.unassigned || !opts.targetUserId) return false;
  if (opts.role === "director" && !opts.directorFactEnabled) return false;
  if (opts.locked || opts.confirmed) return false;
  if (opts.ymd > opts.today) return false;
  if (canPlanRoles(actor, opts.dept)) return true;
  return opts.targetUserId === actor.id;
}

export function canConfirmRoleFact(actor: PlanActor, opts: { dept: string; locked: boolean; pendingCrm?: boolean }) {
  if (actor.readOnly || opts.locked || opts.pendingCrm) return false;
  return canPlanRoles(actor, opts.dept);
}

export function canCloseRoleMonth(actor: PlanActor, opts: { dept: string; locked: boolean }) {
  if (actor.readOnly || opts.locked) return false;
  return canPlanRoles(actor, opts.dept);
}

/** Разблокировать месяц может только админ (и суперадмин). */
export function canUnlockRoleMonth(actor: { roleCode: string; readOnly?: boolean }, opts: { locked: boolean }) {
  if (actor.readOnly || !opts.locked) return false;
  return isSuperadmin(actor) || actor.roleCode === "admin";
}

export type PendingCloseItem = { name: string; ymd: string; qtyLabel: string; roleLabel: string };

/**
 * Закрытие месяца при неподтверждённых фактах требует явного confirmPending.
 * Без него сервер отказывает; UI показывает диалог со списком.
 */
export function closeMonthError(opts: { pending: PendingCloseItem[]; confirmPending?: boolean }): string | null {
  if (!opts.pending.length) return null;
  if (opts.confirmPending) return null;
  const n = opts.pending.length;
  const noun = n === 1 ? "неподтверждённая запись" : n < 5 ? "неподтверждённые записи" : "неподтверждённых записей";
  return `Нельзя закрыть месяц: есть ${n} ${noun}. Подтвердите закрытие явно или сначала подтвердите факты.`;
}

export { isMonthKey, monthStart, monthEnd, daysInMonth, isYmd };

export type RoleRow = {
  assignId: string;
  role: PipeRole;
  roleLabel: string;
  userId: string | null;
  name: string;
  shortName: string;
  clarify: boolean;
  pendingCrm: boolean;
  unassigned: boolean;
  slotKey?: RoleNameSlotKey;
  startsOn: string;
  endsOn: string | null;
  note: string;
  plan: number;
  fact: number | null;
  factConfirmed: number;
  factPending: number;
  /** Неподтверждённое только за выбранный день (ymd плана). */
  factPendingDay?: number;
  pct: number | null;
  tone: DayStatus | "none";
  unit: RoleUnit;
  planLabel: string;
  factLabel: string;
  hint: string | null;
  awayLabel: string | null;
  canSubmit: boolean;
  canConfirm: boolean;
  pendingDays: { ymd: string; qty: number; qtyLabel: string; comment: string }[];
  perDay?: Record<string, number>;
  todayPlan?: number;
  todayFact?: number | null;
  todayStatus?: FactStatus | null;
  todayComment?: string;
  /** Подтверждённый факт ПР за этот день (пул дня для режиссёра). */
  dayPool?: number;
  /** Подтверждённый факт ПР за месяц (пул месяца для режиссёра). */
  monthPool?: number;
  dayPoolLabel?: string;
  monthPoolLabel?: string;
  /** Ориентир для режиссёра: возможный объём = сумма планов ПР его пула (assigned — только закреплённых за ним). На план и % не влияет. */
  possibleQty?: number;
  possibleLabel?: string;
};

/** Подсказка «возможного объёма» режиссёра. Расчёт — pipe-roles-server (possibleQtyFor), здесь только текст. */
export function possibleTitle(mode: DirectorMode): string {
  return mode === "assigned" ? "сумма планов закреплённых ПР" : "сумма планов всех ПР";
}

export type RoleNormView = RoleNorm & { id: string; unit: string };
export type RoleAuditItem = { at: string; action: string; who: string; details: string };

export type RoleGroupView = {
  role: PipeRole;
  label: string;
  rows: RoleRow[];
  plan: number;
  /** Подтверждённый факт (основной; % считается от него). null — фактов ещё нет. */
  fact: number | null;
  /** Внесено, но не подтверждено лидом — показывается отдельной пометкой. */
  factPending?: number;
  /** Неподтверждённое только за выбранный день. */
  factPendingDay?: number;
  pct: number | null;
  tone: DayStatus | "none";
  unit: RoleUnit;
  planLabel: string;
  factLabel: string;
};

export type RolePlanPayload = {
  dept: string;
  deptLabel: string;
  /** Отделы, доступные на экране плана (роль + план дня). Для переключателя, если их несколько. */
  depts?: { code: string; label: string }[];
  month: string;
  ymd: string;
  today: string;
  locked: boolean;
  directorMode: DirectorMode;
  directorPool: DirectorPool;
  directorFactEnabled: boolean;
  nameMap: RoleNameMap;
  nameSlots: { key: RoleNameSlotKey; label: string; userId: string | null; userName: string | null }[];
  canPlan: boolean;
  canClose: boolean;
  canUnlock: boolean;
  groups: RoleGroupView[];
  norms: RoleNormView[];
  pendingConfirm: { assignId: string; name: string; role: PipeRole; ymd: string; qtyLabel: string; comment: string; factId: string }[];
  audit: RoleAuditItem[];
  me: string;
  assignCandidates?: { id: string; name: string }[];
  /** Видит ли зритель весь отдел (лид/планировщик/админ). Сотрудник видит свои строки и итоги групп. */
  fullView?: boolean;
  /** Закрепления режиссёр → ПР (режим assigned), только для fullView. */
  links?: { id: string; directorAssignId: string; promptAssignId: string; startsOn: string; endsOn: string | null }[];
};
