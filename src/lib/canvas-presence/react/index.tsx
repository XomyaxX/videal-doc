/**
 * React-обёртка (entry `@videal-doc/canvas-presence/react`). Ядро — без React; здесь хуки и DOM-компоненты шапки.
 * Иконки — lucide-react (PLAN §9.8), стили — styles.css на CSS-переменных `--cv-*`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Eye, X } from "lucide-react";
import { createPresence, bindFollowExit, type Presence, type PresenceOptions } from "../core/presence";
import { CursorAnimator, type AnimatorOptions, type Pt } from "../core/interpolate";
import type { AwarenessLike, Peer, PeerUser, PresenceViewport } from "../core/types";

/** Экземпляр ядра на время жизни awareness (null — ещё нет провайдера). */
export function usePresence(awareness: AwarenessLike | null | undefined, opts?: PresenceOptions): Presence | null {
  const [p, setP] = useState<Presence | null>(null);
  const room = opts?.room;
  useEffect(() => {
    if (!awareness) { setP(null); return; }
    const inst = createPresence(awareness, opts);
    setP(inst);
    return () => inst.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awareness, room]);
  return p;
}

/** Участники (без себя). */
export function usePeers(presence: Presence | null): Peer[] {
  const ref = useRef<Peer[]>([]);
  const sub = useMemo(() => (cb: () => void) => {
    if (!presence) return () => {};
    return presence.onPeers((p) => { ref.current = p; cb(); });
  }, [presence]);
  return useSyncExternalStore(sub, () => ref.current, () => ref.current);
}

/** Состояние «следовать» + вьюпорт лидера в колбэк. Esc/колесо/клик по `exitTarget` выключают режим. */
export function useFollow(presence: Presence | null, onViewport: (v: PresenceViewport, leader: Peer) => void, exitTarget?: EventTarget | null) {
  const [following, setFollowing] = useState<string | null>(presence?.following ?? null);
  const [lost, setLost] = useState(false);
  const cb = useRef(onViewport);
  cb.current = onViewport;
  useEffect(() => {
    if (!presence) return;
    const a = presence.onFollowViewport((v, l) => cb.current(v, l));
    const b = presence.onFollowChange((s) => { setFollowing(s.following); setLost(s.reason === "lost"); });
    return () => { a(); b(); };
  }, [presence]);
  useEffect(() => {
    if (!presence || !following) return;
    const t = exitTarget ?? (typeof window !== "undefined" ? window : null);
    return t ? bindFollowExit(t as Window, presence) : undefined;
  }, [presence, following, exitTarget]);
  return {
    following, lost,
    start: (userId: string) => presence?.follow(userId),
    stop: () => presence?.follow(null),
  };
}

/** Позиции курсоров с интерполяцией ≈ 100 мс (rAF); reduced-motion — без неё. Ключ — clientId. */
export function useCursorPositions(peers: Peer[], opts?: AnimatorOptions): ReadonlyMap<string | number, Pt> {
  const anim = useMemo(() => new CursorAnimator(opts), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [pos, setPos] = useState<ReadonlyMap<string | number, Pt>>(() => new Map());
  useEffect(() => { const off = anim.onFrame(setPos); return () => { off(); }; }, [anim]);
  useEffect(() => () => anim.destroy(), [anim]);
  useEffect(() => {
    anim.setTargets(peers.filter((p) => p.cursorVisible && p.cursor).map((p) => [p.clientId, { x: p.cursor!.x, y: p.cursor!.y }] as [number, Pt]));
  }, [anim, peers]);
  return pos;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export interface AvatarsProps {
  users: PeerUser[];
  max?: number;
  following?: string | null;
  onFollow?: (userId: string | null) => void;
  /** Свой userId — показать «за вами следят». */
  meId?: string | null;
  className?: string;
}
/** Аватары в шапке: до 5 + «+N», клик — следовать (повторный — выйти). */
export function PresenceAvatars({ users, max = 5, following, onFollow, meId, className }: AvatarsProps) {
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  const watchers = meId ? users.filter((u) => u.following === meId) : [];
  return (
    <div className={`cv-presence-avatars ${className ?? ""}`} role="group" aria-label="Участники на холсте" data-testid="presence-avatars">
      {shown.map((u) => {
        const active = following === u.user.id;
        return (
          <button
            key={u.user.id}
            type="button"
            className={`cv-presence-avatar${active ? " is-following" : ""}${u.active ? " is-online" : ""}`}
            style={{ "--cv-presence-color": u.user.color } as CSSProperties}
            title={active ? `Вы следуете за: ${u.user.name}. Нажмите, чтобы выйти` : `${u.user.name} — следовать`}
            aria-pressed={active}
            data-testid="presence-avatar"
            data-user-id={u.user.id}
            data-online={u.active ? "true" : "false"}
            onClick={() => onFollow?.(active ? null : u.user.id)}
          >
            {u.user.avatar ? <img src={u.user.avatar} alt="" width={24} height={24} draggable={false} /> : <span aria-hidden="true" className="cv-presence-initials">{initials(u.user.name)}</span>}
            <span className="cv-sr-only">{u.user.name}{u.active ? " (активен)" : ""}</span>
          </button>
        );
      })}
      {rest > 0 ? (
        <span className="cv-presence-more" title={users.slice(max).map((u) => u.user.name).join(", ")} data-testid="presence-more">+{rest}</span>
      ) : null}
      {watchers.length ? (
        <span className="cv-presence-watchers" title={`За вами следят: ${watchers.map((w) => w.user.name).join(", ")}`} data-testid="presence-watchers">
          <Eye size={16} strokeWidth={1.75} aria-hidden="true" /> {watchers.length}
        </span>
      ) : null}
    </div>
  );
}

/** Плашка «Вы следуете за …» + выход (Esc). */
export function FollowBanner({ leader, onStop, children }: { leader: { name: string; color: string } | null; onStop: () => void; children?: ReactNode }) {
  if (!leader) return null;
  return (
    <div className="cv-follow-banner" role="status" aria-live="polite" style={{ "--cv-presence-color": leader.color } as CSSProperties} data-testid="follow-banner">
      <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>Вы следуете за <b>{leader.name}</b></span>
      {children}
      <button type="button" className="cv-follow-exit" onClick={onStop} title="Выйти (Esc)" aria-label="Перестать следовать (Esc)">
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

export type { Presence, Peer, PeerUser, PresenceViewport };
