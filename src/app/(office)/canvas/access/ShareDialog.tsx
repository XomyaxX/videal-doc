"use client";

/**
 * Диалог «Поделиться» (макет 04-share, бриф sharing п.4). Поиск — только работающие сотрудники; роль по умолчанию
 * «Комментатор»; участники с меню роли и «Удалить»; «Общий доступ»: «Только приглашённые» (по умолчанию) и
 * переключатель «Отдел …» с ролью просмотр/комментарии; ссылка — «только участники» или просмотр/комментарии
 * для всех в разделе. Холсты в режиме совместимости (crm) — плашка «виден всем — сделать приватным?».
 * Права решает сервер; UI лишь прячет недоступные действия. Esc — закрыть, Tab — по кругу внутри диалога.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, Check, Link2, Lock, UserPlus, Users, X } from "lucide-react";
import type { CanvasRole } from "@/lib/canvas-access";
import type { SharingDto } from "@/lib/canvas-sharing";
import type { CanvasPerson } from "@/lib/canvas-people";
import { Avatar } from "./Avatar";
import { api } from "./client";
import "./access.css";

const ROLE_OPTS: { v: "viewer" | "commenter" | "editor"; label: string }[] = [
  { v: "viewer", label: "Просмотр" },
  { v: "commenter", label: "Комментатор" },
  { v: "editor", label: "Редактор" },
];
const RANK: Record<string, number> = { viewer: 1, commenter: 2, editor: 3, owner: 4 };

type Found = CanvasPerson & { access?: CanvasRole | null };

export function ShareDialog({ canvasId, onClose, onChanged }: { canvasId: string; onClose: () => void; onChanged?: (s: SharingDto) => void }) {
  const [data, setData] = useState<SharingDto | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [hi, setHi] = useState(0);
  const [pick, setPick] = useState<Found | null>(null);
  const [role, setRole] = useState<"viewer" | "commenter" | "editor">("commenter");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const returnFocus = useRef<Element | null>(null);

  const apply = useCallback(
    (s: SharingDto) => {
      setData(s);
      onChanged?.(s);
    },
    [onChanged],
  );

  useEffect(() => {
    returnFocus.current = document.activeElement;
    api<SharingDto>(`/api/canvas/${canvasId}/members`).then(apply, (e: Error) => setError(e.message));
    return () => {
      (returnFocus.current as HTMLElement | null)?.focus?.();
    };
  }, [apply, canvasId]);

  useEffect(() => {
    if (data) searchRef.current?.focus();
  }, [data]);

  // поиск с задержкой 200 мс
  useEffect(() => {
    if (!q.trim() || pick) {
      setFound([]);
      return;
    }
    const t = setTimeout(() => {
      api<{ people: Found[] }>(`/api/canvas/people?q=${encodeURIComponent(q.trim())}&fileId=${canvasId}`).then(
        (r) => {
          const taken = new Set([data?.owner?.id, ...(data?.members.map((m) => m.id) ?? [])]);
          setFound(r.people.filter((p) => !taken.has(p.id)).slice(0, 8));
          setHi(0);
        },
        () => setFound([]),
      );
    }, 200);
    return () => clearTimeout(t);
  }, [q, pick, canvasId, data]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const myRole = data?.myRole ?? "viewer";
  const canEditMembers = RANK[myRole] >= RANK.editor;
  const isOwner = myRole === "owner";
  const grantable = ROLE_OPTS.filter((o) => isOwner || RANK[o.v] <= RANK[myRole]);

  const invite = () =>
    run(async () => {
      if (!pick) return;
      const r = await api<{ sharing: SharingDto; warning: string | null }>(`/api/canvas/${canvasId}/members`, {
        method: "POST",
        body: JSON.stringify({ userId: pick.id, role }),
      });
      apply(r.sharing);
      setPick(null);
      setQ("");
      if (r.warning) setError(r.warning);
      searchRef.current?.focus();
    });

  const setMemberRole = (userId: string, r: string) =>
    run(async () => apply(await api<SharingDto>(`/api/canvas/${canvasId}/members/${userId}`, { method: "PATCH", body: JSON.stringify({ role: r }) })));
  const removeMember = (userId: string) =>
    run(async () => apply(await api<SharingDto>(`/api/canvas/${canvasId}/members/${userId}`, { method: "DELETE" })));
  const patchSharing = (body: Record<string, unknown>) =>
    run(async () => apply(await api<SharingDto>(`/api/canvas/${canvasId}/sharing`, { method: "PATCH", body: JSON.stringify(body) })));

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation(); // хоткеи редактора не срабатывают под модалкой
    if (e.key === "Escape") {
      e.preventDefault();
      if (found.length) setFound([]);
      else onClose();
      return;
    }
    if (e.key === "Tab" && boxRef.current) {
      const els = [...boxRef.current.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]")];
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const deptOn = data?.visibility === "department";
  const deptName = data ? (deptOn ? data.departmentName : data.myDepartmentName) : "";
  const linkText =
    data?.linkAccess === "view" ? "Ссылка откроет просмотр всем в разделе" : data?.linkAccess === "comment" ? "Ссылка даст комментарии всем в разделе" : "Ссылка откроется только у участников";

  return (
    <div className="cva-scrim cv-acc" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="share-scrim">
      <div ref={boxRef} className="cva-modal" role="dialog" aria-modal="true" aria-labelledby="cva-share-title" onKeyDown={onKey} data-testid="share-dialog">
        <div className="cva-modal-h">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="cva-share-title">Поделиться холстом</h2>
            <div className="muted ellipsis" style={{ marginTop: 2 }}>
              {data ? `${data.title} · ${data.visibility === "crm" ? "виден всем в разделе" : deptOn ? `отдел «${data.departmentName}»` : "доступ только у участников"}` : "Загружаю…"}
            </div>
          </div>
          <button type="button" className="cva-icon" aria-label="Закрыть" onClick={onClose} data-testid="share-close">
            <X className="i" />
          </button>
        </div>
        {data ? (
          <div className="cva-modal-b">
            {data.visibility === "crm" && isOwner ? (
              <div className="cva-banner" data-testid="share-crm-banner" role="status">
                <Lock className="i" style={{ marginTop: 2 }} />
                <div style={{ flex: 1 }}>
                  <b>Холст виден всем с доступом к разделу</b>
                  <div className="muted" style={{ fontSize: 12 }}>Так было до появления приватности. Сделать приватным? Останутся владелец и участники.</div>
                </div>
                <button type="button" className="cva-btn sm primary" disabled={busy} onClick={() => patchSharing({ visibility: "private" })} data-testid="share-make-private">
                  Сделать приватным
                </button>
              </div>
            ) : data.visibility === "crm" ? (
              <div className="cva-banner" role="status">
                <Lock className="i" style={{ marginTop: 2 }} /> Холст виден всем с доступом к разделу (старый режим). Изменить может владелец.
              </div>
            ) : null}
            {canEditMembers ? (
              <div style={{ display: "flex", gap: 8, position: "relative" }}>
                <div className="cva-input" style={{ flex: 1 }}>
                  <UserPlus className="i faint" />
                  {pick ? (
                    <span className="cva-badge accent" data-testid="share-picked">
                      {pick.name}
                      <button type="button" className="cva-icon sm" aria-label="Убрать" onClick={() => { setPick(null); searchRef.current?.focus(); }} style={{ width: 16, height: 16 }}>
                        <X className="i" style={{ width: 12, height: 12 }} />
                      </button>
                    </span>
                  ) : null}
                  <input
                    ref={searchRef}
                    value={pick ? "" : q}
                    onChange={(e) => {
                      setPick(null);
                      setQ(e.target.value);
                    }}
                    placeholder={pick ? "" : "Имя сотрудника"}
                    aria-label="Найти сотрудника"
                    role="combobox"
                    aria-expanded={found.length > 0}
                    aria-controls="cva-share-found"
                    data-testid="share-search"
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" && found.length) {
                        e.preventDefault();
                        setHi((h) => (h + 1) % found.length);
                      } else if (e.key === "ArrowUp" && found.length) {
                        e.preventDefault();
                        setHi((h) => (h - 1 + found.length) % found.length);
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (found[hi]) {
                          setPick(found[hi]);
                          setFound([]);
                        } else if (pick) invite();
                      }
                    }}
                  />
                </div>
                <select className="cva-select" value={role} onChange={(e) => setRole(e.target.value as typeof role)} aria-label="Роль приглашённого" data-testid="share-role">
                  {grantable.map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="cva-btn primary" disabled={!pick || busy} onClick={invite} data-testid="share-invite">
                  Пригласить
                </button>
                {found.length ? (
                  <div className="cva-pop" id="cva-share-found" role="listbox" style={{ left: 0, top: 38, width: 360 }} data-testid="share-found">
                    {found.map((p, i) => (
                      <div
                        key={p.id}
                        role="option"
                        aria-selected={i === hi}
                        className="cva-opt-row"
                        onMouseEnter={() => setHi(i)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setPick(p);
                          setFound([]);
                        }}
                      >
                        <Avatar id={p.id} name={p.name} src={p.avatar} initials={p.initials} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="ellipsis" style={{ fontWeight: 500 }}>{p.name}</div>
                          <div className="muted ellipsis" style={{ fontSize: 12 }}>
                            {[p.position, p.department].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        {p.access ? <span className="faint" style={{ fontSize: 12 }}>уже есть доступ</span> : i === hi ? <span className="faint" style={{ fontSize: 12 }}>Enter</span> : null}
                      </div>
                    ))}
                    <div className="faint" style={{ fontSize: 12, padding: "6px 8px 4px" }}>Показываются только работающие сотрудники</div>
                  </div>
                ) : null}
              </div>
            ) : null}
            {error ? <div className="cva-err" role="alert" data-testid="share-error">{error}</div> : null}
            <div style={{ marginTop: 8 }} data-testid="share-members">
              {data.owner ? (
                <div className="cva-person">
                  <Avatar id={data.owner.id} name={data.owner.name} src={data.owner.avatar} initials={data.owner.initials} size="lg" />
                  <div className="who">
                    <div className="name ellipsis">{data.owner.name}</div>
                    <div className="sub ellipsis">{[data.owner.position, data.owner.department].filter(Boolean).join(" · ")}</div>
                  </div>
                  <span className="muted" style={{ fontWeight: 500, paddingRight: 8 }}>Владелец</span>
                </div>
              ) : null}
              {data.members.map((m) => {
                const editable = canEditMembers && (isOwner || RANK[m.role] <= RANK[myRole]);
                return (
                  <div className="cva-person" key={m.id} data-testid={`share-member-${m.id}`}>
                    <Avatar id={m.id} name={m.name} src={m.avatar} initials={m.initials} size="lg" />
                    <div className="who">
                      <div className="name ellipsis">{m.name}</div>
                      <div className="sub ellipsis">{[m.position, m.department].filter(Boolean).join(" · ")}</div>
                    </div>
                    {editable ? (
                      <select
                        className="cva-select ghost"
                        value={m.role}
                        aria-label={`Роль: ${m.name}`}
                        disabled={busy}
                        onChange={(e) => {
                          if (e.target.value === "remove") {
                            if (confirm(`Убрать доступ у ${m.name}?`)) removeMember(m.id);
                          } else setMemberRole(m.id, e.target.value);
                        }}
                        data-testid="share-member-role"
                      >
                        {ROLE_OPTS.filter((o) => isOwner || RANK[o.v] <= RANK[myRole]).map((o) => (
                          <option key={o.v} value={o.v}>
                            {o.label}
                          </option>
                        ))}
                        <option value="remove">Удалить</option>
                      </select>
                    ) : (
                      <span className="muted" style={{ fontWeight: 500, paddingRight: 8 }}>{ROLE_OPTS.find((o) => o.v === m.role)?.label ?? m.role}</span>
                    )}
                  </div>
                );
              })}
            </div>
            {data.visibility !== "crm" ? (
              <>
                <div className="cva-sec-title" style={{ borderTop: "1px solid var(--cv-divider)", paddingTop: 12 }}>Общий доступ</div>
                <button
                  type="button"
                  className={`cva-opt ${!deptOn ? "on" : ""}`}
                  disabled={!isOwner || busy}
                  onClick={() => deptOn && patchSharing({ visibility: "private" })}
                  aria-pressed={!deptOn}
                  data-testid="share-private"
                >
                  <span className="ico"><Lock className="i" /></span>
                  <span style={{ flex: 1 }}>
                    <b style={{ fontWeight: 600 }}>Только приглашённые</b>
                    <span className="muted" style={{ display: "block", fontSize: 12 }}>Холст не виден в списке у остальных сотрудников</span>
                  </span>
                  {!deptOn ? <Check className="i" /> : null}
                </button>
                <div className={`cva-opt ${deptOn ? "on" : ""}`} data-testid="share-dept">
                  <span className="ico"><Building2 className="i" /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontWeight: 600 }}>{deptName ? `Отдел «${deptName}»` : "Отдел не указан"}</b>
                    <span className="muted" style={{ display: "block", fontSize: 12 }}>
                      {deptOn ? (data.departmentRole === "commenter" ? "Сотрудники отдела комментируют" : "Сотрудники отдела смотрят") : "Выключено · можно дать просмотр или комментарии"}
                    </span>
                  </span>
                  {deptOn && isOwner ? (
                    <select
                      className="cva-select ghost"
                      value={data.departmentRole}
                      aria-label="Роль отдела"
                      onChange={(e) => patchSharing({ departmentRole: e.target.value })}
                      data-testid="share-dept-role"
                    >
                      <option value="viewer">Просмотр</option>
                      <option value="commenter">Комментарии</option>
                    </select>
                  ) : null}
                  <button
                    type="button"
                    role="switch"
                    className="cva-switch"
                    aria-checked={deptOn}
                    aria-label="Открыть отделу"
                    disabled={!isOwner || busy || (!deptOn && !data.myDepartmentId && !data.departmentId)}
                    onClick={() => patchSharing(deptOn ? { visibility: "private" } : { visibility: "department", departmentId: data.departmentId || data.myDepartmentId })}
                    data-testid="share-dept-toggle"
                  />
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <div className="cva-modal-b muted">{error || "Загружаю участников…"}</div>
        )}
        <div className="cva-modal-f">
          <button
            type="button"
            className="cva-btn ghost"
            onClick={async () => {
              await navigator.clipboard?.writeText(`${location.origin}/canvas/${canvasId}`).catch(() => undefined);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            data-testid="share-copy"
          >
            <Link2 className="i" /> {copied ? "Скопировано" : "Копировать ссылку"}
          </button>
          {isOwner && data && data.visibility !== "crm" ? (
            <select
              className="cva-select ghost"
              value={data.linkAccess}
              aria-label="Доступ по ссылке"
              style={{ maxWidth: 220 }}
              onChange={(e) => patchSharing({ linkAccess: e.target.value })}
              data-testid="share-link"
            >
              <option value="none">Ссылка — только участникам</option>
              <option value="view">Просмотр всем в разделе</option>
              <option value="comment">Комментарии всем в разделе</option>
            </select>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>{linkText}</span>
          )}
          <button type="button" className="cva-btn primary" style={{ marginLeft: "auto" }} onClick={onClose} data-testid="share-done">
            Готово
          </button>
        </div>
      </div>
    </div>
  );
}

/** Кнопка «Поделиться» для топбара (замок — приватный). */
export function ShareButton({ canvasId, visibility: initialVisibility, compact }: { canvasId: string; visibility: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [visibility, setVisibility] = useState(initialVisibility);
  return (
    <span className="cv-acc" style={{ display: "inline-flex" }}>
      <button type="button" className={`cva-btn primary ${compact ? "sm" : ""}`} onClick={() => setOpen(true)} data-testid="share-open" aria-haspopup="dialog">
        {visibility === "private" ? <Lock className="i" /> : <Users className="i" />}
        Поделиться
      </button>
      {open ? <ShareDialog canvasId={canvasId} onClose={() => setOpen(false)} onChanged={(s) => setVisibility(s.visibility)} /> : null}
    </span>
  );
}
