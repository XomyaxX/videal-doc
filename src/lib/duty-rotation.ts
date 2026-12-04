/**
 * Графики студии: устойчивая ротация (чистые функции, без БД — тестируются отдельно).
 *
 * Раньше человек на день считался формулой roster[индекс % длина], где roster — все подходящие
 * сотрудники по алфавиту. Любое изменение состава меняло длину и порядок, и график перетасовывался
 * целиком. Теперь ротация хранится «эпохами» (таблица DutyEpoch): эпоха = очередь людей `order`
 * и день `startYmd`, с которого она действует; order[0] — кто на очереди в этот день.
 * Человек на день = order[(позиция дня − позиция старта) × шаг % длина].
 *
 * Состав изменился (добавили, уволили, ушёл из ротации) → новая эпоха стартует через FREEZE_DAYS
 * календарных дней: график этих дней остаётся как был. Дальше очередь продолжается с того места,
 * где остановилась прежняя эпоха; новые сотрудники встают в начало очереди, ушедшие исключаются.
 * Пока новая эпоха не началась, ушедшие из состава заменяются поштучно (только их слот).
 */
import { isOfficeWorkday } from "./holiday-days";

export const FREEZE_DAYS = 14;

export type DutyKind = "trash" | "clean";
export type DutyEpoch = { kind: DutyKind; startYmd: string; order: string[] };

// 2001-01-01 — понедельник; от него считаем номера дней и недель непрерывно (без сброса на Новый год).
const BASE_MS = Date.UTC(2001, 0, 1);

