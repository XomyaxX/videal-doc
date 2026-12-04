"use client";

/** Презентационные части комнаты созвона (редизайн по образцу Meet/Zoom). Логики WebRTC здесь нет. */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronUp, Hand, Mic, MicOff } from "lucide-react";
import { nameInitials } from "@/lib/meet-layout";

type SinkEl = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };

const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1724]";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/** Круглая кнопка панели звонка. tone: обычная / выключено (красная) / активна (золото) / опасная. */
export function CtrlButton({
  label,
  tone = "default",
  pressed,
  onClick,
  children,
  testId,
  badge,
  className,
  disabled,
  wide,
  showFrom,
}: {
  label: string;
  tone?: "default" | "off" | "active" | "danger";
  pressed?: boolean;
  onClick?: () => void;
  children: ReactNode;
  testId?: string;
  badge?: number | string;
  className?: string;
  disabled?: boolean;
  wide?: boolean;
  /** С какой ширины показывать (на телефоне кнопка скрыта). */
  showFrom?: "sm" | "md";
}) {
  const toneCls =
    tone === "off"
      ? "bg-bad text-white hover:bg-[color-mix(in_srgb,var(--bad)_85%,#fff)]"
      : tone === "active"
        ? "bg-gold-2 text-[#16324f] hover:bg-[color-mix(in_srgb,var(--gold-2)_85%,#fff)]"
        : tone === "danger"
          ? "bg-bad text-white hover:bg-[color-mix(in_srgb,var(--bad)_85%,#fff)]"
          : "bg-white/10 text-white hover:bg-white/20";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        showFrom === "sm" ? "hidden sm:inline-flex" : showFrom === "md" ? "hidden md:inline-flex" : "inline-flex",
        "relative h-11 shrink-0 items-center justify-center gap-2 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 md:h-12",
        wide ? "px-4 md:px-5" : "w-11 md:w-12",
        toneCls,
        RING,
        className,
      )}
    >
      {children}
      {badge ? (
        <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-gold-2 px-1 text-[10px] font-bold leading-[18px] text-[#16324f]">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/** Всплывающее меню над кнопкой: закрывается по клику вне и Esc. */
export function Popover({
  open,
  onClose,
  children,
  align = "center",
  testId,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "center" | "left" | "right";
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      if (el && !el.contains(e.target as Node) && !(el.parentElement?.contains(e.target as Node) ?? false)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  const pos = align === "left" ? "left-0" : align === "right" ? "right-0" : "left-1/2 -translate-x-1/2";
  return (
    <div
      ref={ref}
      role="menu"
      data-testid={testId}
      className={cx(
        "absolute bottom-full z-[80] mb-3 w-max min-w-[220px] max-w-[min(340px,calc(100vw-24px))] rounded-2xl bg-[#1a2f45] p-2 text-sm text-white shadow-2xl ring-1 ring-white/10",
        pos,
      )}
    >
      {children}
    </div>
  );
}

export type DeviceItem = { deviceId: string; label: string };

export function DeviceSection({
  title,
  items,
  value,
  onPick,
  empty,
}: {
  title: string;
  items: DeviceItem[];
  value?: string;
  onPick: (id: string) => void;
  empty?: string;
}) {
  const current = value || items[0]?.deviceId;
  return (
    <div className="py-1">
      <p className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-white/45">{title}</p>
      {items.length ? (
        items.map((d) => (
          <button
            key={d.deviceId}
            type="button"
            role="menuitemradio"
            aria-checked={d.deviceId === current}
            onClick={() => onPick(d.deviceId)}
            className={cx(
              "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-white/10",
              RING,
              d.deviceId === current ? "text-gold-2" : "text-white/90",
            )}
          >
            <span className="w-4 shrink-0">{d.deviceId === current ? <Check size={16} /> : null}</span>
            <span className="min-w-0 flex-1 truncate">{d.label}</span>
          </button>
        ))
      ) : (
        <p className="px-3 py-2 text-white/55">{empty || "Список появится после разрешения браузера"}</p>
      )}
    </div>
  );
}

/** Кнопка с отдельной стрелкой выбора устройства (как в Meet). */
export function SplitControl({
  children,
  menu,
  menuLabel,
  testId,
}: {
  children: ReactNode;
  menu: ReactNode;
  menuLabel: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex shrink-0 items-center rounded-full bg-white/[0.06] p-0.5">
      <button
        type="button"
        aria-label={menuLabel}
        title={menuLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className={cx("mr-0.5 hidden h-8 w-6 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white sm:inline-flex", RING)}
      >
        <ChevronUp size={16} />
      </button>
      {children}
      <Popover open={open} onClose={() => setOpen(false)} align="left">
        <div onClick={() => setOpen(false)}>{menu}</div>
      </Popover>
    </div>
  );
}

/** Иконка микрофона с уровнем звука внутри (золотая заливка снизу вверх). */
export function MicLevelIcon({ level, on = true, size = 20 }: { level: number; on?: boolean; size?: number }) {
  if (!on) return <MicOff size={size} />;
  const pct = Math.max(0, Math.min(100, Math.round(level * 2.2)));
  return (
    <span className="relative inline-block" style={{ width: size, height: size }} aria-hidden>
      <Mic size={size} className="absolute inset-0" />
      <span className="absolute inset-x-0 bottom-0 overflow-hidden transition-[height] duration-100" style={{ height: `${pct}%` }}>
        <Mic size={size} className="absolute bottom-0 left-0 text-gold-2" strokeWidth={2.75} />
      </span>
    </span>
  );
}

export function PersonBubble({ name, photoFileId, size = 36, className }: { name: string; photoFileId?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = photoFileId && !failed ? `/api/files/${photoFileId}` : "";
  return (
    <span
      className={cx(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--gold)_80%,#000)] font-semibold text-white",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) }}
      title={name}
    >
      {nameInitials(name)}
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : null}
    </span>
  );
}

export function VideoTile({
  stream,
  name,
  photoFileId,
  self,
  videoOn,
  micOff,
  sharing,
  speaking,
  hand,
  reaction,
  sinkId,
  fit = "cover",
  className,
  style,
  testId,
}: {
  stream: MediaStream | null;
  name: string;
  photoFileId?: string;
  self?: boolean;
  videoOn?: boolean;
  micOff?: boolean;
  sharing?: boolean;
  speaking?: boolean;
  hand?: boolean;
  reaction?: string;
  sinkId?: string;
  fit?: "cover" | "contain";
  className?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [box, setBox] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current as SinkEl | null;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (sinkId && !self && typeof el.setSinkId === "function") {
      void el.setSinkId(sinkId).catch(() => {});
    }
  }, [stream, sinkId, self]);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setBox(Math.min(e.contentRect.width, e.contentRect.height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const showVideo = Boolean(stream && videoOn !== false && stream.getVideoTracks().length);
  const avatar = Math.max(40, Math.min(128, Math.round(box * 0.38)));
  return (
    <div
      ref={wrap}
      data-testid={testId}
      data-speaking={speaking ? "1" : undefined}
      className={cx(
        "group relative overflow-hidden rounded-2xl bg-[#13263a] ring-1 transition-shadow duration-200",
        speaking ? "ring-[3px] ring-gold-2 shadow-[0_0_0_4px_rgba(201,163,106,0.18)]" : "ring-white/[0.06]",
        className,
      )}
      style={style}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={self}
        className={cx(
          "absolute inset-0 h-full w-full",
          fit === "contain" || sharing ? "bg-black object-contain" : "object-cover",
          self && !sharing ? "-scale-x-100" : "",
          showVideo ? "" : "opacity-0",
        )}
      />
      {!showVideo ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_50%_40%,#1e3a57,#13263a_70%)]">
          <PersonBubble name={name} photoFileId={photoFileId} size={avatar} className={speaking ? "ring-4 ring-gold-2/60" : ""} />
        </div>
      ) : null}
      {hand ? (
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-gold-2 px-2 py-1 text-xs font-semibold text-[#16324f] shadow" data-testid="meet-hand-badge">
          <Hand size={14} /> рука
        </span>
      ) : null}
      {reaction ? (
        <span className="pointer-events-none absolute right-3 top-2 animate-bounce text-4xl drop-shadow-lg" aria-label="Реакция">
          {reaction}
        </span>
      ) : null}
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-xs text-white backdrop-blur-sm">
        {micOff ? <MicOff size={13} className="shrink-0 text-[#ff8a80]" aria-label="Микрофон выключен" /> : null}
        <span className="truncate">
          {name}
          {self && name !== "Вы" ? " (вы)" : ""}
          {sharing ? " · экран" : ""}
        </span>
      </span>
    </div>
  );
}
