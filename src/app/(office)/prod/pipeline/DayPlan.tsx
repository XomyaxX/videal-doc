"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Calendar,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Clock,
  Copy,
  Lock,
  LockOpen,
  MessageSquareText,
  Minus,
  Plus,
  Settings2,
  Sparkles,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { addYmd } from "@/lib/dates";
import { DAY_STATUS_LABEL, fmtMinutes, parseMinutes, ruDayLabel, ruDow, type DayStatus } from "@/lib/pipe-day";
import type { DayPayload, DayRow, WeekPayload } from "@/lib/pipe-day-server";
import "./day-plan.css";
import { monthOfYmd } from "@/lib/pipe-month";

function shiftMonthYmd(ymd: string, delta: number) {
  const [y, m] = monthOfYmd(ymd).split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

const STATUS_ICON: Record<DayStatus, ReactNode> = {
  noplan: <Minus size={14} aria-hidden />,
  extra: <Plus size={14} aria-hidden />,
  empty: <CircleDashed size={14} aria-hidden />,
  progress: <Clock size={14} aria-hidden />,
  done: <Check size={14} aria-hidden />,
  over: <Sparkles size={14} aria-hidden />,
  missed: <X size={14} aria-hidden />,
  excused: <MessageSquareText size={14} aria-hidden />,
};

function StatusChip({ status, short = false }: { status: DayStatus; short?: boolean }) {
  const label = short && status === "excused" ? "Есть причина" : DAY_STATUS_LABEL[status];
  return (
    <span className={`pd-chip st-${status}`} data-status={status}>
      {STATUS_ICON[status]}
      <span>{label}</span>
    </span>
  );
}

function readinessBand(pct: number | null): "none" | "zero" | "low" | "mid" | "high" {
  if (pct === null) return "none";
  if (pct <= 0) return "zero";
  if (pct < 50) return "low";
  if (pct < 90) return "mid";
  return "high";
}

function Bar({ planMin, factMin, status, big = false, pct }: { planMin: number; factMin: number | null; status: DayStatus | "none"; big?: boolean; pct?: number | null }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const value = pct !== undefined ? pct : planMin > 0 && factMin !== null ? Math.round(((factMin || 0) / planMin) * 100) : null;
  const band = readinessBand(value);
  const ratio = pct !== undefined ? (pct ?? 0) / 100 : planMin > 0 ? (factMin || 0) / planMin : 0;
  const w = band === "none" || band === "zero" ? 0 : Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div
      className={`pd-bar${big ? " is-big" : ""} rd-${band}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.max(0, value)}
      aria-label={value === null ? "нет данных" : `${value}%`}
      data-status={status}
    >
      <div className="pd-bar-fill" style={{ width: ready ? `${w}%` : "0%" }} />
    </div>
  );
}

/** Локальное состояние поля, которое сбрасывается при смене значения с сервера (без setState в эффекте). */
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

function TimeField({
  value,
  disabled,
  label,
  placeholder,
  onSave,
  testId,
}: {
  value: number | null;
  disabled?: boolean;
  label: string;
  placeholder?: string;
  onSave: (raw: string) => Promise<boolean>;
  testId?: string;
}) {
  const shown = value === null ? "" : fmtMinutes(value);
  const [text, setText] = useSynced(shown);
  const [err, setErr] = useState("");
  const [errFor, setErrFor] = useState(shown);
  if (errFor !== shown) {
    setErrFor(shown);
    setErr("");
  }
  if (disabled) {
    return (
      <span className="pd-time is-ro" aria-label={`${label}: ${value === null ? "не внесено" : fmtMinutes(value)}`}>
        {value === null ? "—" : fmtMinutes(value)}
      </span>
    );
  }
  async function commit() {
    if (text.trim() === shown) return;
    const p = parseMinutes(text);
    if (!p.ok) {
      setErr(p.error);
      return;
    }
    setErr("");
    const ok = await onSave(text);
    if (!ok) setText(shown);
  }
  return (
    <span className="pd-time-wrap">
      <input
        className={`pd-time${err ? " is-err" : ""}`}
        value={text}
        inputMode="numeric"
        placeholder={placeholder || "Ч:ММ"}
        aria-label={label}
        aria-invalid={err ? true : undefined}
        title="Ч:ММ (1:30) или минуты (90)"
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(shown);
            setErr("");
          }
        }}
      />
      {err ? <span className="pd-err" role="alert">{err}</span> : null}
    </span>
  );
}

function CommentField({ value, disabled, onSave, testId }: { value: string; disabled: boolean; onSave: (v: string) => Promise<boolean>; testId?: string }) {
  const [text, setText] = useSynced(value);
  if (disabled) return <span className="pd-comment is-ro">{value || <span className="pd-muted">—</span>}</span>;
  return (
    <input
      className="pd-comment"
      value={text}
      maxLength={500}
      placeholder="Комментарий: что помешало"
      aria-label="Комментарий"
      data-testid={testId}
      onChange={(e) => setText(e.target.value)}
      onBlur={async () => {
        if (text.trim() === value.trim()) return;
        const ok = await onSave(text);
        if (!ok) setText(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function DayPlan({ initial, initialWeek, span, keepMaksargMode = false }: { initial: DayPayload; initialWeek: WeekPayload | null; span: "day" | "week" | "month"; keepMaksargMode?: boolean }) {
  const router = useRouter();
  const [data, setData] = useSynced(initial);
  const [week, setWeek] = useSynced(initialWeek);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const { dept, ymd, today } = data;
  const href = useCallback(
    (over: { date?: string; span?: string; dept?: string }) => {
      const target = over.dept || dept;
      // Максарг с переключателем «по ролям / по проектам»: остаёмся в виде «по проектам».
      const q = new URLSearchParams(keepMaksargMode && target === "maksarg" ? { dept: target, view: "day", mode: "projects" } : { dept: target, view: "plan" });
      const d = over.date ?? ymd;
      if (d !== today) q.set("date", d);
      const s = over.span ?? span;
      if (s === "week" || s === "month") q.set("span", s);
      return `/prod/pipeline?${q.toString()}`;
    },
    [dept, ymd, today, span, keepMaksargMode],
  );

  const reload = useCallback(async () => {
    const q = `dept=${dept}&date=${ymd}`;
    const r = await fetch(`/api/prod/pipeline/day?${q}`, { cache: "no-store" });
    if (r.ok) setData(await r.json());
    if (span === "week") {
      const w = await fetch(`/api/prod/pipeline/day?${q}&span=week`, { cache: "no-store" });
      if (w.ok) setWeek(await w.json());
    }
  }, [dept, ymd, span, setData, setWeek]);

  async function act(body: Record<string, unknown>, okText?: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/prod/pipeline/day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: j.error || "Не удалось сохранить", bad: true });
        return false;
      }
      await reload();
      if (okText) setToast({ text: typeof okText === "string" ? okText : "Сохранено" });
      else if (body.action === "copyPrev") setToast({ text: `Скопировано с ${ruDayLabel(j.from)}: ${j.copied}, уже было: ${j.kept}${j.skippedAway ? `, пропущено (не работают): ${j.skippedAway}` : ""}` });
      else if (body.action === "applyAll") setToast({ text: `План поставлен ${j.count} сотрудникам${j.skipped ? `, пропущено (не работают): ${j.skipped}` : ""}` });
      return true;
    } finally {
      setBusy(false);
    }
  }

  const isToday = ymd === today;
  const endHm = fmtMinutes(data.dayEndMin);
  const tone = data.tone;

  return (
    <div className="pd-root" data-testid="dayplan" data-busy={busy ? "1" : undefined}>
      <div className="pd-toolbar">
        <div className="pd-depts" role="tablist" aria-label="Отдел" style={data.depts.length <= 1 && data.dayplanOnlyMe ? { display: "none" } : undefined}>
          {data.depts.map((d) => (
            <Link key={d.code} href={href({ dept: d.code })} className={`pd-pill${d.code === dept ? " is-on" : ""}`} aria-current={d.code === dept ? "page" : undefined}>
              {d.label}
            </Link>
          ))}
        </div>
        <div className="pd-datenav">
          <Link className="pd-iconbtn" href={href({ date: span === "month" ? shiftMonthYmd(ymd, -1) : addYmd(ymd, span === "week" ? -7 : -1) })} aria-label={span === "month" ? "Предыдущий месяц" : span === "week" ? "Предыдущая неделя" : "Предыдущий день"} data-testid="day-prev">
            <ChevronLeft size={18} aria-hidden />
          </Link>
          <label className="pd-date">
            {span === "month" ? <Calendar size={16} aria-hidden /> : <CalendarDays size={16} aria-hidden />}
            <span className="pd-date-text">{span === "month" ? monthTitle(monthOfYmd(ymd)) : ruDayLabel(ymd)}</span>
            {span === "month" ? (
              <input
                type="month"
                value={monthOfYmd(ymd)}
                aria-label="Месяц"
                data-testid="month-date"
                onChange={(e) => e.target.value && router.push(href({ date: `${e.target.value}-01` }))}
              />
            ) : (
              <input
                type="date"
                value={ymd}
                aria-label="Дата"
                data-testid="day-date"
                onChange={(e) => e.target.value && router.push(href({ date: e.target.value }))}
              />
            )}
          </label>
          <Link className="pd-iconbtn" href={href({ date: span === "month" ? shiftMonthYmd(ymd, 1) : addYmd(ymd, span === "week" ? 7 : 1) })} aria-label={span === "month" ? "Следующий месяц" : span === "week" ? "Следующая неделя" : "Следующий день"} data-testid="day-next">
            <ChevronRight size={18} aria-hidden />
          </Link>
          {!isToday ? (
            <Link className="pd-btn is-ghost" href={href({ date: today })}>
              Сегодня
            </Link>
          ) : null}
          <span className="pd-seg" role="group" aria-label="Период" data-testid="period-switch">
            <Link href={href({ span: "day" })} className={span === "day" ? "is-on" : ""} aria-current={span === "day" ? "page" : undefined} data-testid="span-day">
              День
            </Link>
            <Link href={href({ span: "week" })} className={span === "week" ? "is-on" : ""} aria-current={span === "week" ? "page" : undefined} data-testid="span-week">
              <CalendarRange size={14} aria-hidden /> Неделя
            </Link>
            <Link href={href({ span: "month" })} className={span === "month" ? "is-on" : ""} aria-current={span === "month" ? "page" : undefined} data-testid="span-month">
              <Calendar size={14} aria-hidden /> Месяц
            </Link>
          </span>
        </div>
      </div>

      {span === "week" && week ? (
        <WeekView week={week} dept={dept} />
      ) : span === "month" ? (
        <MonthView data={data} act={act} />
      ) : (
        <>
          {data.my && isToday ? (
            <section className="pd-my" aria-label="Мой день" data-testid="my-day">
              <div>
                <strong>Мой день:</strong> план {fmtMinutes(data.my.planMin)}, факт {fmtMinutes(data.my.factMin)} <StatusChip status={data.my.status} />
              </div>
              {data.my.canClose ? (
                data.my.closed ? (
                  <button type="button" className="pd-btn is-ghost" onClick={() => act({ action: "reopenDay", dept, ymd }, "День снова открыт")} data-testid="reopen-day">
                    <LockOpen size={16} aria-hidden /> Открыть день
                  </button>
                ) : (
                  <button type="button" className="pd-btn" onClick={() => act({ action: "closeDay", dept, ymd }, "День закрыт")} data-testid="close-day">
                    <Lock size={16} aria-hidden /> Закрыть день
                  </button>
                )
              ) : null}
            </section>
          ) : null}

          <section className={`pd-summary tone-${tone}`} aria-label="Итог раздела" data-testid="summary">
            <div className="pd-summary-main">
              <div className="pd-summary-head">
                <span className="pd-summary-title">Выполнение раздела «{data.deptLabel}»</span>
                <strong className="pd-summary-pct" data-testid="summary-pct">
                  {pctText(data.totals.pct)}
                </strong>
              </div>
              <Bar planMin={data.totals.planMin} factMin={data.totals.factMin} status={tone === "none" ? "noplan" : tone} big pct={data.totals.pct} />
              <p className="pd-summary-meta">
                Факт <b>{fmtMinutes(data.totals.factMin)}</b> из плана <b>{fmtMinutes(data.totals.planMin)}</b>
                {data.totals.coverPct !== null ? (
                  <>
                    {" "}· без учёта перевыполнения <b data-testid="summary-cover">{data.totals.coverPct}%</b>
                  </>
                ) : null}
                {data.totals.rows ? (
                  <>
                    {" "}· план закрыли <b>{data.totals.doneRows}</b> из {data.totals.rows}
                  </>
                ) : null}
              </p>
            </div>
            {data.projects.length ? (
              <ul className="pd-summary-projects">
                {data.projects.map((p) => (
                  <li key={p.id}>
                    <span className="pd-sp-name">{p.name}</span>
                    <Bar planMin={p.totals.planMin} factMin={p.totals.factMin} status={p.tone === "none" ? "noplan" : p.tone} pct={p.totals.pct} />
                    <span className="pd-sp-pct">{pctText(p.totals.pct)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <p className="pd-hint">
            {data.dayKind !== "work" ? (
              <span className="pd-dayoff">
                {data.dayKind === "holiday" ? `Праздник: ${data.dayTitle}` : "Выходной день"} — в процент входят только строки с планом.{" "}
              </span>
            ) : null}
            Зелёный и перелив — сразу, как факт достиг плана. Красный и жёлтый — после {endHm} по Омску или после «Закрыть день».
            {data.canPlan ? " Время: Ч:ММ (1:30) или минуты (90)." : ""}
          </p>

          {data.canPlan ? (
            <div className="pd-plan-tools">
              <button type="button" className="pd-btn" onClick={() => act({ action: "copyPrev", dept, ymd })} data-testid="copy-prev" title="Берёт последний день с планом за месяц; уже заполненные планы не трогает">
                <Copy size={16} aria-hidden /> Скопировать план со вчера
              </button>
              <button type="button" className="pd-btn is-ghost" aria-expanded={manage} onClick={() => setManage((v) => !v)} data-testid="manage-toggle">
                <Settings2 size={16} aria-hidden /> Проекты и настройки
              </button>
            </div>
          ) : null}

          {manage && data.canPlan ? <ManagePanel data={data} act={act} /> : null}

          {data.projects.length === 0 ? (
            <div className="pd-empty">
              {data.canPlan ? "Проектов пока нет. Добавьте их в «Проекты и настройки»." : "План на этот отдел ещё не заведён."}
            </div>
          ) : null}

          {data.projects.map((p) => (
            <ProjectBlock key={p.id} project={p} data={data} act={act} />
          ))}
        </>
      )}

      {toast ? (
        <div className={`pd-toast${toast.bad ? " is-bad" : ""}`} role={toast.bad ? "alert" : "status"} data-testid="toast">
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}

function ProjectBlock({
  project,
  data,
  act,
}: {
  project: DayPayload["projects"][number];
  data: DayPayload;
  act: (b: Record<string, unknown>, ok?: string) => Promise<boolean>;
}) {
  const [all, setAll] = useState("");
  const [pick, setPick] = useState("");
  const memberIds = new Set(project.rows.map((r) => r.userId));
  const free = (data.memberCandidates ?? data.candidates).filter((c) => !memberIds.has(c.id));
  const tone = project.tone;
  return (
    <section className="pd-project" aria-label={`Проект ${project.name}`} data-testid={`project-${project.name}`}>
      <header className="pd-project-head">
        <h3>{project.name}</h3>
        <div className="pd-project-total">
          <Bar planMin={project.totals.planMin} factMin={project.totals.factMin} status={tone === "none" ? "noplan" : tone} pct={project.totals.pct} />
          <strong className={`pd-project-pct rd-fg-${readinessBand(project.totals.pct)}`}>{pctText(project.totals.pct)}</strong>
          <span className="pd-muted">
            {fmtMinutes(project.totals.factMin)} / {fmtMinutes(project.totals.planMin)}
          </span>
        </div>
      </header>
      {data.canPlan ? (
        <div className="pd-project-tools">
          <span className="pd-applyall">
            <input
              className="pd-time"
              value={all}
              placeholder="Ч:ММ"
              aria-label={`План всем в проекте ${project.name}`}
              onChange={(e) => setAll(e.target.value)}
              data-testid={`applyall-input-${project.name}`}
            />
            <button
              type="button"
              className="pd-btn is-ghost"
              data-testid={`applyall-${project.name}`}
              onClick={async () => {
                const p = parseMinutes(all);
                if (!p.ok || p.minutes === null) {
                  window.alert(p.ok ? "Введите время" : p.error);
                  return;
                }
                if (await act({ action: "applyAll", projectId: project.id, ymd: data.ymd, value: all })) setAll("");
              }}
            >
              Применить ко всем
            </button>
          </span>
          {free.length ? (
            <span className="pd-addmember">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`Добавить в проект ${project.name}`}>
                <option value="">Добавить сотрудника…</option>
                {free.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.dept ? ` — ${c.dept}` : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="pd-iconbtn"
                aria-label="Добавить"
                disabled={!pick}
                onClick={async () => {
                  if (await act({ action: "addMember", projectId: project.id, userId: pick }, "Сотрудник добавлен")) setPick("");
                }}
              >
                <UserPlus size={16} aria-hidden />
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {project.rows.length ? (
        <div className="pd-table" role="table" aria-label={`Сотрудники проекта ${project.name}`}>
          <div className="pd-tr pd-th" role="row">
            <span role="columnheader">Сотрудник</span>
            <span role="columnheader">План</span>
            <span role="columnheader">Факт</span>
            <span role="columnheader">Комментарий</span>
            <span role="columnheader">Прогресс</span>
            <span role="columnheader">Статус</span>
          </div>
          {project.rows.map((r) => (
            <RowView key={r.userId} r={r} project={project} data={data} act={act} />
          ))}
        </div>
      ) : (
        <p className="pd-muted pd-pad">В проекте пока никого нет.</p>
      )}
    </section>
  );
}

function RowView({
  r,
  project,
  data,
  act,
}: {
  r: DayRow;
  project: DayPayload["projects"][number];
  data: DayPayload;
  act: (b: Record<string, unknown>, ok?: string) => Promise<boolean>;
}) {
  const [first, ...rest] = r.name.split(" ");
  const pctRow = r.planMin > 0 ? Math.round(((r.factMin || 0) / r.planMin) * 100) : null;
  return (
    <div className={`pd-tr st-row-${r.status}${r.mine ? " is-mine" : ""}`} role="row" data-testid={`row-${project.name}-${first}-${rest[0] || ""}`} data-status={r.status}>
      <span className="pd-person" role="cell">
        <Avatar photoFileId={r.photoFileId} lastName={first || ""} firstName={rest[0] || ""} size={32} />
        <span className="pd-person-name">
          <span className="pd-name">{rest[0] ? `${rest[0]} ${first}` : first}</span>
          {r.mine ? <span className="pd-tag">вы</span> : null}
          {r.away ? <span className="pd-tag is-away">{r.awayLabel}</span> : null}
          {r.closed ? (
            <span className="pd-tag" title="День закрыт">
              <Lock size={11} aria-hidden /> закрыт
            </span>
          ) : null}
        </span>
      </span>
      <span role="cell" className="pd-cell" data-label="План">
        <TimeField
          value={r.planMin > 0 ? r.planMin : null}
          disabled={!data.canPlan}
          label={`План: ${r.name}`}
          placeholder="план"
          testId="plan"
          onSave={(raw) => act({ action: "setPlan", projectId: project.id, userId: r.userId, ymd: data.ymd, value: raw })}
        />
      </span>
      <span role="cell" className="pd-cell" data-label="Факт">
        <TimeField
          value={r.factMin}
          disabled={!r.canFact}
          label={`Факт: ${r.name}`}
          placeholder="факт"
          testId="fact"
          onSave={(raw) => act({ action: "setFact", projectId: project.id, userId: r.userId, ymd: data.ymd, value: raw })}
        />
      </span>
      <span role="cell" className="pd-cell pd-cell-comment" data-label="Комментарий">
        <CommentField
          value={r.comment}
          disabled={!r.canFact}
          testId="comment"
          onSave={(v) => act({ action: "setFact", projectId: project.id, userId: r.userId, ymd: data.ymd, comment: v })}
        />
      </span>
      <span role="cell" className="pd-cell pd-cell-bar" data-label="Прогресс">
        <Bar planMin={r.planMin} factMin={r.factMin} status={r.status} />
        <span className="pd-rowpct">{pctRow === null ? "" : `${pctRow}%`}</span>
      </span>
      <span role="cell" className="pd-cell pd-cell-status">
        <StatusChip status={r.status} short />
        {data.canPlan && r.member && r.planMin === 0 && r.factMin === null ? (
          <button
            type="button"
            className="pd-iconbtn is-small"
            aria-label={`Убрать ${r.name} из проекта`}
            title="Убрать из проекта (история сохраняется)"
            onClick={() => act({ action: "removeMember", projectId: project.id, userId: r.userId }, "Убран из проекта")}
          >
            <UserMinus size={14} aria-hidden />
          </button>
        ) : null}
      </span>
    </div>
  );
}

function ManagePanel({ data, act }: { data: DayPayload; act: (b: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [end, setEnd] = useState(fmtMinutes(data.dayEndMin).padStart(5, "0"));
  const [planner, setPlanner] = useState("");
  const [onlyPick, setOnlyPick] = useState("");
  const plannerIds = useMemo(() => new Set(data.planners.map((p) => p.id)), [data.planners]);
  const onlyIds = useMemo(() => new Set(data.dayplanOnly.map((p) => p.id)), [data.dayplanOnly]);
  return (
    <section className="pd-manage" aria-label="Проекты и настройки отдела" data-testid="manage">
      <div className="pd-manage-col">
        <h4>Проекты отдела</h4>
        <ul className="pd-manage-list">
          {data.projects.map((p) => (
            <li key={p.id}>
              <RenameField id={p.id} name={p.name} act={act} />
              <button type="button" className="pd-btn is-ghost is-small" onClick={() => act({ action: "archiveProject", projectId: p.id }, `«${p.name}» в архиве`)}>
                <Archive size={14} aria-hidden /> В архив
              </button>
            </li>
          ))}
        </ul>
        <form
          className="pd-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (name.trim() && (await act({ action: "addProject", dept: data.dept, name }, "Проект добавлен"))) setName("");
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Новый проект" maxLength={80} aria-label="Название нового проекта" data-testid="new-project" />
          <button type="submit" className="pd-btn is-small">
            <Plus size={14} aria-hidden /> Добавить
          </button>
        </form>
        {data.archived.length ? (
          <>
            <h5>Архив</h5>
            <ul className="pd-manage-list">
              {data.archived.map((p) => (
                <li key={p.id}>
                  <span className="pd-muted">{p.name}</span>
                  <button type="button" className="pd-btn is-ghost is-small" onClick={() => act({ action: "restoreProject", projectId: p.id }, `«${p.name}» восстановлен`)}>
                    <ArchiveRestore size={14} aria-hidden /> Вернуть
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="pd-muted pd-small">Удаления нет: проект уходит в архив вместе с историей.</p>
      </div>
      <div className="pd-manage-col">
        <h4>Конец рабочего дня</h4>
        <form
          className="pd-inline"
          onSubmit={(e) => {
            e.preventDefault();
            act({ action: "setDayEnd", dept: data.dept, value: end }, "Сохранено");
          }}
        >
          <input value={end} onChange={(e) => setEnd(e.target.value)} placeholder="18:00" aria-label="Конец рабочего дня" className="pd-time" />
          <button type="submit" className="pd-btn is-small">
            Сохранить
          </button>
        </form>
        <p className="pd-muted pd-small">После этого времени по Омску недовыполнение красится красным или жёлтым.</p>
        <h4>Планировщики отдела</h4>
        <ul className="pd-manage-list">
          {data.planners.length ? (
            data.planners.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                {data.canManagePlanners ? (
                  <button type="button" className="pd-btn is-ghost is-small" onClick={() => act({ action: "removePlanner", dept: data.dept, userId: p.id }, "Планировщик снят")}>
                    Снять
                  </button>
                ) : null}
              </li>
            ))
          ) : (
            <li className="pd-muted">Назначенных нет (план ставят суперадмин и роли с правом «План дня»).</li>
          )}
        </ul>
        {data.canManagePlanners ? (
          <form
            className="pd-inline"
            onSubmit={async (e) => {
              e.preventDefault();
              if (planner && (await act({ action: "addPlanner", dept: data.dept, userId: planner }, "Планировщик назначен"))) setPlanner("");
            }}
          >
            <select value={planner} onChange={(e) => setPlanner(e.target.value)} aria-label="Назначить планировщика">
              <option value="">Назначить планировщика…</option>
              {data.candidates
                .filter((c) => !plannerIds.has(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <button type="submit" className="pd-btn is-small" disabled={!planner}>
              Назначить
            </button>
          </form>
        ) : null}
        {data.canManageDayplanOnly ? (
          <div data-testid="dayplan-only-admin">
            <h4>Только «План дня»</h4>
            <p className="pd-muted pd-small">
              У этих людей «Производство» открывает сразу «План дня» отдела «{data.deptLabel}»; остальные разделы производства для них закрыты.
              Остальные модули CRM и права роли не меняются. Суперадмин режим игнорирует.
            </p>
            <ul className="pd-manage-list">
              {data.dayplanOnly.length ? (
                data.dayplanOnly.map((p) => (
                  <li key={p.id}>
                    <span>{p.name}</span>
                    <button
                      type="button"
                      className="pd-btn is-ghost is-small"
                      onClick={() => act({ action: "setDayplanOnly", dept: data.dept, userId: p.id, on: false }, "Режим выключен")}
                    >
                      Выключить
                    </button>
                  </li>
                ))
              ) : (
                <li className="pd-muted">Ни у кого не включён.</li>
              )}
            </ul>
            <form
              className="pd-inline"
              onSubmit={async (e) => {
                e.preventDefault();
                if (onlyPick && (await act({ action: "setDayplanOnly", dept: data.dept, userId: onlyPick, on: true }, "Режим включён"))) setOnlyPick("");
              }}
            >
              <select value={onlyPick} onChange={(e) => setOnlyPick(e.target.value)} aria-label="Включить режим «только План дня»" data-testid="dayplan-only-pick">
                <option value="">Включить для сотрудника…</option>
                {data.candidates
                  .filter((c) => !onlyIds.has(c.id) && c.id !== data.me)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <button type="submit" className="pd-btn is-small" disabled={!onlyPick}>
                Включить
              </button>
            </form>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function RenameField({ id, name, act }: { id: string; name: string; act: (b: Record<string, unknown>, ok?: string) => Promise<boolean> }) {
  const [v, setV] = useSynced(name);
  return (
    <input
      value={v}
      maxLength={80}
      aria-label={`Название проекта ${name}`}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v.trim() && v.trim() !== name) act({ action: "renameProject", projectId: id, name: v }, "Переименовано");
      }}
    />
  );
}

function WeekView({ week, dept }: { week: WeekPayload; dept: string }) {
  return (
    <section className="pd-week" aria-label="Недельная сводка" data-testid="week">
      <div className="pd-week-head">
        <h3>
          Неделя с {ruDayLabel(week.from)}
        </h3>
        <span>
          Итог недели: <strong>{pctText(week.totals.pct)}</strong> · факт {fmtMinutes(week.totals.factMin)} из {fmtMinutes(week.totals.planMin)}
          {week.totals.coverPct !== null ? ` · без перевыполнения ${week.totals.coverPct}%` : ""}
        </span>
      </div>
      <div className="pd-week-scroll">
        <table className="pd-week-table">
          <thead>
            <tr>
              <th scope="col">Сотрудник</th>
              {week.days.map((d) => (
                <th scope="col" key={d.ymd} className={d.kind !== "work" ? "is-off" : ""}>
                  <Link href={`/prod/pipeline?dept=${dept}&view=plan&date=${d.ymd}`}>
                    <span className="pd-dow">{ruDow(d.ymd)}</span> {d.ymd.slice(8)}.{d.ymd.slice(5, 7)}
                  </Link>
                  <span className="pd-week-daypct">{pctText(d.pct)}</span>
                </th>
              ))}
              <th scope="col">Неделя</th>
            </tr>
          </thead>
          <tbody>
            {week.rows.map((r) => (
              <tr key={r.userId}>
                <th scope="row">{r.name.split(" ").slice(0, 2).reverse().join(" ")}</th>
                {r.cells.map((c) => (
                  <td key={c.ymd} className={`st-cell-${c.status}`} data-status={c.status}>
                    {c.planMin > 0 || c.factMin !== null ? (
                      <>
                        <span className="pd-week-val">
                          {fmtMinutes(c.factMin)} / {fmtMinutes(c.planMin)}
                        </span>
                        <span className="pd-week-cellpct">
                          {STATUS_ICON[c.status]} {c.pct === null ? DAY_STATUS_LABEL[c.status] : `${c.pct}%`}
                        </span>
                      </>
                    ) : (
                      <span className="pd-muted">{c.away ? ({ suspended: "отстр.", leave: "отпуск", holiday: "праздн.", weekend: "вых." } as const)[c.away] : "—"}</span>
                    )}
                  </td>
                ))}
                <td className="pd-week-total">
                  <strong>{pctText(r.pct)}</strong>
                  <span className="pd-muted pd-small">
                    {fmtMinutes(r.factMin)} / {fmtMinutes(r.planMin)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {week.rows.length === 0 ? <p className="pd-muted pd-pad">За неделю нет данных.</p> : null}
    </section>
  );
}

function monthTitle(month: string) {
  const [y, m] = month.split("-").map(Number);
  const name = ["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"][m - 1] || month;
  return `${name} ${y}`;
}

function MonthView({
  data,
  act,
}: {
  data: DayPayload;
  act: (body: Record<string, unknown>, okText?: string) => Promise<boolean>;
}) {
  const month = data.month || monthOfYmd(data.ymd);
  return (
    <div className="pd-month-view" data-testid="monthplan">
      <section className="pd-summary" aria-label="План месяца" data-testid="month-summary">
        <div className="pd-summary-main">
          <div className="pd-summary-head">
            <span className="pd-summary-title">План месяца · {monthTitle(month)}</span>
          </div>
          <p className="pd-summary-meta">По проектам отдела «{data.deptLabel}».</p>
        </div>
      </section>
      {data.projects.length ? (
        data.projects.map((project) => (
          <section key={project.id} className="pd-project" data-testid={`project-${project.name}`}>
            <div className="pd-project-head">
              <h3>{project.name}</h3>
            </div>
            <MonthPlanBlock project={project} data={data} act={act} />
          </section>
        ))
      ) : (
        <p className="pd-muted pd-pad">Проектов пока нет.</p>
      )}
    </div>
  );
}

function MonthPlanBlock({
  project,
  data,
  act,
}: {
  project: DayPayload["projects"][number];
  data: DayPayload;
  act: (body: Record<string, unknown>, okText?: string) => Promise<boolean>;
}) {
  const month = project.monthPlan?.month || data.month || monthOfYmd(data.ymd);
  const mp = project.monthPlan;
  const [total, setTotal] = useSynced(mp?.exists ? fmtMinutes(mp.totalMinutes) : "");
  const [rows, setRows] = useSynced(mp?.shares ?? []);

  async function save(recalc = false) {
    if (recalc) {
      return act({ action: "recalcMonthPlan", projectId: project.id, month }, "Пересчитано с сегодня");
    }
    const shares = rows.map((s) => ({ userId: s.userId, minutes: s.minutes, manual: s.manual }));
    return act(
      { action: "setMonthPlan", projectId: project.id, month, value: total, shares },
      "План месяца сохранён и распределён",
    );
  }

  const tone = mp?.tone || "none";
  const totals = mp?.totals;

  return (
    <div className="pd-month" data-testid={`month-${project.name}`}>
      <div className="pd-month-head">
        <div className="pd-month-total">
          <Bar planMin={totals?.planMin ?? 0} factMin={totals?.factMin ?? null} status={tone === "none" ? "noplan" : tone} pct={totals?.pct ?? null} />
          <strong className={`pd-project-pct rd-fg-${readinessBand(totals?.pct ?? null)}`}>{pctText(totals?.pct ?? null)}</strong>
          <span>
            {fmtMinutes(totals?.factMin ?? null)} / {fmtMinutes(totals?.planMin ?? 0)} за месяц
          </span>
        </div>
      </div>
      {data.canPlan ? (
        <div className="pd-month-form">
          <label>
            Объём проекта
            <input
              type="text"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              placeholder="30 ч или 30:00"
              aria-label={`Объём месяца проекта ${project.name}`}
              data-testid={`month-total-${project.name}`}
            />
          </label>
        </div>
      ) : (
        <div className="pd-month-form">
          <p className="pd-month-note" data-testid={`month-total-${project.name}`}>
            Объём проекта: {mp?.exists ? fmtMinutes(mp.totalMinutes) : "не задан"}
          </p>
        </div>
      )}
      {rows.length ? (
        <table className="pd-month-shares" aria-label={`Доли месяца проекта ${project.name}`}>
          <thead>
            <tr>
              <th>Сотрудник</th>
              <th>Доля</th>
              {data.canPlan ? <th>Вручную</th> : null}
              <th>Факт / план</th>
              <th>%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr
                key={s.userId}
                className={[s.inTeam ? "" : "is-hang", s.overrun ? "is-overrun" : ""].filter(Boolean).join(" ") || undefined}
                data-testid={`month-share-${project.name}-${s.userId}`}
                data-overrun={s.overrun ? "1" : "0"}
              >
                <td>
                  {s.name}
                  {s.inTeam ? null : " (не в команде)"}
                  {s.vacationLabel ? <span className="pd-month-away" data-testid={`month-vacation-${project.name}`}>{s.vacationLabel}</span> : null}
                </td>
                <td>
                  {data.canPlan ? (
                    <input
                      type="text"
                      value={fmtMinutes(s.minutes)}
                      onChange={(e) => {
                        const parsed = parseMinutes(e.target.value, 16 * 60 * 31);
                        if (!parsed.ok || parsed.minutes === null) return;
                        setRows(rows.map((x, j) => (j === i ? { ...x, minutes: parsed.minutes!, manual: true } : x)));
                      }}
                      aria-label={`Доля ${s.name}`}
                    />
                  ) : (
                    fmtMinutes(s.minutes)
                  )}
                </td>
                {data.canPlan ? (
                  <td>
                    <label className="pd-check-label">
                      <input
                        type="checkbox"
                        className="pd-check"
                        checked={s.manual}
                        onChange={(e) =>
                          setRows(rows.map((x, j) => (j === i ? { ...x, manual: e.target.checked } : x)))
                        }
                      />{" "}
                      вручную
                    </label>
                  </td>
                ) : null}
                <td className="pd-month-fact">
                  <Bar planMin={s.planMin} factMin={s.factMin} status={s.extra ? "extra" : s.tone === "none" ? "noplan" : s.tone} pct={s.pct} />
                  <span className="pd-month-factnum" data-testid={`month-fact-${project.name}-${s.userId}`}>
                    {fmtMinutes(s.factMin)} / {fmtMinutes(s.planMin)}
                  </span>
                  {s.overrunHint ? (
                    <p className="pd-month-overrun" data-testid={`month-overrun-${project.name}-${s.userId}`}>
                      <AlertTriangle size={13} aria-hidden /> {s.overrunHint}
                    </p>
                  ) : null}
                </td>
                <td className={`pd-project-pct rd-fg-${readinessBand(s.pct)}`}>{s.extra ? <span className="pd-month-extra">вне плана</span> : pctText(s.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="pd-month-note">Добавьте сотрудников в команду, чтобы распределить объём.</p>
      )}
      {mp?.leftover ? (
        <p className="pd-month-note is-hang">Висящий остаток: {fmtMinutes(mp.leftover)} — перераспределите вручную.</p>
      ) : null}
      {data.canPlan ? (
        <div className="pd-month-actions">
          <button type="button" onClick={() => save(false)} data-testid={`month-save-${project.name}`}>
            Сохранить и распределить
          </button>
          {mp?.exists ? (
            <button type="button" onClick={() => save(true)} data-testid={`month-recalc-${project.name}`}>
              Пересчитать с сегодня
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="pd-month-note">
        Рабочие дни — без выходных, праздников РФ, отстранений, одобренных отпусков и дней с даты увольнения.
        Ручные дневные планы засчитываются в долю, автоматически раскладывается только остаток; перебор доли подсвечивается.
        План проекта не больше заданного объёма.
      </p>
    </div>
  );
}