function parts(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

export function addDays(ymd: string, days: number) {
  const { y, m, d } = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function dowIso(ymd: string) {
  const { y, m, d } = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

function dayNumber(ymd: string) {
  const { y, m, d } = parts(ymd);
  return Math.round((Date.UTC(y, m - 1, d) - BASE_MS) / 86400000);
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Сколько человек за один слот: мусор — один, уборка — пара. */
export function perSlot(kind: DutyKind) {
  return kind === "trash" ? 1 : 2;
}

/** Календарный день слота: мусор — пн–пт, уборка — вт и пт (праздники тут не учитываются, как и раньше). */
export function isSlotDay(kind: DutyKind, ymd: string) {
  const d = dowIso(ymd);
  return kind === "trash" ? d <= 5 : d === 2 || d === 5;
}

/** Непрерывный номер слота; для не-слотовых дней — номер ближайшего слота слева (для выходных мусора — пятница). */
export function slotPos(kind: DutyKind, ymd: string) {
  const w = Math.floor(dayNumber(ymd) / 7);
  const d = dowIso(ymd);
  if (kind === "trash") return w * 5 + Math.min(d, 5) - 1;
  return w * 2 + (d >= 5 ? 1 : 0);
}

/** Первый календарный день слота с даты включительно. */
export function normalizeStart(kind: DutyKind, ymd: string) {
  let x = ymd;
  while (!isSlotDay(kind, x)) x = addDays(x, 1);
  return x;
}

function mondayOf(ymd: string) {
  return addDays(ymd, -(dowIso(ymd) - 1));
}

// Старая формула (до эпох) — нужна один раз, чтобы стартовая эпоха в точности повторила действующий график.
function isoWeek(ymd: string) {
  const { y, m, d } = parts(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function legacyTrashIndex(ymd: string) {
  return (isoWeek(ymd) - 1) * 5 + Math.min(dowIso(ymd), 5) - 1;
}

export function legacyCleanSlot(ymd: string) {
  return (isoWeek(ymd) - 1) * 2 + (dowIso(ymd) >= 5 ? 1 : 0);
}

export function rotate<T>(list: T[], by: number): T[] {
  if (!list.length) return [];
  const k = mod(by, list.length);
  return [...list.slice(k), ...list.slice(0, k)];
}

export function sortEpochs(epochs: DutyEpoch[]) {
  return [...epochs].sort((a, b) => (a.startYmd < b.startYmd ? -1 : a.startYmd > b.startYmd ? 1 : 0));
}

/** Эпоха, действующая в этот день. До первой эпохи — первая (ротация экстраполируется назад). */
export function epochFor(epochs: DutyEpoch[], ymd: string): DutyEpoch | null {
  if (!epochs.length) return null;
  const sorted = sortEpochs(epochs);
  let cur = sorted[0];
  for (const e of sorted) {
    if (e.startYmd <= ymd) cur = e;
    else break;
  }
  return cur;
}

function startPosition(kind: DutyKind, epoch: DutyEpoch, ymd: string) {
  const steps = slotPos(kind, ymd) - slotPos(kind, epoch.startYmd);
  return mod(steps * perSlot(kind), epoch.order.length);
}

/** Сырые позиции в очереди на день (без учёта ушедших). Пусто, если не слотовый день или очередь пуста. */
export function rawPositions(kind: DutyKind, epochs: DutyEpoch[], ymd: string): { epoch: DutyEpoch; positions: number[] } | null {
  if (!isSlotDay(kind, ymd)) return null;
  const epoch = epochFor(epochs, ymd);
  if (!epoch || !epoch.order.length) return null;
  const n = epoch.order.length;
  const p = startPosition(kind, epoch, ymd);
  if (kind === "trash") return { epoch, positions: [p] };
  if (n === 1) return { epoch, positions: [0] };
  const a = p;
  const b = (p + 1) % n;
  return { epoch, positions: a === b ? [a] : [a, b] };
}

/**
 * Кто на день: id из очереди эпохи; ушедшие из состава (нет в eligible) заменяются только в своём слоте —
 * следующим подходящим по очереди, не равным соседу по дню и, если можно, не равным ближайшим по очереди.
 */
export function assigneesFor(kind: DutyKind, epochs: DutyEpoch[], ymd: string, eligible: ReadonlySet<string>): string[] {
  const raw = rawPositions(kind, epochs, ymd);
  if (!raw) return [];
  const { epoch, positions } = raw;
  const order = epoch.order;
  const n = order.length;
  const per = perSlot(kind);
  const chosen: (string | null)[] = positions.map((pos) => (eligible.has(order[pos]) ? order[pos] : null));
  if (chosen.every((x) => x !== null)) return chosen as string[];
  const start = positions[0];
  const nearby = new Set<string>();
  for (let k = 1; k <= per; k++) {
    nearby.add(order[mod(start - k, n)]);
    nearby.add(order[mod(start + per - 1 + k, n)]);
  }
  positions.forEach((pos, i) => {
    if (chosen[i] !== null) return;
    const taken = new Set(chosen.filter((x): x is string => x !== null));
    const pick = (avoid: Set<string>) => {
      for (let k = 1; k < n; k++) {
        const id = order[(pos + k) % n];
        if (eligible.has(id) && !taken.has(id) && !avoid.has(id)) return id;
      }
      return null;
    };
    chosen[i] = pick(nearby) ?? pick(new Set());
  });
  return [...new Set(chosen.filter((x): x is string => x !== null))];
}

export type SyncPlan =
  | { action: "none" }
  | { action: "create" | "replace"; epoch: DutyEpoch; reason: "bootstrap" | "roster-change"; added: string[]; removed: string[] };

/**
 * Что делать с эпохами, когда состав `eligible` (id по алфавиту) мог измениться.
 * `today` — сегодня по Омску. Чистая функция: запись в БД делает вызывающий.
 */
export function planEpochSync(kind: DutyKind, epochs: DutyEpoch[], eligible: string[], today: string): SyncPlan {
  const sorted = sortEpochs(epochs);
  if (!sorted.length) {
    if (!eligible.length) return { action: "none" };
    // Стартовая эпоха повторяет график «как сейчас», действует с понедельника этой недели.
    const startYmd = normalizeStart(kind, mondayOf(today));
    const idx = kind === "trash" ? legacyTrashIndex(startYmd) : legacyCleanSlot(startYmd) * 2;
    return { action: "create", reason: "bootstrap", epoch: { kind, startYmd, order: rotate(eligible, idx) }, added: [], removed: [] };
  }
  const latest = sorted[sorted.length - 1];
  const have = new Set(latest.order);
  const want = new Set(eligible);
  if (have.size === want.size && [...want].every((id) => have.has(id)) && latest.order.length === have.size) return { action: "none" };

  const startYmd = normalizeStart(kind, addDays(today, FREEZE_DAYS));
  const replace = latest.startYmd >= startYmd;
  const base = replace ? sorted.slice(0, -1) : sorted;
  const prev = epochFor(base.length ? base : sorted, startYmd) as DutyEpoch;
  const cursor = prev.order.length
    ? mod((slotPos(kind, startYmd) - slotPos(kind, prev.startYmd)) * perSlot(kind), prev.order.length)
    : 0;
  const prevSet = new Set(prev.order);
  const kept = rotate(prev.order, cursor).filter((id) => want.has(id));
  const added = eligible.filter((id) => !prevSet.has(id));
  const removed = prev.order.filter((id) => !want.has(id));
  return {
    action: replace ? "replace" : "create",
    reason: "roster-change",
    epoch: { kind, startYmd, order: [...added, ...kept] },
    added,
    removed,
  };
}

/** Первый слот новой эпохи после заморозки — для подсказки на странице. */
export function pendingEpoch(epochs: DutyEpoch[], today: string): { epoch: DutyEpoch; added: string[] } | null {
  const sorted = sortEpochs(epochs);
  const idx = sorted.findIndex((e) => e.startYmd > today);
  if (idx <= 0) return null;
  const prev = new Set(sorted[idx - 1].order);
  return { epoch: sorted[idx], added: sorted[idx].order.filter((id) => !prev.has(id)) };
}

export function isDutyWorkday(ymd: string) {
  return isOfficeWorkday(ymd);
}
