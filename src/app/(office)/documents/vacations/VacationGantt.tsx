"use client";

import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { MONTH_NOM, addDays, addMonths, daysInclusive, fmtRu, timelineDays } from "@/lib/vacation/dates";
import { SCALE_LABEL, addPeriodToUser, applyGesture, dayWidthFor, midpoint, movedPeriod, pxToDay, resizedPeriod, snapDays, spanPx, type GanttScale, type Gesture } from "@/lib/vacation/gestures";
import { applyConfirmSoft } from "@/lib/vacation/agreed-early";
import { counterText, dayOffSet, hardAndSoft, measurePeriod, validatePeriods, vacationDaysOf } from "@/lib/vacation/rules";
import { BLOCK_TITLE, type HolidayMark, type PeriodDraft, type VacationPerson, type Violation } from "@/lib/vacation/types";

/** Ширина дня, пока контейнер не измерен (SSR, тесты без ResizeObserver). Обычно ширина дня считается от контейнера. */
export const DAY_W = 22;
/** Колонка с фамилиями. */
export const NAME_W = 150;
/** Высота строки сотрудника: 19 человек помещаются на экран. */
export const ROW_H = 22;
const SCALES: GanttScale[] = ["year", "quarter", "month"];

type Blackout = { id: string; title: string; reason: string; startYmd: string; endYmd: string };
type CommitResult = { ok: true } | { ok: false; violations: Violation[] };

const css = `
.vd-vac-bar { position: absolute; top: 3px; height: 16px; border-radius: 5px; color: #fff; font-size: 10px; line-height: 16px; padding: 0 4px; overflow: hidden; white-space: nowrap; cursor: grab; touch-action: none; user-select: none; transition: left 220ms cubic-bezier(.2,.8,.2,1), width 220ms cubic-bezier(.2,.8,.2,1); }
.vd-vac-bar[data-dragging="1"] { transition: none; cursor: grabbing; z-index: 3; }
.vd-vac-bar:focus-visible { outline: 2px solid #c4a15a; outline-offset: 2px; }
.vd-vac-edge { position: absolute; top: 0; height: 100%; cursor: ew-resize; touch-action: none; }
.vd-vac-edge-l { left: 0; }
.vd-vac-edge-r { right: 0; }
.vd-vac-tip { position: fixed; z-index: 60; pointer-events: none; transform: translate(12px, -130%); white-space: nowrap; border-radius: 8px; background: #0f1f33; color: #fff; font-size: 12px; line-height: 16px; padding: 4px 8px; box-shadow: 0 4px 14px rgba(0,0,0,.25); }
.vd-vac-pop { animation: vdVacPop 180ms ease; }
@keyframes vdVacPop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
`;

