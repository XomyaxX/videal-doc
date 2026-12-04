"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Info,
  Lock,
  LockOpen,
  Settings2,
} from "lucide-react";
import { addYmd } from "@/lib/dates";
import { monthOfYmd } from "@/lib/pipe-month";
import { fmtRoleQty, parseMinSec, pendingSummary, parsePictures, possibleTitle, type DirectorPool, type PipeRole, type RoleNameMap, type RolePlanPayload, type RoleRow } from "@/lib/pipe-roles";
import { ruDayLabel } from "@/lib/pipe-day";
import "./day-plan.css";

function shiftMonthYmd(ymd: string, delta: number) {
  const [y, m] = monthOfYmd(ymd).split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function monthTitle(month: string) {
  const [y, m] = month.split("-").map(Number);
  const name = ["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"][m - 1] || month;
  return `${name} ${y}`;
}

function useSynced<T>(value: T): [T, (v: T) => void] {
  const [state, setState] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setState(value);
  }
  return [state, setState];
}

function pctText(p: number | null) {
  return p === null ? "—" : `${p}%`;
}

/** Пороги готовности: нет данных / 0% / меньше 50% / 50–89% / от 90%. */
function readinessBand(pct: number | null): "none" | "zero" | "low" | "mid" | "high" {
  if (pct === null) return "none";
  if (pct <= 0) return "zero";
  if (pct < 50) return "low";
  if (pct < 90) return "mid";
  return "high";
}

function bandLabel(pct: number | null) {
  const b = readinessBand(pct);
  if (b === "none") return "нет данных";
  if (b === "zero") return "0%";
  if (b === "low") return `${pct}% — меньше половины`;
  if (b === "mid") return `${pct}% — в работе`;
  return `${pct}% — почти готово`;
}

