/**
 * Ядро присутствия без React (SCHEMA v1.2 §2.4).
 *  • setCursor/setSelection/setViewport/follow/setDrag → одно awareness-сообщение не чаще 25 мс (сервер режет > 40/с),
 *    каждое поле — со своей частотой (cursor 20 Гц, selection 10 Гц, viewport 5 Гц, drag 30 Гц) и только при изменении;
 *    null для cursor/drag уходит сразу (вкладка ушла / drop).
 *  • Состояние сливается с текущим локальным (`{...getLocalState(), ...поля}`) — не затирает `drag`, который пишет
 *    текущий DesignSync.setDrag (onPeerDrags продолжает работать), и `user` от CanvasConnection.
 *  • onPeers — список участников (без себя), с признаком cursorVisible (скрытие через 30 с без движения).
 *  • follow(userId) — «следовать за»: колбэк onFollowViewport на каждый новый вьюпорт лидера; лидер ушёл → follow(null) + onFollowLost.
 */
import { colorForUser } from "./color";
import { realClock, type Clock } from "./clock";
import { CURSOR_HIDE_MS, MIN_MESSAGE_GAP_MS, RATES, SELECTION_MAX, type RateField } from "./rates";
import type { AwarenessLike, Peer, PeerUser, PresenceCursor, PresenceDrag, PresenceViewport } from "./types";

export interface PresenceOptions {
  /** «doc» — дизайн (есть drag), «presence» — мудборд (drag не шлём, сервер его всё равно отбросит). */
  room?: "doc" | "presence";
  clock?: Clock;
  hideAfterMs?: number;
  /** Свои частоты (мс), по умолчанию §2.4. */
  rates?: Partial<Record<RateField, number>>;
}

export interface Presence {
  setCursor(pt: PresenceCursor | null): void;
  setSelection(ids: readonly string[]): void;
  setViewport(v: PresenceViewport | null): void;
  /** null — выйти из режима «следовать». */
  follow(userId: string | null): void;
  /** Совместимо с DesignSync.setDrag (v1.1.3): ≤ 30 Гц, null — сразу. */
  setDrag(d: PresenceDrag | null): void;
  readonly following: string | null;
  peers(): Peer[];
  /** Участники по пользователям (для аватаров): одна запись на user.id. */
  users(): PeerUser[];
  /** Кто следует за мной (userId). */
  followers(): PeerUser[];
  onPeers(cb: (peers: Peer[]) => void): () => void;
  onFollowViewport(cb: (v: PresenceViewport, leader: Peer) => void): () => void;
  onFollowChange(cb: (state: { following: string | null; reason: "start" | "stop" | "lost" }) => void): () => void;
  /** Немедленно отправить отложенное (перед закрытием вкладки и т.п.). */
  flush(): void;
  destroy(): void;
}

type Field = "cursor" | "selection" | "selectionMore" | "viewport" | "following" | "drag";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const round = (v: number) => Math.round(v * 100) / 100;