export function VacationGantt({
  year,
  people,
  periods,
  holidays,
  blackouts,
  limit,
  mode,
  actorId,
  canEditUser,
  canSaveInvalid = false,
  onCommit,
}: {
  year: number;
  people: VacationPerson[];
  periods: (PeriodDraft & { id: string })[];
  holidays: HolidayMark[];
  blackouts: Blackout[];
  limit: number;
  mode: "simultaneous" | "month_start";
  actorId: string;
  canEditUser: (userId: string) => boolean;
  /** Кадровик/админ: в окне нарушения можно сохранить как есть (сервер проверяет право сам). */
  canSaveInvalid?: boolean;
  onCommit: (userId: string, periods: PeriodDraft[], confirmSoft: boolean, allowInvalid?: boolean) => Promise<CommitResult>;
}) {
  const days = useMemo(() => timelineDays(year), [year]);
  const index = useMemo(() => new Map(days.map((d, i) => [d, i])), [days]);
  // Красным — только праздники ст. 112, которые продлевают отпуск; перенесённый выходной красным не красим.
  const off = useMemo(() => dayOffSet(holidays), [holidays]);
  const holidayTitle = useMemo(() => new Map(holidays.map((h) => [h.ymd, h.title || "Праздник"])), [holidays]);
  const blackDays = useMemo(() => {
    const map = new Map<string, Blackout>();
    for (const b of blackouts) for (const d of days) if (d >= b.startYmd && d <= b.endYmd) map.set(d, b);
    return map;
  }, [blackouts, days]);
  const [selected, setSelected] = useState(actorId);
  const [tool, setTool] = useState<"move" | "cut" | "erase">("move");
  const [hover, setHover] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; start: string; end: string } | null>(null);
  const [previewFor, setPreviewFor] = useState(periods);
  if (previewFor !== periods) {
    setPreviewFor(periods);
    setPreview(null);
  }
  const [dragging, setDragging] = useState(false);
  const [creating, setCreating] = useState<null | { userId: string; start: string; end: string }>(null);
  const [popup, setPopup] = useState<null | { kind: "hard" | "soft"; violations: Violation[]; pending?: { userId: string; periods: PeriodDraft[] } }>(null);
  const [busy, setBusy] = useState(false);
  const dragRef = useRef<null | { id: string; originX: number; edge: "move" | "start" | "end"; period: PeriodDraft & { id: string } }>(null);
  const [scale, setScale] = useState<GanttScale>("year");
  const [tip, setTip] = useState<null | { x: number; y: number; text: string }>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [avail, setAvail] = useState(0);
  // Ширина дня — от ширины контейнера; «Год» — вся лента без горизонтальной прокрутки.
  const dayW = dayWidthFor(avail, days.length, scale, DAY_W);
  const dayWRef = useRef(dayW);
  const leftDayRef = useRef(0);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setAvail(Math.max(0, el.clientWidth - NAME_W));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Смена масштаба/ширины: слева остаётся тот же день.
  useLayoutEffect(() => {
    dayWRef.current = dayW;
    const el = scrollRef.current;
    if (el) el.scrollLeft = leftDayRef.current * dayW;
  }, [dayW]);

  const months = useMemo(() => {
    const spans: { label: string; name: string; count: number }[] = [];
    for (const d of days) {
      const name = MONTH_NOM[Number(d.slice(5, 7)) - 1];
      const label = `${name} ${d.slice(0, 4)}`;
      const last = spans[spans.length - 1];
      if (last?.label === label) last.count += 1;
      else spans.push({ label, name: d.slice(0, 4) === String(year) ? name : label, count: 1 });
    }
    return spans;
  }, [days, year]);

  function tipText(start: string, end: string) {
    const m = measurePeriod(start, end, holidays);
    const extra = m.holidayDays ? ` (отпуска ${m.vacationDays}, праздники +${m.holidayDays})` : "";
    return `с ${fmtRu(start)} по ${fmtRu(end)} · ${m.calendarDays} дн.${extra}`;
  }

  const focus = people.find((p) => p.userId === selected) || people.find((p) => p.userId === actorId) || people[0];
  const focusMeasure = focus ? vacationDaysOf(shownPeriods(periods, preview), focus.userId, holidays) : { vacationDays: 0, holidayDays: 0, calendarDays: 0 };

  function ruleInput(next: PeriodDraft[]) {
    return { year, holidays, blackouts, limit, mode, people, periods: next };
  }

  async function commit(periodId: string, gesture: Gesture) {
    const applied = applyGesture(periods, periodId, gesture);
    if (applied.error) {
      setPopup({ kind: "hard", violations: [{ code: "range", severity: "hard", userId: "", message: applied.error }] });
      return;
    }
    const current = periods.find((p) => p.id === periodId);
    if (!current) return;
    const userId = current.userId;
    // Удаление части правилами не блокируется: дней и людей в отпуске становится только меньше (сервер так же).
    const removal = gesture.kind === "delete";
    const violations = removal ? [] : validatePeriods(ruleInput(applied.periods), userId);
    const { hard, soft } = hardAndSoft(violations);
    const mine = applied.periods.filter((p) => p.userId === userId);
    if (hard.length) {
      setDragging(false);
      requestAnimationFrame(() => {
        setPreview(null);
        setPopup({ kind: "hard", violations: hard, pending: { userId, periods: mine } });
      });
      return;
    }
    if (soft.length) {
      setDragging(false);
      setPreview(null);
      setPopup({ kind: "soft", violations: soft, pending: { userId, periods: mine } });
      return;
    }
    setPreview({ id: periodId, start: mine.find((p) => p.id === periodId)?.startYmd || current.startYmd, end: mine.find((p) => p.id === periodId)?.endYmd || current.endYmd });
    setDragging(false);
    setBusy(true);
    const res = await onCommit(userId, mine, false);
    setBusy(false);
    if (!res.ok) {
      setPreview(null);
      const again = hardAndSoft(res.violations);
      setPopup({ kind: again.hard.length ? "hard" : "soft", violations: res.violations, pending: { userId, periods: mine } });
    }
  }

  function beginDrag(e: ReactPointerEvent<HTMLElement>, period: PeriodDraft & { id: string }, edge: "move" | "start" | "end") {
    if (!canEditUser(period.userId) || busy || tool === "erase") return;
    if (tool === "cut" && edge === "move") return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { id: period.id, originX: e.clientX, edge, period };
    setDragging(true);
    setSelected(period.userId);
    setTip({ x: e.clientX, y: e.clientY, text: tipText(period.startYmd, period.endYmd) });
    const move = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = snapDays(ev.clientX - drag.originX, dayWRef.current);
      const next = drag.edge === "move" ? movedPeriod(drag.period, delta) : resizedPeriod(drag.period, drag.edge, delta);
      setPreview({ id: drag.id, start: next.startYmd, end: next.endYmd });
      setTip({ x: ev.clientX, y: ev.clientY, text: tipText(next.startYmd, next.endYmd) });
    };
    const up = (ev: PointerEvent) => {
      const host = globalThis.window;
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      const drag = dragRef.current;
      dragRef.current = null;
      setTip(null);
      if (!drag) return;
      const delta = snapDays(ev.clientX - drag.originX, dayWRef.current);
      if (delta === 0) {
        setDragging(false);
        setPreview(null);
        return;
      }
      const gesture: Gesture = drag.edge === "move" ? { kind: "move", deltaDays: delta } : { kind: "resize", edge: drag.edge, deltaDays: delta };
      void commit(drag.id, gesture);
    };
    const host = globalThis.window;
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", up);
  }

  async function commitAdded(userId: string, draft: PeriodDraft) {
    const applied = addPeriodToUser(periods, draft);
    const violations = validatePeriods(ruleInput(applied), userId);
    const { hard, soft } = hardAndSoft(violations);
    const mine = applied.filter((p) => p.userId === userId);
    if (hard.length) {
      setDragging(false);
      setCreating(null);
      setPopup({ kind: "hard", violations: hard });
      return;
    }
    if (soft.length) {
      setDragging(false);
      setCreating(null);
      setPopup({ kind: "soft", violations: soft, pending: { userId, periods: mine } });
      return;
    }
    setDragging(false);
    setBusy(true);
    const res = await onCommit(userId, mine, false);
    setBusy(false);
    if (!res.ok) {
      const again = hardAndSoft(res.violations);
      setPopup({ kind: again.hard.length ? "hard" : "soft", violations: res.violations, pending: again.soft.length ? { userId, periods: mine } : undefined });
    }
  }

  function beginCreate(e: ReactPointerEvent<HTMLElement>, person: VacationPerson) {
    if (!canEditUser(person.userId) || busy || tool === "cut") return;
    const track = e.currentTarget;
    const left = track.getBoundingClientRect().left;
    const startIdx = pxToDay(e.clientX - left, dayWRef.current, days.length);
    const startYmd = days[startIdx];
    if (!startYmd) return;
    e.preventDefault();
    setSelected(person.userId);
    setDragging(true);
    setCreating({ userId: person.userId, start: startYmd, end: startYmd });
    setTip({ x: e.clientX, y: e.clientY, text: tipText(startYmd, startYmd) });
    const originIdx = startIdx;
    const move = (ev: PointerEvent) => {
      const idx = pxToDay(ev.clientX - left, dayWRef.current, days.length);
      const a = days[Math.min(originIdx, idx)] || startYmd;
      const b = days[Math.max(originIdx, idx)] || startYmd;
      setCreating({ userId: person.userId, start: a, end: b });
      setTip({ x: ev.clientX, y: ev.clientY, text: tipText(a, b) });
    };
    const up = (ev: PointerEvent) => {
      const host = globalThis.window;
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      setTip(null);
      const idx = pxToDay(ev.clientX - left, dayWRef.current, days.length);
      const a = days[Math.min(originIdx, idx)] || startYmd;
      let b = days[Math.max(originIdx, idx)] || startYmd;
      if (a === b) {
        const wish = addDays(a, 13);
        const last = days[days.length - 1];
        b = last && wish > last ? last : wish;
      }
      setCreating(null);
      void commitAdded(person.userId, { userId: person.userId, startYmd: a, endYmd: b, source: "manual" });
    };
    const host = globalThis.window;
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", up);
  }

  function splitAt(period: PeriodDraft & { id: string }, clientX: number, target: HTMLElement) {
    const rect = target.getBoundingClientRect();
    const shown = displayOf(period, preview);
    let at = midpoint(shown);
    const span = daysInclusive(shown.startYmd, shown.endYmd);
    if (rect.width >= dayW && span > 1) {
      // Разрез — по дню под курсором (дробная ширина дня), не раньше второго дня части.
      const offset = pxToDay(clientX - rect.left, dayW, span);
      at = addDays(shown.startYmd, Math.min(Math.max(offset, 1), span - 1));
    }
    void commit(period.id, { kind: "split", atYmd: at });
  }

  function onKey(e: ReactKeyboardEvent<HTMLElement>, period: PeriodDraft & { id: string }) {
    if (!canEditUser(period.userId)) return;
    const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (delta) {
      e.preventDefault();
      const gesture: Gesture = e.shiftKey ? { kind: "resize", edge: "end", deltaDays: delta } : e.altKey ? { kind: "resize", edge: "start", deltaDays: delta } : { kind: "move", deltaDays: delta };
      void commit(period.id, gesture);
    } else if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      void commit(period.id, { kind: "split", atYmd: midpoint(period) });
    } else if (e.key === "m" || e.key === "M") {
      const other = touching(periods, period);
      if (other?.id) void commit(period.id, { kind: "merge", otherId: other.id });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      void commit(period.id, { kind: "delete" });
    }
  }

  async function saveInvalid() {
    if (popup?.kind !== "hard" || !popup.pending) return;
    const pending = popup.pending;
    setPopup(null);
    setBusy(true);
    const res = await onCommit(pending.userId, pending.periods, false, true);
    setBusy(false);
    if (!res.ok) setPopup({ kind: "hard", violations: res.violations });
  }

  function erase(period: PeriodDraft & { id: string }) {
    if (!canEditUser(period.userId) || busy) return;
    const shown = displayOf(period, preview);
    if (typeof window !== "undefined" && !window.confirm(`Удалить часть отпуска ${fmtRu(shown.startYmd)}–${fmtRu(shown.endYmd)}?`)) return;
    void commit(period.id, { kind: "delete" });
  }

  async function confirmSoft() {
    if (popup?.kind !== "soft" || !popup.pending) return;
    const pending = popup.pending;
    setPopup(null);
    setBusy(true);
    const person = people.find((row) => row.userId === pending.userId);
    const marked = applyConfirmSoft(pending.periods, person?.hireYmd);
    const res = await onCommit(pending.userId, marked, true);
    setBusy(false);
    if (!res.ok) setPopup({ kind: "hard", violations: res.violations });
  }

  const hoverText = hover ? loadText(hover, periods, people, blackDays, holidayTitle) : "Наведите на день — видно, кто уже в отпуске";
  const width = days.length * dayW;
  const showDayNumbers = dayW >= 14;
  const counter = focus ? `${focus.name}: ${counterText(focusMeasure, focus.allowance)}` : "Нет сотрудников";
  const prior = focus && focus.allowance !== 28 ? `В других графиках этого рабочего года уже учтено ${focus.priorUsed || 0} дн. ` : "";
  const hire = focus?.hireYmd ? `Приём ${fmtRu(focus.hireYmd)}. Отпуск без соглашения — с ${fmtRu(addMonths(focus.hireYmd, 6))}.` : "Даты приёма нет — проверку шести месяцев пропускаем.";
  const focusNote = `${prior}${hire}`;

  return (
    <div>
      <style>{css}</style>
      {/* Высота блока постоянная: при наведении на другую строку текст меняется, а лента под курсором не сдвигается. */}
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3 md:flex-nowrap">
        <div className="min-w-0 flex-1">
          <div className="truncate font-serif text-xl leading-7 text-navy" data-testid="vac-counter" title={counter}>
            {counter}
          </div>
          <div className="truncate text-sm leading-5 text-muted" title={focusNote}>
            {focusNote}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <div className="flex overflow-hidden rounded-xl border border-line" role="group" aria-label="Масштаб" data-testid="vac-scale">
            {SCALES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scale === s}
                data-testid={`vac-scale-${s}`}
                className={`px-3 py-2 text-sm ${scale === s ? "bg-navy text-white" : "bg-card"}`}
                onClick={() => setScale(s)}
              >
                {SCALE_LABEL[s]}
              </button>
            ))}
          </div>
          <button type="button" className={`rounded-xl border px-3 py-2 text-sm ${tool === "move" ? "border-navy bg-navy text-white" : "border-line bg-card"}`} onClick={() => setTool("move")}>
            Двигать
          </button>
          <button type="button" className={`rounded-xl border px-3 py-2 text-sm ${tool === "cut" ? "border-navy bg-navy text-white" : "border-line bg-card"}`} onClick={() => setTool("cut")} data-testid="vac-scissors">
            Ножницы
          </button>
          <button type="button" className={`rounded-xl border px-3 py-2 text-sm ${tool === "erase" ? "border-bad bg-bad text-white" : "border-line bg-card"}`} onClick={() => setTool("erase")} data-testid="vac-erase" title="Щёлкните по полоске, чтобы удалить часть отпуска">
            Удалить часть
          </button>
        </div>
      </div>
      <p className="mb-2 h-5 truncate text-sm leading-5 text-navy" data-testid="vac-hover" title={hoverText}>
        {hoverText}
      </p>
      <div
        ref={scrollRef}
        className="w-full min-w-0 overflow-x-auto rounded-2xl border border-line bg-card"
        style={{ contain: "inline-size" }}
        data-testid="vac-scroll"
        data-scale={scale}
        onScroll={(e) => {
          leftDayRef.current = e.currentTarget.scrollLeft / dayW;
        }}
      >
        <div style={{ width: width + NAME_W }}>
          <div className="sticky top-0 z-10 flex bg-card">
            <div className="sticky left-0 z-20 shrink-0 border-b border-r border-line bg-card px-2 py-1 text-xs text-muted" style={{ width: NAME_W }}>
              Сотрудник
            </div>
            <div>
              <div className="flex border-b border-line">
                {months.map((m) => (
                  <div key={m.label} style={{ width: m.count * dayW }} className="truncate border-r border-line px-1 text-[11px] font-semibold leading-5 text-navy" title={m.label} data-testid="vac-month">
                    {m.count * dayW >= 90 ? m.label : m.name}
                  </div>
                ))}
              </div>
              <div className="flex border-b border-line">
                {days.map((d) => {
                  const hol = off.has(d);
                  const closed = blackDays.get(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      style={{ width: dayW }}
                      className={`${showDayNumbers ? "h-6 border-r text-[10px]" : "h-3"} overflow-hidden p-0 ${hol ? "bg-red-300 text-red-900" : closed ? "bg-stone-300 text-stone-700" : "text-muted"}`}
                      aria-label={fmtRu(d)}
                      onMouseEnter={() => setHover(d)}
                      onFocus={() => setHover(d)}
                      title={loadText(d, periods, people, blackDays, holidayTitle)}
                    >
                      {showDayNumbers ? Number(d.slice(8, 10)) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          {people.map((person) => {
            const mine = periods.filter((p) => p.userId === person.userId);
            const bad = validatePeriods(ruleInput(periods), person.userId).some((v) => v.severity === "hard");
            return (
              <div key={person.userId} className="flex border-b border-line" style={{ height: ROW_H }} onMouseEnter={() => setSelected(person.userId)}>
                <div
                  className="sticky left-0 z-20 flex shrink-0 items-center border-r border-line bg-card px-2"
                  style={{ width: NAME_W }}
                  title={`${person.name}${person.position ? ` — ${person.position}` : ""}`}
                >
                  <div className="truncate text-xs font-semibold text-navy">{person.name}</div>
                </div>
                <div className="relative" style={{ width, height: ROW_H }} data-testid="vac-track" data-user={person.userId} onPointerDown={(e) => beginCreate(e, person)}>
                  {days.map((d) =>
                    off.has(d) || blackDays.has(d) ? (
                      <div key={d} className={`pointer-events-none absolute inset-y-0 ${off.has(d) ? "bg-red-200/80" : "bg-stone-300/70"}`} style={{ left: (index.get(d) || 0) * dayW, width: Math.max(1, dayW) }} />
                    ) : null,
                  )}
                  {mine.map((period) => {
                    const shown = displayOf(period, preview);
                    const start = index.get(shown.startYmd);
                    const end = index.get(shown.endYmd);
                    if (start == null || end == null) return null;
                    const own = period.userId === actorId;
                    const box = spanPx(start, end, dayW);
                    const barW = Math.max(Math.min(dayW, 4), box.width - 1);
                    // Края для тяги: не больше четверти полоски, чтобы середина оставалась для перетаскивания.
                    const edgeW = Math.max(2, Math.min(10, Math.floor(barW / 4)));
                    return (
                      <div
                        key={period.id}
                        role="slider"
                        aria-label={`Отпуск ${person.name} ${fmtRu(shown.startYmd)} ${fmtRu(shown.endYmd)}`}
                        aria-valuemin={0}
                        aria-valuemax={days.length}
                        aria-valuenow={start}
                        tabIndex={0}
                        data-testid="vac-bar"
                        data-user={person.userId}
                        data-period-id={period.id}
                        data-start={shown.startYmd}
                        data-end={shown.endYmd}
                        data-dragging={dragging && preview?.id === period.id ? "1" : "0"}
                        className="vd-vac-bar"
                        title={tipText(shown.startYmd, shown.endYmd)}
                        style={{
                          left: box.left,
                          width: barW,
                          background: bad ? "#9f1239" : own ? "#8a6a2f" : "#1e3a5f",
                        }}
                        onPointerDown={(e) => {
                          if (tool !== "erase") beginDrag(e, period, "move");
                        }}
                        onDoubleClick={(e) => {
                          if (canEditUser(period.userId)) splitAt(period, e.clientX, e.currentTarget);
                        }}
                        onClick={(e) => {
                          if (tool === "cut" && canEditUser(period.userId)) splitAt(period, e.clientX, e.currentTarget);
                          if (tool === "erase") erase(period);
                        }}
                        onKeyDown={(e) => onKey(e, period)}
                        onFocus={() => setSelected(person.userId)}
                      >
                        <span className="vd-vac-edge vd-vac-edge-l" style={{ width: edgeW }} data-testid="vac-edge-start" onPointerDown={(e) => beginDrag(e, period, "start")} />
                        {barW >= 64 ? `${fmtRu(shown.startYmd).slice(0, 5)}–${fmtRu(shown.endYmd).slice(0, 5)}` : null}
                        <span className="vd-vac-edge vd-vac-edge-r" style={{ width: edgeW }} data-testid="vac-edge-end" onPointerDown={(e) => beginDrag(e, period, "end")} />
                      </div>
                    );
                  })}
                  {creating && creating.userId === person.userId ? (() => {
                    const start = index.get(creating.start);
                    const end = index.get(creating.end);
                    if (start == null || end == null) return null;
                    const box = spanPx(Math.min(start, end), Math.max(start, end), dayW);
                    return (
                      <div
                        className="vd-vac-bar"
                        data-testid="vac-bar-creating"
                        data-dragging="1"
                        style={{ left: box.left, width: Math.max(Math.min(dayW, 4), box.width - 1), background: "#8a6a2f", pointerEvents: "none" }}
                      />
                    );
                  })() : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {tip ? (
        <div className="vd-vac-tip" style={{ left: tip.x, top: tip.y }} data-testid="vac-drag-tip" role="status">
          {tip.text}
        </div>
      ) : null}
      <p className="mt-2 text-xs text-muted">Масштаб «Год» — весь год на ширину экрана; «Квартал» и «Месяц» крупнее, ленту можно прокрутить. Стрелки двигают свою полоску, Shift меняет конец, Alt — начало, S режет пополам, M склеивает с соседней, Delete или «Удалить часть» убирает часть. Двойной щелчок тоже режет.</p>
      {popup ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="vac-block-title" className="vd-vac-pop w-full max-w-lg rounded-2xl bg-card p-5 shadow-xl" data-testid="vac-popup">
            <h2 id="vac-block-title" className="font-serif text-2xl text-navy">
              {popup.kind === "hard" ? BLOCK_TITLE : "Можно только по соглашению сторон"}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-navy">
              {popup.violations.map((v, i) => (
                <li key={`${v.code}-${i}`}>{v.message}</li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className="rounded-xl border border-line px-4 py-2" onClick={() => setPopup(null)}>
                {popup.kind === "hard" ? "Понятно" : "Отмена"}
              </button>
              {popup.kind === "hard" && canSaveInvalid && popup.pending ? (
                <button type="button" className="rounded-xl border border-bad px-4 py-2 text-bad" onClick={() => void saveInvalid()} data-testid="vac-save-invalid">
                  Сохранить с нарушениями (кадровик)
                </button>
              ) : null}
              {popup.kind === "soft" ? (
                <button type="button" className="rounded-xl bg-navy px-4 py-2 text-white" onClick={() => void confirmSoft()} data-testid="vac-agree">
                  Всё равно, по соглашению сторон
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function displayOf(period: PeriodDraft & { id: string }, preview: { id: string; start: string; end: string } | null) {
  if (preview?.id === period.id) return { ...period, startYmd: preview.start, endYmd: preview.end };
  return period;
}

function shownPeriods(periods: (PeriodDraft & { id: string })[], preview: { id: string; start: string; end: string } | null) {
  return periods.map((p) => displayOf(p, preview));
}

function touching(periods: PeriodDraft[], period: PeriodDraft) {
  return periods.find((p) => p !== period && p.userId === period.userId && p.id && (p.startYmd <= addDays(period.endYmd, 1) && addDays(p.endYmd, 1) >= period.startYmd));
}

function loadText(ymd: string, periods: PeriodDraft[], people: VacationPerson[], blackDays: Map<string, Blackout>, holidayTitle: Map<string, string>) {
  const names = new Map(people.map((p) => [p.userId, p.name]));
  const who = [...new Set(periods.filter((p) => p.startYmd <= ymd && ymd <= p.endYmd).map((p) => names.get(p.userId) || "сотрудник"))];
  const hol = holidayTitle.get(ymd);
  const closed = blackDays.get(ymd);
  const bits = [`${fmtRu(ymd)}: ${who.length ? `${who.length} — ${who.join(", ")}` : "никто не в отпуске"}`];
  if (hol) bits.push(`праздник: ${hol}`);
  if (closed) bits.push(`закрыто «${closed.title}»: ${closed.reason}`);
  return bits.join(". ");
}
