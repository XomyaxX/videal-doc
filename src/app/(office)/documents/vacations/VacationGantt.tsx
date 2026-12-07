"use client";

import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { MONTH_NOM, addDays, addMonths, daysInclusive, fmtRu, timelineDays } from "@/lib/vacation/dates";
import { applyGesture, midpoint, movedPeriod, resizedPeriod, snapDays, type Gesture } from "@/lib/vacation/gestures";
import { counterText, dayOffSet, hardAndSoft, validatePeriods, vacationDaysOf } from "@/lib/vacation/rules";
import { BLOCK_TITLE, type HolidayMark, type PeriodDraft, type VacationPerson, type Violation } from "@/lib/vacation/types";

export const DAY_W = 22;

type Blackout = { id: string; title: string; reason: string; startYmd: string; endYmd: string };
type CommitResult = { ok: true } | { ok: false; violations: Violation[] };

const css = `
.vd-vac-bar { position: absolute; top: 8px; height: 28px; border-radius: 8px; color: #fff; font-size: 11px; line-height: 28px; padding: 0 8px; overflow: hidden; white-space: nowrap; cursor: grab; touch-action: none; user-select: none; transition: left 220ms cubic-bezier(.2,.8,.2,1), width 220ms cubic-bezier(.2,.8,.2,1); }
.vd-vac-bar[data-dragging="1"] { transition: none; cursor: grabbing; z-index: 3; }
.vd-vac-bar:focus-visible { outline: 2px solid #c4a15a; outline-offset: 2px; }
.vd-vac-edge { position: absolute; top: 0; width: 14px; height: 100%; cursor: ew-resize; touch-action: none; }
.vd-vac-edge-l { left: 0; }
.vd-vac-edge-r { right: 0; }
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
  onCommit: (userId: string, periods: PeriodDraft[], confirmSoft: boolean) => Promise<CommitResult>;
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
  const [tool, setTool] = useState<"move" | "cut">("move");
  const [hover, setHover] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; start: string; end: string } | null>(null);
  const [previewFor, setPreviewFor] = useState(periods);
  if (previewFor !== periods) {
    setPreviewFor(periods);
    setPreview(null);
  }
  const [dragging, setDragging] = useState(false);
  const [popup, setPopup] = useState<null | { kind: "hard" | "soft"; violations: Violation[]; pending?: { userId: string; periods: PeriodDraft[] } }>(null);
  const [busy, setBusy] = useState(false);
  const dragRef = useRef<null | { id: string; originX: number; edge: "move" | "start" | "end"; period: PeriodDraft & { id: string } }>(null);

  const months = useMemo(() => {
    const spans: { label: string; count: number }[] = [];
    for (const d of days) {
      const label = `${MONTH_NOM[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
      const last = spans[spans.length - 1];
      if (last?.label === label) last.count += 1;
      else spans.push({ label, count: 1 });
    }
    return spans;
  }, [days]);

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
    const violations = validatePeriods(ruleInput(applied.periods), userId);
    const { hard, soft } = hardAndSoft(violations);
    const mine = applied.periods.filter((p) => p.userId === userId);
    if (hard.length) {
      setDragging(false);
      requestAnimationFrame(() => {
        setPreview(null);
        setPopup({ kind: "hard", violations: hard });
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
      setPopup({ kind: again.hard.length ? "hard" : "soft", violations: res.violations, pending: again.soft.length ? { userId, periods: mine } : undefined });
    }
  }

  function beginDrag(e: ReactPointerEvent<HTMLElement>, period: PeriodDraft & { id: string }, edge: "move" | "start" | "end") {
    if (!canEditUser(period.userId) || busy) return;
    if (tool === "cut" && edge === "move") return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { id: period.id, originX: e.clientX, edge, period };
    setDragging(true);
    setSelected(period.userId);
    const move = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = snapDays(ev.clientX - drag.originX, DAY_W);
      const next = drag.edge === "move" ? movedPeriod(drag.period, delta) : resizedPeriod(drag.period, drag.edge, delta);
      setPreview({ id: drag.id, start: next.startYmd, end: next.endYmd });
    };
    const up = (ev: PointerEvent) => {
      const host = globalThis.window;
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      const delta = snapDays(ev.clientX - drag.originX, DAY_W);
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

  function splitAt(period: PeriodDraft & { id: string }, clientX: number, target: HTMLElement) {
    const rect = target.getBoundingClientRect();
    const shown = displayOf(period, preview);
    let at = midpoint(shown);
    if (rect.width >= DAY_W) {
      const offset = Math.floor((clientX - rect.left) / DAY_W);
      const span = daysInclusive(shown.startYmd, shown.endYmd);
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

  async function confirmSoft() {
    if (popup?.kind !== "soft" || !popup.pending) return;
    const pending = popup.pending;
    setPopup(null);
    setBusy(true);
    const marked = pending.periods.map((p) => ({ ...p, agreedEarly: true }));
    const res = await onCommit(pending.userId, marked, true);
    setBusy(false);
    if (!res.ok) setPopup({ kind: "hard", violations: res.violations });
  }

  const hoverText = hover ? loadText(hover, periods, people, blackDays, holidayTitle) : "Наведите на день — видно, кто уже в отпуске";
  const width = days.length * DAY_W;

  return (
    <div>
      <style>{css}</style>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-serif text-2xl text-navy" data-testid="vac-counter">
            {focus ? `${focus.name}: ${counterText(focusMeasure, focus.allowance)}` : "Нет сотрудников"}
          </div>
          {focus && focus.allowance !== 28 ? <div className="text-sm text-muted">В других графиках этого рабочего года уже учтено {focus.priorUsed || 0} дн.</div> : null}
          {focus?.hireYmd ? <div className="text-sm text-muted">Приём {fmtRu(focus.hireYmd)}. Отпуск без соглашения — с {fmtRu(addMonths(focus.hireYmd, 6))}.</div> : <div className="text-sm text-muted">Даты приёма нет — проверку шести месяцев пропускаем.</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`rounded-xl border px-3 py-2 text-sm ${tool === "move" ? "border-navy bg-navy text-white" : "border-line bg-card"}`} onClick={() => setTool("move")}>
            Двигать
          </button>
          <button type="button" className={`rounded-xl border px-3 py-2 text-sm ${tool === "cut" ? "border-navy bg-navy text-white" : "border-line bg-card"}`} onClick={() => setTool("cut")} data-testid="vac-scissors">
            Ножницы
          </button>
        </div>
      </div>
      <p className="mb-2 min-h-6 text-sm text-navy" data-testid="vac-hover">
        {hoverText}
      </p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card" data-testid="vac-scroll">
        <div style={{ width: width + 220 }}>
          <div className="sticky top-0 z-10 flex bg-card">
            <div className="sticky left-0 z-20 w-[220px] shrink-0 border-b border-r border-line bg-card px-3 py-2 text-xs text-muted">Сотрудник</div>
            <div>
              <div className="flex border-b border-line">
                {months.map((m) => (
                  <div key={m.label} style={{ width: m.count * DAY_W }} className="truncate border-r border-line px-1 text-xs font-semibold text-navy">
                    {m.label}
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
                      style={{ width: DAY_W }}
                      className={`h-7 border-r text-[10px] ${hol ? "bg-red-100 text-red-900" : closed ? "bg-stone-200 text-stone-700" : "text-muted"}`}
                      onMouseEnter={() => setHover(d)}
                      onFocus={() => setHover(d)}
                      title={loadText(d, periods, people, blackDays, holidayTitle)}
                    >
                      {Number(d.slice(8, 10))}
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
              <div key={person.userId} className="flex border-b border-line" onMouseEnter={() => setSelected(person.userId)}>
                <div className="sticky left-0 z-20 flex w-[220px] shrink-0 items-center border-r border-line bg-card px-3 py-2">
                  <div>
                    <div className="truncate text-sm font-semibold text-navy">{person.name}</div>
                    <div className="truncate text-[11px] text-muted">{person.position || "без должности"}</div>
                  </div>
                </div>
                <div className="relative h-12" style={{ width }}>
                  {days.map((d) =>
                    off.has(d) || blackDays.has(d) ? (
                      <div key={d} className={`pointer-events-none absolute inset-y-0 ${off.has(d) ? "bg-red-100/70" : "bg-stone-200/80"}`} style={{ left: (index.get(d) || 0) * DAY_W, width: DAY_W }} />
                    ) : null,
                  )}
                  {mine.map((period) => {
                    const shown = displayOf(period, preview);
                    const start = index.get(shown.startYmd);
                    const end = index.get(shown.endYmd);
                    if (start == null || end == null) return null;
                    const own = period.userId === actorId;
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
                        style={{
                          left: start * DAY_W,
                          width: Math.max(DAY_W, (end - start + 1) * DAY_W - 2),
                          background: bad ? "#9f1239" : own ? "#8a6a2f" : "#1e3a5f",
                        }}
                        onPointerDown={(e) => beginDrag(e, period, "move")}
                        onDoubleClick={(e) => {
                          if (canEditUser(period.userId)) splitAt(period, e.clientX, e.currentTarget);
                        }}
                        onClick={(e) => {
                          if (tool === "cut" && canEditUser(period.userId)) splitAt(period, e.clientX, e.currentTarget);
                        }}
                        onKeyDown={(e) => onKey(e, period)}
                        onFocus={() => setSelected(person.userId)}
                      >
                        <span className="vd-vac-edge vd-vac-edge-l" data-testid="vac-edge-start" onPointerDown={(e) => beginDrag(e, period, "start")} />
                        {fmtRu(shown.startYmd).slice(0, 5)}–{fmtRu(shown.endYmd).slice(0, 5)}
                        <span className="vd-vac-edge vd-vac-edge-r" data-testid="vac-edge-end" onPointerDown={(e) => beginDrag(e, period, "end")} />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">Стрелки двигают свою полоску, Shift меняет конец, Alt — начало, S режет пополам, M склеивает с соседней, Delete убирает часть. Двойной щелчок тоже режет.</p>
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