export function createPresence(awareness: AwarenessLike, opts: PresenceOptions = {}): Presence {
  const clock = opts.clock ?? realClock;
  const rates: Record<RateField, number> = { ...RATES, ...(opts.rates ?? {}) };
  const hideAfter = opts.hideAfterMs ?? CURSOR_HIDE_MS;
  const room = opts.room ?? "doc";

  // ---------- отправка ----------
  const pending = new Map<Field, unknown>();
  const lastSentVal = new Map<Field, unknown>();
  const lastSentAt = new Map<RateField, number>();
  let lastMsgAt = -Infinity;
  let timer: unknown = null;
  let destroyed = false;
  let following: string | null = null;

  const rateOf = (f: Field): RateField => (f === "selectionMore" ? "selection" : (f as RateField));
  const dueAt = (f: Field) => (lastSentAt.get(rateOf(f)) ?? -Infinity) + rates[rateOf(f)];

  function send(fields: Field[]) {
    if (!fields.length) return;
    const now = clock.now();
    const patch: Record<string, unknown> = {};
    for (const f of fields) {
      patch[f] = pending.get(f);
      lastSentVal.set(f, pending.get(f));
      lastSentAt.set(rateOf(f), now);
      pending.delete(f);
    }
    if (!("selectionMore" in patch) && "selection" in patch) patch.selectionMore = undefined;
    lastMsgAt = now;
    const cur = awareness.getLocalState() ?? {};
    const next: Record<string, unknown> = { ...cur, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    awareness.setLocalState(next);
  }

  function schedule() {
    if (destroyed || timer !== null || !pending.size) return;
    const now = clock.now();
    let at = Infinity;
    for (const f of pending.keys()) at = Math.min(at, dueAt(f));
    at = Math.max(at, lastMsgAt + MIN_MESSAGE_GAP_MS);
    timer = clock.setTimeout(tick, Math.max(0, at - now));
  }
  function tick() {
    timer = null;
    if (destroyed) return;
    const now = clock.now();
    send([...pending.keys()].filter((f) => dueAt(f) <= now + 0.5));
    schedule();
  }
  function put(f: Field, v: unknown, immediate = false) {
    if (destroyed) return;
    if (same(v, pending.has(f) ? pending.get(f) : lastSentVal.get(f))) return; // без изменений — не шлём
    if (pending.has(f) && same(v, lastSentVal.get(f))) { pending.delete(f); return; } // вернулось к отправленному
    pending.set(f, v);
    if (immediate) {
      if (timer !== null) { clock.clearTimeout(timer); timer = null; }
      send([...pending.keys()].filter((k) => k === f || dueAt(k) <= clock.now())); // заодно — всё, что уже можно
      schedule();
      return;
    }
    const now = clock.now();
    if (timer === null && dueAt(f) <= now && lastMsgAt + MIN_MESSAGE_GAP_MS <= now) {
      send([...pending.keys()].filter((k) => dueAt(k) <= now));
    }
    schedule();
  }

  // ---------- приём ----------
  const cursorAt = new Map<number, { key: string; at: number }>();
  const peerListeners = new Set<(p: Peer[]) => void>();
  const followListeners = new Set<(v: PresenceViewport, leader: Peer) => void>();
  const followChange = new Set<(s: { following: string | null; reason: "start" | "stop" | "lost" }) => void>();
  let lastPeersKey = "";
  let hideTimer: unknown = null;
  let lastFollowVp = "";

  function readPeers(): Peer[] {
    const now = clock.now();
    const out: Peer[] = [];
    awareness.getStates().forEach((raw, clientId) => {
      if (clientId === awareness.clientID || !raw) return;
      const s = raw as Record<string, unknown>;
      const u = s.user as Peer["user"] | undefined;
      if (!u || typeof u.id !== "string") return;
      const c = s.cursor as PresenceCursor | null | undefined;
      const cursor = c && Number.isFinite(c.x) && Number.isFinite(c.y) ? c : null;
      const key = cursor ? `${cursor.x},${cursor.y},${cursor.pageId ?? ""}` : "";
      const rec = cursorAt.get(clientId);
      if (!rec || rec.key !== key) cursorAt.set(clientId, { key, at: now });
      const at = cursorAt.get(clientId)!.at;
      const sel = Array.isArray(s.selection) ? (s.selection as unknown[]).filter((x): x is string => typeof x === "string") : [];
      const d = s.drag as PresenceDrag | null | undefined;
      out.push({
        clientId,
        user: { id: u.id, name: String(u.name ?? ""), color: typeof u.color === "string" ? u.color : colorForUser(u.id), avatar: typeof u.avatar === "string" ? u.avatar : null },
        cursor,
        cursorVisible: !!cursor && now - at < hideAfter,
        cursorAt: at,
        selection: sel,
        selectionMore: typeof s.selectionMore === "number" ? s.selectionMore : 0,
        viewport: (s.viewport as PresenceViewport | null | undefined) ?? null,
        following: typeof s.following === "string" ? s.following : null,
        drag: d && Array.isArray(d.nodeIds) && Number.isFinite(d.dx) && Number.isFinite(d.dy) ? d : null,
      });
    });
    for (const id of [...cursorAt.keys()]) if (!awareness.getStates().has(id)) cursorAt.delete(id);
    return out.sort((a, b) => a.user.name.localeCompare(b.user.name, "ru") || a.clientId - b.clientId);
  }

  function scheduleHide(peers: Peer[]) {
    if (hideTimer !== null) { clock.clearTimeout(hideTimer); hideTimer = null; }
    const now = clock.now();
    let next = Infinity;
    for (const p of peers) if (p.cursorVisible) next = Math.min(next, p.cursorAt + hideAfter);
    if (next < Infinity) hideTimer = clock.setTimeout(() => { hideTimer = null; emit(); }, Math.max(0, next - now) + 1);
  }

  function leader(peers: Peer[]): Peer | undefined {
    if (!following) return undefined;
    // несколько вкладок лидера — первая с viewport, иначе первая (см. STATUS Q5)
    const cands = peers.filter((p) => p.user.id === following);
    return cands.find((p) => p.viewport) ?? cands[0];
  }

  function emit() {
    if (destroyed) return;
    const peers = readPeers();
    scheduleHide(peers);
    const key = JSON.stringify(peers.map((p) => [p.clientId, p.user, p.cursor, p.cursorVisible, p.selection, p.selectionMore, p.viewport, p.following, p.drag]));
    if (key !== lastPeersKey) {
      lastPeersKey = key;
      for (const l of peerListeners) l(peers);
    }
    if (following) {
      const L = leader(peers);
      if (!L) { stopFollow("lost"); return; }
      if (L.viewport) {
        const vk = JSON.stringify(L.viewport);
        if (vk !== lastFollowVp) { lastFollowVp = vk; for (const l of followListeners) l(L.viewport, L); }
      }
    }
  }
  const onChange = () => emit();
  awareness.on("change", onChange);

  function stopFollow(reason: "stop" | "lost") {
    if (!following) return;
    following = null;
    lastFollowVp = "";
    put("following", null, true);
    for (const l of followChange) l({ following: null, reason });
  }

  const api: Presence = {
    setCursor(pt) {
      if (pt === null) return put("cursor", null, true);
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
      const v: PresenceCursor = { x: round(pt.x), y: round(pt.y) };
      if (pt.pageId && ID_RE.test(pt.pageId)) v.pageId = pt.pageId;
      put("cursor", v);
    },
    setSelection(ids) {
      const uniq = [...new Set(ids.filter((x) => typeof x === "string" && ID_RE.test(x)))];
      const more = Math.max(0, uniq.length - SELECTION_MAX);
      put("selection", uniq.slice(0, SELECTION_MAX));
      if (more || lastSentVal.get("selectionMore") || pending.has("selectionMore")) put("selectionMore", more || undefined);
    },
    setViewport(v) {
      if (v === null) return put("viewport", null);
      if (![v.x, v.y, v.zoom, v.w, v.h].every(Number.isFinite) || v.zoom <= 0 || v.w <= 0 || v.h <= 0) return;
      const o: PresenceViewport = { x: round(v.x), y: round(v.y), zoom: Math.round(v.zoom * 1000) / 1000, w: round(v.w), h: round(v.h) };
      if (v.pageId && ID_RE.test(v.pageId)) o.pageId = v.pageId;
      put("viewport", o);
    },
    follow(userId) {
      if (userId === following) return;
      if (userId === null) return stopFollow("stop");
      following = userId;
      lastFollowVp = "";
      put("following", userId, true);
      for (const l of followChange) l({ following: userId, reason: "start" });
      emit();
    },
    setDrag(d) {
      if (room === "presence") return; // мудборд — без drag (§2.4)
      if (d === null) return put("drag", null, true);
      const ids = d.nodeIds.filter((x) => ID_RE.test(x)).slice(0, 1000);
      if (!ids.length || !Number.isFinite(d.dx) || !Number.isFinite(d.dy)) return;
      put("drag", { nodeIds: ids, dx: Math.round(d.dx * 10) / 10, dy: Math.round(d.dy * 10) / 10 });
    },
    get following() { return following; },
    peers: () => readPeers(),
    users() {
      const m = new Map<string, PeerUser>();
      for (const p of readPeers()) {
        const e = m.get(p.user.id);
        if (e) { e.clientIds.push(p.clientId); e.following ||= p.following; e.active ||= p.cursorVisible; }
        else m.set(p.user.id, { user: p.user, clientIds: [p.clientId], following: p.following, active: p.cursorVisible });
      }
      return [...m.values()];
    },
    followers() {
      const me = (awareness.getLocalState()?.user as { id?: string } | undefined)?.id;
      return me ? api.users().filter((u) => u.following === me) : [];
    },
    onPeers(cb) { peerListeners.add(cb); cb(readPeers()); return () => peerListeners.delete(cb); },
    onFollowViewport(cb) { followListeners.add(cb); return () => followListeners.delete(cb); },
    onFollowChange(cb) { followChange.add(cb); return () => followChange.delete(cb); },
    flush() {
      if (timer !== null) { clock.clearTimeout(timer); timer = null; }
      send([...pending.keys()]);
    },
    destroy() {
      if (destroyed) return;
      api.flush();
      destroyed = true;
      if (hideTimer !== null) clock.clearTimeout(hideTimer);
      awareness.off("change", onChange);
      peerListeners.clear(); followListeners.clear(); followChange.clear();
    },
  };
  return api;
}

/** Выход из «следовать» по своему действию: Esc, колесо, нажатие указателя, клавиши навигации. Возвращает отписку. */
export function bindFollowExit(target: { addEventListener: EventTarget["addEventListener"]; removeEventListener: EventTarget["removeEventListener"] }, presence: Pick<Presence, "follow" | "following">): () => void {
  const stop = () => { if (presence.following) presence.follow(null); };
  const onKey = (e: Event) => {
    const k = (e as KeyboardEvent).key;
    if (k === "Escape" || k === " " || k.startsWith("Arrow") || k === "+" || k === "-" || k === "=") stop();
  };
  const evs: [string, EventListener][] = [["keydown", onKey], ["wheel", stop], ["pointerdown", stop], ["touchstart", stop]];
  for (const [e, f] of evs) target.addEventListener(e, f, { passive: true } as AddEventListenerOptions);
  return () => { for (const [e, f] of evs) target.removeEventListener(e, f); };
}
