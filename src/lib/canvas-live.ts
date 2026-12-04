/**
 * Мудборд (engine=excalidraw): «живое» присутствие и версия сцены без WebSocket.
 * Клиент раз в ~0,5 с (есть соавторы) / ~1,5 с (один) шлёт POST /api/canvas/:id/live: указатель, выделение.
 * Ответ: текущая версия сцены (CanvasFile.version) и соавторы на этом файле → если версия выросла, клиент
 * забирает /doc и сливает (reconcileElements), а указатели/выделения соавторов рисует Excalidraw (collaborators).
 * Обычный HTTP: проходит через nginx 51, Timeweb и туннель без Upgrade. Хранилище — память процесса CRM
 * (один процесс next start), на globalThis — один экземпляр на все маршруты; после рестарта CRM заполняется за ~1 с.
 */
export const LIVE_TTL_MS = 6_000;
export const LIVE_MAX_SELECTED = 200;
export const LIVE_MAX_PEERS_PER_FILE = 50;

export type LivePointer = { x: number; y: number; tool: "pointer" | "laser" };
/** 13.11 (п.5 «следовать за»): что видит участник — центр вьюпорта в координатах сцены и зум (0.1…30). */
export type LiveViewport = { cx: number; cy: number; zoom: number };
export type LivePeer = {
  tab: string;
  userId: string;
  name: string;
  pointer: LivePointer | null;
  button: "up" | "down";
  selected: string[];
  editing: boolean;
  viewport: LiveViewport | null;
  /** userId, за кем следует эта вкладка (для бейджа «за вами следят»). */
  following: string | null;
  avatar: string | null;
  seenAt: number;
};
export type LiveInput = {
  tab?: unknown;
  pointer?: unknown;
  button?: unknown;
  selected?: unknown;
  editing?: unknown;
  leave?: unknown;
  viewport?: unknown;
  following?: unknown;
};
export type ParsedLiveInput = {
  tab: string;
  pointer: LivePointer | null;
  button: "up" | "down";
  selected: string[];
  editing: boolean;
  leave: boolean;
  viewport: LiveViewport | null;
  following: string | null;
};

type Hub = Map<string, Map<string, LivePeer>>;
const g = globalThis as unknown as { __vdCanvasLiveHub?: Hub };
function hub(): Hub {
  if (!g.__vdCanvasLiveHub) g.__vdCanvasLiveHub = new Map();
  return g.__vdCanvasLiveHub;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7 ? v : null);

/** Разбор тела от браузера: только ожидаемые поля и типы; имя и userId — с сервера (сессия), не из запроса. */
export function parseLiveInput(raw: LiveInput | null): ParsedLiveInput | null {
  if (!raw || typeof raw !== "object") return null;
  const tab = typeof raw.tab === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(raw.tab) ? raw.tab : null;
  if (!tab) return null;
  let pointer: LivePointer | null = null;
  if (raw.pointer && typeof raw.pointer === "object") {
    const p = raw.pointer as Record<string, unknown>;
    const x = num(p.x);
    const y = num(p.y);
    if (x !== null && y !== null) pointer = { x, y, tool: p.tool === "laser" ? "laser" : "pointer" };
  }
  const selected = Array.isArray(raw.selected)
    ? raw.selected.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 64).slice(0, LIVE_MAX_SELECTED)
    : [];
  let viewport: LiveViewport | null = null;
  if (raw.viewport && typeof raw.viewport === "object") {
    const v = raw.viewport as Record<string, unknown>;
    const cx = num(v.cx);
    const cy = num(v.cy);
    const zoom = num(v.zoom);
    if (cx !== null && cy !== null && zoom !== null && zoom >= 0.1 && zoom <= 30) viewport = { cx, cy, zoom };
  }
  const following = typeof raw.following === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.following) ? raw.following : null;
  return {
    tab,
    pointer,
    button: raw.button === "down" ? "down" : "up",
    selected,
    editing: raw.editing === true,
    leave: raw.leave === true,
    viewport,
    following,
  };
}

function prune(fileId: string, now: number) {
  const peers = hub().get(fileId);
  if (!peers) return;
  for (const [k, p] of peers) if (now - p.seenAt > LIVE_TTL_MS) peers.delete(k);
  if (!peers.size) hub().delete(fileId);
}

/** Отметиться на файле и получить остальных (свою вкладку не возвращаем; вторую вкладку того же сотрудника — да). */
export function livePing(
  fileId: string,
  user: { id: string; name: string; avatar?: string | null },
  input: ParsedLiveInput,
  now = Date.now(),
): LivePeer[] {
  const h = hub();
  prune(fileId, now);
  let peers = h.get(fileId);
  const key = `${user.id}:${input.tab}`;
  if (input.leave) {
    peers?.delete(key);
    if (peers && !peers.size) h.delete(fileId);
  } else {
    if (!peers) {
      peers = new Map();
      h.set(fileId, peers);
    }
    if (peers.has(key) || peers.size < LIVE_MAX_PEERS_PER_FILE) {
      peers.set(key, {
        tab: input.tab,
        userId: user.id,
        name: user.name,
        pointer: input.pointer,
        button: input.button,
        selected: input.selected,
        editing: input.editing,
        viewport: input.viewport,
        following: input.following,
        avatar: user.avatar ?? null,
        seenAt: now,
      });
    }
  }
  return [...(h.get(fileId)?.values() ?? [])].filter((p) => !(p.userId === user.id && p.tab === input.tab));
}

/** Сколько сейчас на файле (для тестов/диагностики). */
export function livePeersCount(fileId: string, now = Date.now()) {
  prune(fileId, now);
  return hub().get(fileId)?.size ?? 0;
}

/**
 * Ревизия комментариев файла (п.6): растёт при каждой записи комментария; клиент мудборда видит её в ответе /live
 * и сразу перечитывает комментарии (вместо опроса раз в 10–30 с). Память процесса, после рестарта — с нуля (клиент
 * сравнивает только с прошлым ответом).
 */
const gr = globalThis as unknown as { __vdCanvasCommentsRev?: Map<string, number> };
function revs() {
  if (!gr.__vdCanvasCommentsRev) gr.__vdCanvasCommentsRev = new Map();
  return gr.__vdCanvasCommentsRev;
}
export function bumpCommentsRev(fileId: string) {
  const m = revs();
  m.set(fileId, (m.get(fileId) ?? 0) + 1);
  if (m.size > 5000) m.delete(m.keys().next().value as string);
}
export function commentsRev(fileId: string) {
  return revs().get(fileId) ?? 0;
}

/** Для тестов. */
export function liveReset() {
  hub().clear();
  revs().clear();
}