function Bar({ plan, fact, pct }: { plan: number; fact: number | null; pct?: number | null }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const value = pct !== undefined ? pct : plan > 0 && fact !== null ? Math.round(((fact || 0) / plan) * 100) : null;
  const band = readinessBand(value);
  const ratio = plan > 0 ? (fact || 0) / plan : 0;
  const w = band === "none" || band === "zero" ? 0 : Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div
      className={`pd-bar rd-${band}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.max(0, value)}
      aria-label={bandLabel(value)}
    >
      <div className="pd-bar-fill" style={{ width: ready ? `${w}%` : "0%" }} />
    </div>
  );
}

function Pct({ value, className = "" }: { value: number | null; className?: string }) {
  return <span className={`rd-fg-${readinessBand(value)} ${className}`.trim()}>{pctText(value)}</span>;
}

/** Меню «Ещё выгрузки»: нативный <details>, закрывается по Esc, клику вне меню и выбору пункта. */
function ExportMenu({ dept, month, ymd }: { dept: string; month: string; ymd: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => ref.current?.removeAttribute("open");
    const onDoc = (e: MouseEvent) => {
      if (ref.current?.hasAttribute("open") && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.hasAttribute("open")) {
        close();
        ref.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const base = `/api/prod/pipeline/roles?dept=${dept}`;
  const items = [
    { href: `${base}&month=${month}&export=salary-csv`, label: "Итог месяца для зарплат (csv)", id: "export-salary-csv" },
    { href: `${base}&date=${ymd}&export=xlsx`, label: "Текущий экран (xlsx)", id: "export-xlsx" },
    { href: `${base}&date=${ymd}&export=csv`, label: "Текущий экран (csv)", id: "export-csv" },
  ];
  return (
    <details className="pd-menu" ref={ref} data-testid="export-menu">
      <summary className="pd-btn is-ghost">
        Ещё выгрузки <ChevronDown size={16} aria-hidden />
      </summary>
      <div className="pd-menu-list">
        {items.map((it) => (
          <a key={it.id} href={it.href} data-testid={it.id} onClick={() => ref.current?.removeAttribute("open")}>
            <Download size={14} aria-hidden /> {it.label}
          </a>
        ))}
      </div>
    </details>
  );
}

function DayStatus({ row }: { row: RoleRow }) {
  if (row.todayStatus === "confirmed") return <span className="pd-st is-ok"><Check size={14} aria-hidden /> подтверждён</span>;
  if (row.todayStatus === "submitted") return <span className="pd-st is-wait"><Clock3 size={14} aria-hidden /> ожидает подтверждения</span>;
  return <span className="pd-st">не внесён</span>;
}

export function RolePlan({ initial, span }: { initial: RolePlanPayload; span: "day" | "week" | "month" }) {
  const router = useRouter();
  const [data, setData] = useSynced(initial);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(true);
  const [closeOpen, setCloseOpen] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const { dept, ymd, today, month } = data;
  const period = span === "week" ? "day" : span;
  function href(over: { date?: string; span?: string; dept?: string }) {
    const q = new URLSearchParams();
    q.set("dept", over.dept || dept);
    q.set("view", "plan");
    q.set("date", over.date || ymd);
    const s = over.span || period;
    if (s === "month") q.set("span", "month");
    return `/prod/pipeline?${q.toString()}`;
  }

  async function act(body: Record<string, unknown>, okText?: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/prod/pipeline/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dept, date: ymd, ...body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json.error || "Не удалось сохранить", bad: true });
        return false;
      }
      if (json.dept) setData(json);
      if (okText) setToast({ text: okText });
      return true;
    } catch {
      setToast({ text: "Сеть недоступна", bad: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pd-root" data-testid="roleplan" data-busy={busy ? "1" : undefined}>
      <div className="pd-toolbar">
        <div className="pd-depts" role="tablist" aria-label="Отдел" data-testid="roleplan-depts">
          {(data.depts && data.depts.length ? data.depts : [{ code: dept, label: data.deptLabel }]).map((d) => (
            <Link key={d.code} href={href({ dept: d.code })} className={`pd-pill${d.code === dept ? " is-on" : ""}`} aria-current={d.code === dept ? "page" : undefined} data-testid={`roleplan-dept-${d.code}`}>
              {d.label}
            </Link>
          ))}
        </div>
        <div className="pd-datenav">
          <Link className="pd-iconbtn" href={href({ date: period === "month" ? shiftMonthYmd(ymd, -1) : addYmd(ymd, -1) })} aria-label="Назад" data-testid="day-prev">
            <ChevronLeft size={18} aria-hidden />
          </Link>
          <label className="pd-date">
            {period === "month" ? <Calendar size={16} aria-hidden /> : <CalendarDays size={16} aria-hidden />}
            <span className="pd-date-text">{period === "month" ? monthTitle(month) : ruDayLabel(ymd)}</span>
            {period === "month" ? (
              <input type="month" value={month} aria-label="Месяц" data-testid="month-date" onChange={(e) => e.target.value && router.push(href({ date: `${e.target.value}-01` }))} />
            ) : (
              <input type="date" value={ymd} aria-label="Дата" data-testid="day-date" onChange={(e) => e.target.value && router.push(href({ date: e.target.value }))} />
            )}
          </label>
          <Link className="pd-iconbtn" href={href({ date: period === "month" ? shiftMonthYmd(ymd, 1) : addYmd(ymd, 1) })} aria-label="Вперёд" data-testid="day-next">
            <ChevronRight size={18} aria-hidden />
          </Link>
          {ymd !== today ? (
            <Link className="pd-btn is-ghost" href={href({ date: today })}>Сегодня</Link>
          ) : null}
          <span className="pd-seg" role="group" aria-label="Период" data-testid="period-switch">
            <Link href={href({ span: "day" })} className={period === "day" ? "is-on" : ""} data-testid="span-day">День</Link>
            <Link href={href({ span: "month" })} className={period === "month" ? "is-on" : ""} data-testid="span-month">Месяц</Link>
          </span>
        </div>
      </div>

      {data.locked ? (
        <p className="pd-lock-banner" data-testid="month-locked">
          <Lock size={16} aria-hidden /> Месяц {monthTitle(month)} закрыт. Цифры зафиксированы и от зарплатного расчёта больше не меняются.
          {data.canUnlock ? (
            <button type="button" className="pd-btn is-ghost is-small" onClick={() => act({ action: "unlockMonth", month }, "Месяц снова открыт")} data-testid="unlock-month">
              <LockOpen size={14} aria-hidden /> Разблокировать
            </button>
          ) : null}
        </p>
      ) : null}

      {period === "month" ? <MonthRoles data={data} /> : <DayRoles data={data} act={act} />}

      <div data-testid="role-lead-panel">
      {data.canPlan && data.pendingConfirm.length > 0 && confirmOpen ? (
        <section className="pd-role-confirm" data-testid="role-confirm" aria-label="Подтверждение факта">
          <div className="pd-month-head">
            <strong>Подтверждение факта</strong>
            <button type="button" className="pd-iconbtn is-small" onClick={() => setConfirmOpen(false)} aria-label="Скрыть">×</button>
          </div>
          <p className="pd-month-note">Сотрудник внёс факт, лид с правом планировать подтверждает его. После подтверждения цифра попадает в план режиссёров и в итог месяца.</p>
          <ul className="pd-confirm-list">
            {data.pendingConfirm.map((p) => (
              <li key={p.factId || `${p.assignId}-${p.ymd}`}>
                <div>
                  <b>{p.name}</b> · {p.ymd.slice(8)}.{p.ymd.slice(5, 7)} · {p.qtyLabel}
                  {p.comment ? <span className="pd-muted"> — {p.comment}</span> : null}
                </div>
                <button type="button" className="pd-btn is-small" onClick={() => act({ action: "confirmFact", factId: p.factId }, "Факт подтверждён")} data-testid={`confirm-${p.assignId}`}>
                  <Check size={14} aria-hidden /> Подтвердить
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="pd-role-actions" data-testid="role-actions">
        {data.canPlan ? (
          <>
            <a className="pd-btn" href={`/api/prod/pipeline/roles?dept=${dept}&month=${data.month}&export=salary-xlsx`} data-testid="export-salary-xlsx">
              <Download size={16} aria-hidden /> Итог месяца для зарплат (xlsx)
            </a>
            <ExportMenu dept={dept} month={data.month} ymd={ymd} />
            <button type="button" className="pd-btn is-ghost" onClick={() => setSettings((v) => !v)} aria-expanded={settings} data-testid="open-norms">
              <Settings2 size={16} aria-hidden /> Нормы и настройки
            </button>
          </>
        ) : null}
        {data.canClose ? (
          <button type="button" className="pd-btn is-ghost pd-role-actions-end" onClick={() => setCloseOpen(true)} data-testid="close-month">
            <Lock size={16} aria-hidden /> Закрыть месяц…
          </button>
        ) : null}
      </div>
      </div>

      {settings && data.canPlan ? <NormsPanel data={data} act={act} /> : null}

      {data.audit.length ? (
        <details className="pd-role-audit">
          <summary>Журнал изменений</summary>
          <ul>
            {data.audit.map((a, i) => (
              <li key={i}><span className="pd-muted">{a.at.slice(0, 16).replace("T", " ")}</span> {a.who}: {a.action}</li>
            ))}
          </ul>
        </details>
      ) : null}


      {closeOpen && data.canClose ? (
        <div className="pd-modal" role="dialog" aria-modal="true" aria-labelledby="close-month-title" data-testid="close-confirm">
          <div className="pd-modal-card">
            <h2 id="close-month-title">Закрыть месяц {monthTitle(month)}?</h2>
            <p className="pd-month-note">После закрытия цифры зафиксируются и не будут меняться от новых норм или фактов. Разблокировать сможет только администратор.</p>
            {data.pendingConfirm.length > 0 ? (
              <div className="pd-warn" data-testid="close-pending-warning">
                <AlertTriangle size={16} aria-hidden />
                <div>
                  <b>Неподтверждённых записей: {data.pendingConfirm.length}.</b>
                  <ul>
                    {data.pendingConfirm.map((p) => (
                      <li key={p.factId || `${p.assignId}-${p.ymd}`}>{p.name} · {p.ymd.slice(8)}.{p.ymd.slice(5, 7)} · {p.qtyLabel}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="pd-month-note">Неподтверждённых записей нет.</p>
            )}
            <div className="pd-role-actions">
              <button type="button" className="pd-btn is-ghost" onClick={() => setCloseOpen(false)} data-testid="close-cancel">Отмена</button>
              <button
                type="button"
                className="pd-btn"
                data-testid="close-confirm-yes"
                onClick={async () => {
                  const ok = await act({ action: "closeMonth", month, confirmPending: data.pendingConfirm.length > 0 }, "Месяц закрыт");
                  if (ok) setCloseOpen(false);
                }}
              >
                Закрыть месяц
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className={`pd-toast${toast.bad ? " is-bad" : ""}`} role="status">{toast.text}</div> : null}
    </div>
  );
}

function Badge({ row }: { row: RoleRow }) {
  if (row.unassigned) return <span className="pd-badge is-ask" data-testid="badge-unassigned">не назначено</span>;
  if (row.pendingCrm) return <span className="pd-badge is-wait" data-testid="badge-pending">ожидает добавления в CRM</span>;
  if (row.clarify) return <span className="pd-badge is-ask" data-testid="badge-clarify">уточняется</span>;
  return null;
}

/** Итог «на подтверждении: <роль> <итог>» в шапке. Месяц — за месяц, день — только за выбранный день. Только для полного вида (лид/планировщик/админ). */
function PendingLine({ data, scope }: { data: RolePlanPayload; scope: "month" | "day" }) {
  if (data.fullView !== true) return null;
  const ps = pendingSummary(data.groups, scope);
  return (
    <p className="pd-summary-pending" data-testid="header-pending" data-scope={scope} data-empty={ps.empty ? "1" : "0"}>
      <span className="pd-badge is-wait">на подтверждении:</span>{" "}
      <b data-testid="header-pending-text">{ps.text}</b>
    </p>
  );
}

function MonthRoles({ data }: { data: RolePlanPayload }) {
  const all = data.groups.flatMap((g) => g.rows).filter((r) => !r.pendingCrm);
  const planOk = all.some((r) => r.plan > 0);
  const confirmedTotal = data.groups.reduce((sum, g) => sum + (g.fact || 0), 0);
  const noFact = planOk && confirmedTotal <= 0;
  return (
    <div className="pd-month-view" data-testid="month-roles">
      <section className={`pd-summary tone-${data.groups[0]?.tone || "none"}`} aria-label="План месяца по ролям">
        <div>
          <div className="pd-summary-head">
            <span className="pd-summary-title">План месяца · {monthTitle(data.month)}</span>
          </div>
          <PendingLine data={data} scope="month" />
          <p className="pd-summary-meta">
            План, факт и процент по ролям. Деньги здесь не считаются.
            {data.fullView === false ? " Вы видите свои строки и общий процент по ролям." : ""}
          </p>
          <details className="pd-how" data-testid="month-how">
            <summary>Как считается</summary>
            <p className="pd-summary-meta">
              Отдел «Максарг», план по ролям, не по проектам.
              {data.directorMode === "assigned" ? " План режиссёра считается по закреплённым промт-режиссёрам." : data.directorPool === "split" ? " Общий пул факта промт-режиссёров делится поровну между режиссёрами." : " План режиссёров — общий пул факта промт-режиссёров."}
              {" Факт и % — по подтверждённому лидом; внесённое, но не подтверждённое, показано отдельно."}
            </p>
          </details>
        </div>
        <ul className="pd-summary-projects">
          {data.groups.map((g) => (
            <li key={g.role}>
              <span className="pd-sp-name">{g.label}</span>
              <Bar plan={g.plan} fact={g.fact} pct={g.pct} />
              <Pct value={g.pct} className="pd-sp-pct pd-project-pct" />
              <span className="pd-sp-sub">
                {g.plan > 0 ? `${fmtRoleQty(g.role, g.fact || 0)} из ${g.planLabel}` : "считается по факту промт-режиссёров"}
              </span>
            </li>
          ))}
        </ul>
        <p className="pd-rd-legend" data-testid="readiness-legend">
          <span className="rd-swatch rd-fg-low">до 50%</span>
          <span className="rd-swatch rd-fg-mid">50–89%</span>
          <span className="rd-swatch rd-fg-high">от 90%</span>
          <span className="rd-swatch rd-fg-zero">0% и нет данных — серый</span>
        </p>
      </section>
      {noFact ? (
        <p className="pd-empty-note" role="note" data-testid="month-empty-note">
          <Info size={16} aria-hidden />
          <span>
            Факт за {monthTitle(data.month)} пока не подтверждён, поэтому везде 0%. Сотрудники вносят факт в «Плане дня» (вид «День»), лид подтверждает — проценты и полосы заполнятся.
          </span>
        </p>
      ) : null}
      {data.groups.map((g) => {
        const hints = g.rows.filter((r) => r.hint && !r.pendingCrm && !r.unassigned).map((r) => r.hint as string);
        const sharedHint = g.role === "director" && hints.length > 1 && hints.every((h) => h === hints[0]) ? hints[0] : null;
        return (
          <section key={g.role} className="pd-month pd-role-card" data-testid={`role-group-${g.role}`} aria-label={g.label}>
            <div className="pd-month-head">
              <div>
                <strong>{g.label}</strong>
                <p className="pd-month-note">
                  {g.role === "prompt_director" && "Норма — минуты готового видео в месяц, формат мин:сек. Раскладка по рабочим дням, без праздников, отпусков и больничных."}
                  {g.role === "director" && "План не вводится руками: это сумма подтверждённого факта промт-режиссёров."}
                  {g.role === "concept_artist" && "Норма — картинки за рабочий день. Месяц = норма × личные рабочие дни."}
                </p>
                {sharedHint ? (
                  <p className="pd-role-hint" data-testid="director-source-shared" title={sharedHint}>
                    <Info size={13} aria-hidden /> {sharedHint}
                  </p>
                ) : null}
              </div>
              <div className="pd-group-stat">
                <Pct value={g.pct} className="pd-group-pct pd-project-pct" />
                <span className="pd-sub">{g.plan > 0 ? `факт ${fmtRoleQty(g.role, g.fact || 0)} из ${g.planLabel}` : `план ${g.planLabel}`}</span>
                {g.factPending ? <span className="pd-badge is-wait" data-testid={`group-pending-${g.role}`}>на подтверждении {fmtRoleQty(g.role, g.factPending)}</span> : null}
              </div>
            </div>
            <table className="pd-month-shares pd-role-table pd-tbl-month" data-testid={`role-table-${g.role}`}>
              <colgroup>
                <col className="pd-col-name" />
                <col className="pd-col-num" />
                <col className="pd-col-fact" />
                <col className="pd-col-prog" />
              </colgroup>
              <thead>
                <tr>
                  <th>Сотрудник</th>
                  <th className="pd-num">План</th>
                  <th className="pd-num">Факт</th>
                  <th className="pd-num">Выполнено</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.assignId} data-testid={`role-row-${r.assignId}`} className={r.pendingCrm ? "is-stub" : undefined}>
                    <td>
                      <div className="pd-role-name">
                        <b>{r.name}</b>
                        <Badge row={r} />
                      </div>
                      {r.awayLabel ? <div className="pd-month-away">{r.awayLabel}</div> : null}
                      {g.role === "director" && !r.pendingCrm && !r.unassigned && r.possibleLabel ? (
                        <div
                          className="pd-sub"
                          data-testid={`director-possible-${r.assignId}`}
                          title={possibleTitle(data.directorMode)}
                        >
                          Возможный объём {r.possibleLabel}
                        </div>
                      ) : null}
                      {r.hint && g.role === "director" && !r.pendingCrm && !sharedHint ? (
                        <p className="pd-role-hint" data-testid={`director-source-${r.assignId}`} title={r.hint}>
                          <Info size={13} aria-hidden /> {r.hint}
                        </p>
                      ) : null}
                    </td>
                    {r.unassigned || r.pendingCrm ? (
                      <td className="pd-slot-empty" colSpan={3}>
                        {r.unassigned ? "Слот свободен — план и факт появятся после назначения." : "Ждём добавления в CRM — план появится после назначения."}
                      </td>
                    ) : (
                      <>
                        <td className="pd-num pd-main-num" data-label="План">{r.planLabel}</td>
                        <td className="pd-num pd-fact-cell" data-label="Факт">
                          {r.factLabel === "—" ? (
                            <span className="pd-sub" title="Подтверждённого факта пока нет">нет факта</span>
                          ) : (
                            <span className="pd-month-factnum">{r.factLabel}</span>
                          )}
                          {r.factPending > 0 ? <span className="pd-badge is-wait">на подтверждении {fmtRoleQty(r.role, r.factPending)}</span> : null}
                        </td>
                        <td className="pd-num pd-prog" data-label="Выполнено">
                          {r.plan > 0 ? <Bar plan={r.plan} fact={r.fact} pct={r.pct} /> : null}
                          <Pct value={r.pct} className="pd-prog-pct pd-project-pct" />
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

export function DayRoles({ data, act }: { data: RolePlanPayload; act: (body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  return (
    <div data-testid="day-roles">
      <PendingLine data={data} scope="day" />
      <p className="pd-month-note pd-day-note">
        {ruDayLabel(data.ymd)} · план дня считается из месячной нормы и рабочих дней. Формат промт-режиссёра и режиссёра — мин:сек, концепт-художника — штуки.
      </p>
      {data.groups.map((g) => (
        <section key={g.role} className="pd-month pd-role-card" data-testid={`day-group-${g.role}`}>
          <div className="pd-month-head">
            <div>
              <strong>{g.label}</strong>
              {g.role === "director" ? (
                <p className="pd-month-note" data-testid="day-director-note">
                  План режиссёра — это подтверждённый факт промт-режиссёров. Пока его никто не подтвердил, пул дня 0:00: так и задумано.
                </p>
              ) : null}
            </div>
          </div>
          <table className="pd-month-shares pd-role-table pd-tbl-day">
            <colgroup>
              <col className="pd-col-name" />
              <col className="pd-col-num" />
              <col className="pd-col-fact" />
              <col className="pd-col-status" />
            </colgroup>
            <thead>
              <tr>
                <th>Сотрудник</th>
                <th className="pd-num">{g.role === "director" ? "Пул дня" : "План дня"}</th>
                <th className="pd-num">Факт</th>
                <th className="pd-status">Статус</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.assignId} className={r.pendingCrm ? "is-stub" : undefined}>
                  <td>
                    <div className="pd-role-name"><b>{r.name}</b><Badge row={r} /></div>
                    {r.awayLabel && r.perDay && r.perDay[data.ymd] == null && !r.pendingCrm ? <div className="pd-month-away">Сегодня не рабочий / отсутствует</div> : null}
                  </td>
                  {r.pendingCrm || r.unassigned ? (
                    <td className="pd-slot-empty" colSpan={3}>
                      {r.unassigned ? "Слот свободен — план и факт появятся после назначения." : "Ждём добавления в CRM — план появится после назначения."}
                    </td>
                  ) : (
                    <>
                      <td className="pd-num" data-label={g.role === "director" ? "Пул дня" : "План дня"}>
                        {g.role === "director" ? (
                          <div className="pd-dual" data-testid={`director-pools-${r.assignId}`}>
                            <span className="pd-main-num">{r.dayPoolLabel ?? "0:00"}</span>
                            <span className="pd-sub">в месяце {r.monthPoolLabel ?? "0:00"}</span>
                            {r.possibleLabel ? (
                              <div title={possibleTitle(data.directorMode)} data-testid={`director-possible-day-${r.assignId}`} className="pd-sub">возможный объём {r.possibleLabel}</div>
                            ) : null}
                            {r.possibleQty && r.possibleQty > 0 ? (
                              <div className="pd-day-prog">
                                <Bar plan={r.possibleQty} fact={r.monthPool ?? 0} pct={Math.round(((r.monthPool ?? 0) / r.possibleQty) * 100)} />
                                <Pct value={Math.round(((r.monthPool ?? 0) / r.possibleQty) * 100)} className="pd-prog-pct" />
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <>
                            <span className="pd-main-num">{fmtRoleQty(r.role, r.todayPlan ?? 0)}</span>
                            {r.todayPlan && r.todayPlan > 0 ? (
                              <div className="pd-day-prog">
                                <Bar plan={r.todayPlan} fact={r.todayFact ?? null} pct={r.todayFact == null ? null : Math.round((r.todayFact / r.todayPlan) * 100)} />
                                <Pct value={r.todayFact == null ? null : Math.round((r.todayFact / r.todayPlan) * 100)} className="pd-prog-pct" />
                              </div>
                            ) : null}
                          </>
                        )}
                      </td>
                      <td className="pd-num" data-label="Факт">
                        {r.canSubmit ? (
                          <DayFactField row={r} ymd={data.ymd} act={act} />
                        ) : (
                          <span className={`pd-time is-ro${r.todayFact === null || r.todayFact === undefined ? " is-empty" : ""}`}>{r.todayFact === null || r.todayFact === undefined ? "—" : fmtRoleQty(r.role, r.todayFact)}</span>
                        )}
                        <span className="pd-status-mobile">{r.todayStatus === "confirmed" ? "подтверждён" : r.todayStatus === "submitted" ? "ожидает подтверждения" : ""}</span>
                      </td>
                      <td className="pd-status"><DayStatus row={r} /></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function DayFactField({ row, ymd, act }: { row: RoleRow; ymd: string; act: (body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const shown = row.todayFact === null || row.todayFact === undefined ? "" : fmtRoleQty(row.role, row.todayFact);
  const [text, setText] = useSynced(shown === "—" ? "" : shown);
  const [err, setErr] = useState("");
  async function commit() {
    const parsed = row.unit === "pictures" ? parsePictures(text) : parseMinSec(text);
    if (!parsed.ok) {
      setErr(parsed.error);
      return;
    }
    setErr("");
    const ok = await act({ action: "setFact", assignId: row.assignId, ymd, value: text }, "Факт сохранён, ждёт подтверждения");
    if (!ok) setText(shown === "—" ? "" : shown);
  }
  return (
    <span className="pd-time-wrap">
      <input
        className={`pd-time${err ? " is-err" : ""}`}
        value={text}
        placeholder={row.unit === "pictures" ? "шт." : "мин:сек"}
        aria-label={`Факт, ${row.name}`}
        data-testid={`fact-${row.assignId}`}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      {err ? <span className="pd-err" role="alert">{err}</span> : null}
    </span>
  );
}

function NormsPanel({ data, act }: { data: RolePlanPayload; act: (body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const [role, setRole] = useState<PipeRole>("prompt_director");
  const [assignRole, setAssignRole] = useState<PipeRole>("prompt_director");
  const [assignUser, setAssignUser] = useState(data.assignCandidates?.[0]?.id || "");
  const [assignFrom, setAssignFrom] = useState(data.today);
  const [amount, setAmount] = useState("20");
  const [from, setFrom] = useState(data.month + "-01");
  const [mode, setMode] = useState(data.directorMode);
  const [pool, setPool] = useState<DirectorPool>(data.directorPool);
  const [factOn, setFactOn] = useState(data.directorFactEnabled);
  const [nameMap, setNameMap] = useState<RoleNameMap>(data.nameMap || {});
  return (
    <section className="pd-month pd-role-card" data-testid="role-norms" aria-label="Нормы и настройки">
      <div className="pd-month-head"><strong>Нормы и настройки</strong></div>
      <p className="pd-month-note">
        Норма хранится как данные с датой начала действия. Новая норма не переписывает уже закрытые месяцы.
        Должности в карточках сотрудников не меняются — роль живёт только в плане.
      </p>
      <div className="pd-norms-form">
        <label>
          Роль
          <select value={role} onChange={(e) => setRole(e.target.value as PipeRole)} data-testid="norm-role">
            <option value="prompt_director">Промт-режиссёр, минут в месяц</option>
            <option value="concept_artist">Концепт-художник, картинок в рабочий день</option>
          </select>
        </label>
        <label>
          Новая норма
          <input value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="norm-amount" />
        </label>
        <label>
          Действует с
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="norm-from" />
        </label>
        <button type="button" className="pd-btn" onClick={() => act({ action: "setNorm", role, amount, effectiveFrom: from, date: data.ymd }, "Норма добавлена")} data-testid="norm-save">
          Добавить норму
        </button>
      </div>
      <table className="pd-month-shares" data-testid="norm-history">
        <thead>
          <tr><th>Роль</th><th>Норма</th><th>Период</th><th>С даты</th></tr>
        </thead>
        <tbody>
          {data.norms.map((n) => (
            <tr key={n.id}>
              <td>{n.role === "prompt_director" ? "Промт-режиссёр" : n.role === "concept_artist" ? "Концепт-художник" : "Режиссёр"}</td>
              <td>{n.role === "director" ? "из факта ПР" : n.amount}</td>
              <td>{n.period === "month" ? "в месяц" : n.period === "workday" ? "за рабочий день" : "из факта"}</td>
              <td>{n.effectiveFrom}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pd-role-settings" data-testid="role-settings">
        <h3>Настройки отдела</h3>
        <p className="pd-month-note">Ответы по пулу, факту режиссёров и именам сохраняются одной кнопкой. Пока владелец не ответил, действует текущее поведение: общий пул не делится, режиссёры свой факт не вносят, Александр, Михаил и Кирилл — «не назначено».</p>
        <div className="pd-norms-form">
          <label>
            Закрепление промт-режиссёров
            <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} data-testid="director-mode">
              <option value="shared">Без закрепления — план из общего пула команды</option>
              <option value="assigned">Закрепление — только свои промт-режиссёры</option>
            </select>
          </label>
          <label>
            Режим общего пула
            <select value={pool} onChange={(e) => setPool(e.target.value as DirectorPool)} data-testid="director-pool" disabled={mode === "assigned"}>
              <option value="shared">Общий — каждый режиссёр видит весь объём</option>
              <option value="split">Делится поровну между режиссёрами</option>
            </select>
          </label>
          <label>
            Факт режиссёра
            <select value={factOn ? "on" : "off"} onChange={(e) => setFactOn(e.target.value === "on")} data-testid="director-fact">
              <option value="off">Выкл — режиссёры свой факт не вносят</option>
              <option value="on">Вкл — режиссёры вносят свой факт</option>
            </select>
          </label>
        </div>
        <div className="pd-name-map" data-testid="name-map">
          <h3>Сопоставление имён</h3>
          <p className="pd-month-note">Пока человек не выбран, в плане слот виден как «не назначено». Должность в карточке не меняется.</p>
          {(data.nameSlots || []).map((s) => (
            <div className="pd-norms-form" key={s.key}>
              <label>
                {s.label}
                <select
                  value={nameMap[s.key]?.userId || ""}
                  onChange={(e) => setNameMap((m) => {
                    const userId = e.target.value;
                    const next: RoleNameMap = { ...m };
                    if (!userId) delete next[s.key];
                    else next[s.key] = { userId, startsOn: m[s.key]?.startsOn || data.today };
                    return next;
                  })}
                  data-testid={`name-map-${s.key}`}
                >
                  <option value="">Не назначено</option>
                  {(data.assignCandidates || []).map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Начало роли
                <input
                  type="date"
                  value={nameMap[s.key]?.startsOn || data.today}
                  disabled={!nameMap[s.key]?.userId}
                  onChange={(e) => setNameMap((m) => m[s.key]?.userId ? { ...m, [s.key]: { userId: m[s.key]!.userId, startsOn: e.target.value } } : m)}
                  data-testid={`name-map-starts-${s.key}`}
                />
              </label>
            </div>
          ))}
        </div>
        {mode === "assigned" ? <LinksPanel data={data} act={act} /> : null}
        <div className="pd-role-actions">
          <button
            type="button"
            className="pd-btn"
            data-testid="save-role-settings"
            onClick={() => act({
              action: "setRoleSettings",
              directorMode: mode,
              directorPool: pool,
              directorFactEnabled: factOn,
              nameMap,
              date: data.ymd,
            }, "Настройки сохранены")}
          >
            Сохранить настройки
          </button>
        </div>
      </div>
      <div className="pd-assign" data-testid="assign-role">
        <h3>Назначить роль</h3>
        <p className="pd-month-note">Дата начала роли задаётся при назначении, по умолчанию сегодня. Норма делится пропорционально оставшимся рабочим дням. Должность в карточке не меняется.</p>
        <div className="pd-norms-form">
          <label>
            Сотрудник
            <select value={assignUser} onChange={(e) => setAssignUser(e.target.value)} data-testid="assign-user">
              {(data.assignCandidates || []).map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </label>
          <label>
            Роль
            <select value={assignRole} onChange={(e) => setAssignRole(e.target.value as PipeRole)} data-testid="assign-role-select">
              <option value="prompt_director">Промт-режиссёр</option>
              <option value="director">Режиссёр</option>
              <option value="concept_artist">Концепт-художник</option>
            </select>
          </label>
          <label>
            Начало роли
            <input type="date" value={assignFrom} onChange={(e) => setAssignFrom(e.target.value)} data-testid="assign-starts" />
          </label>
          <button
            type="button"
            className="pd-btn"
            data-testid="assign-save"
            onClick={() => act({ action: "assignRole", userId: assignUser, role: assignRole, startsOn: assignFrom, date: data.ymd }, "Роль назначена")}
          >
            Назначить
          </button>
        </div>
      </div>
    </section>
  );
}

/** Режим assigned: какие промт-режиссёры закреплены за режиссёром с даты. Закрепление действует только со своей даты. */
function LinksPanel({ data, act }: { data: RolePlanPayload; act: (body: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const directors = (data.groups.find((g) => g.role === "director")?.rows || []).filter((r) => r.userId && !r.unassigned && (!r.endsOn || r.endsOn >= data.today));
  const prompts = (data.groups.find((g) => g.role === "prompt_director")?.rows || []).filter((r) => !r.pendingCrm && !r.endsOn);
  const [from, setFrom] = useState(data.today);
  const activeOn = (dirId: string, ymd: string) =>
    (data.links || []).filter((l) => l.directorAssignId === dirId && l.startsOn <= ymd && (!l.endsOn || l.endsOn >= ymd)).map((l) => l.promptAssignId);
  const [picked, setPicked] = useState<Record<string, string[]>>(() => Object.fromEntries(directors.map((d) => [d.assignId, activeOn(d.assignId, data.today)])));
  if (!directors.length) return <p className="pd-month-note" data-testid="links-empty">Режиссёров в плане нет — назначьте роль «Режиссёр», затем закрепите промт-режиссёров.</p>;
  return (
    <div className="pd-name-map" data-testid="links-panel">
      <h3>Закрепление промт-режиссёров за режиссёрами</h3>
      <p className="pd-month-note">С выбранной даты план режиссёра — подтверждённый факт отмеченных ПР в дни закрепления. Прежнее закрепление закрывается днём раньше. Дата в закрытом месяце не принимается.</p>
      <label className="pd-links-from">
        С даты
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="links-from" />
      </label>
      {directors.map((d) => (
        <fieldset key={d.assignId} className="pd-links-row" data-testid={`links-${d.assignId}`}>
          <legend>{d.name}</legend>
          {prompts.map((p) => {
            const on = (picked[d.assignId] || []).includes(p.assignId);
            return (
              <label key={p.assignId} className="pd-links-check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setPicked((m) => ({ ...m, [d.assignId]: on ? (m[d.assignId] || []).filter((x) => x !== p.assignId) : [...(m[d.assignId] || []), p.assignId] }))}
                  data-testid={`link-${d.assignId}-${p.assignId}`}
                />
                {p.unassigned ? `${p.name} (не назначено)` : p.name}
              </label>
            );
          })}
          <button
            type="button"
            className="pd-btn"
            data-testid={`links-save-${d.assignId}`}
            onClick={() => act({ action: "setLinks", directorAssignId: d.assignId, promptAssignIds: picked[d.assignId] || [], startsOn: from, date: data.ymd }, "Закрепление сохранено")}
          >
            Сохранить закрепление
          </button>
        </fieldset>
      ))}
    </div>
  );
}
