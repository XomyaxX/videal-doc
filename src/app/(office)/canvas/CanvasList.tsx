"use client";

import "./[id]/canvas.css";
import "@videal-doc/canvas-fonts/fonts.css";
import { fmtOmsk } from "@/lib/canvas-time";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Frame,
  ImageIcon,
  LayoutTemplate,
  LayoutGrid,
  List as ListIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import type { CanvasAccess, CanvasFileDto } from "@/lib/canvas";
import { ListAccess, NewVisibility } from "./access/ListAccess"; // 2.1-a: бейджи доступа и «Кто видит»
import { TemplateGallery } from "./templates/TemplateGallery"; // волна 5, п.52
import type { CanvasTemplate } from "@/lib/canvas-templates/catalog";

type Opt = { id: string; name?: string; title?: string };
type Kind = "all" | "design" | "board";

async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.error || `Ошибка ${res.status}`));
  return json;
}

/** «5 мин назад», «вчера»; старше недели — дата по Омску. */
function fmtRel(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return "только что";
  if (m < 60) return `${m} мин назад`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  if (d === 1) return "вчера";
  if (d < 7) return `${d} дн назад`;
  return fmtOmsk(new Date(iso));
}

function initials(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase() || "?";
}
function avColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(--cv-av-${(h % 6) + 1})`;
}

function KindIcon({ kind }: { kind: string }) {
  return kind === "design" ? (
    <span className="cv-kind cv-kind-design" title="Дизайн">
      <Frame className="h-4 w-4" />
    </span>
  ) : (
    <span className="cv-kind cv-kind-board" title="Мудборд">
      <StickyNote className="h-4 w-4" />
    </span>
  );
}

export function CanvasList({
  initial,
  initialTrash,
  access,
  departments,
  tasks,
  meId,
  myDepartmentName = null,
}: {
  initial: CanvasFileDto[];
  initialTrash: CanvasFileDto[];
  access: CanvasAccess;
  departments: Opt[];
  tasks: Opt[];
  meId: string;
  myDepartmentName?: string | null;
}) {
  const router = useRouter();
  const [files, setFiles] = useState(initial);
  const [trash, setTrash] = useState(initialTrash);
  const [kind, setKind] = useState<Kind>("all");
  const [showTrash, setShowTrash] = useState(false);
  const [mine, setMine] = useState(false);
  const [dept, setDept] = useState("");
  const [sort, setSort] = useState<"recent" | "title">("recent");
  const [view, setView] = useState<"grid" | "rows">("grid");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [visibility, setVisibility] = useState<"private" | "department">("private");
  const [menu, setMenu] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const createRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!createOpen && !menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === "Escape") {
          setCreateOpen(false);
          setMenu(null);
        }
        return;
      }
      const el = e.target as HTMLElement;
      if (createOpen && createRef.current && !createRef.current.contains(el)) setCreateOpen(false);
      if (menu && !el.closest(`[data-menu="${menu}"]`)) setMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [createOpen, menu]);

  async function reload() {
    const [a, b] = await Promise.all([api("/api/canvas"), api("/api/canvas?trash=1")]);
    setFiles(a.files as CanvasFileDto[]);
    setTrash(b.files as CanvasFileDto[]);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const create = (k: "design" | "board") =>
    run(async () => {
      const res = await api("/api/canvas", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim() || (k === "design" ? "Новый дизайн" : "Новый мудборд"),
          kind: k,
          departmentId: departmentId || null,
          workBoardTaskId: taskId || null,
          visibility,
        }),
      });
      router.push(`/canvas/${(res.file as CanvasFileDto).id}`);
    });
  // Волна 5, п.52: новый холст из шаблона — те же поля, что у пустого (видимость, отдел, карточка), тип — из шаблона.
  const createFromTemplate = (tpl: CanvasTemplate) =>
    run(async () => {
      const res = await api("/api/canvas", {
        method: "POST",
        body: JSON.stringify({
          templateId: tpl.id,
          kind: tpl.kind,
          ...(title.trim() ? { title: title.trim() } : {}),
          departmentId: departmentId || null,
          workBoardTaskId: taskId || null,
          visibility,
        }),
      });
      router.push(`/canvas/${(res.file as CanvasFileDto).id}`);
    });

  // 2.1-a: роль на файл с сервера (myRole): в корзину/восстановить — владелец (и canvas.manage), переименовать — editor+.
  const canTrash = (f: CanvasFileDto) => f.myRole === "owner" || (!f.myRole && access.edit && (access.manage || f.ownerId === meId));
  const canRename = (f: CanvasFileDto) => f.myRole === "owner" || f.myRole === "editor";
  const q = query.trim().toLocaleLowerCase("ru-RU");
  const source = showTrash ? trash : files;
  const list = useMemo(() => {
    const out = source.filter(
      (f) =>
        (kind === "all" || (kind === "design" ? f.kind === "design" : f.kind !== "design")) &&
        (!mine || f.ownerId === meId) &&
        (!dept || f.departmentId === dept) &&
        (!q || f.title.toLocaleLowerCase("ru-RU").includes(q)),
    );
    return sort === "title" ? [...out].sort((a, b) => a.title.localeCompare(b.title, "ru")) : [...out].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [source, kind, mine, meId, dept, q, sort]);
  const filtered = Boolean(q || mine || dept || kind !== "all");
  const nothingAtAll = !showTrash && files.length === 0;
  const counts = { all: files.length, design: files.filter((f) => f.kind === "design").length, board: files.filter((f) => f.kind !== "design").length };

  const actions = (f: CanvasFileDto) => (
    <div className="cv-pop absolute right-0 top-9 w-52" role="menu" data-menu={f.id}>
      {showTrash ? (
        canTrash(f) ? (
          <button
            type="button"
            role="menuitem"
            className="cv-menu-item"
            onClick={() =>
              run(async () => {
                setMenu(null);
                await api(`/api/canvas/${f.id}`, { method: "PATCH", body: JSON.stringify({ restore: true }) });
                await reload();
              })
            }
          >
            <RotateCcw className="h-4 w-4" /> Восстановить
          </button>
        ) : (
          <span className="cv-menu-item cv-muted">Восстановить может владелец</span>
        )
      ) : (
        <>
          <Link role="menuitem" className="cv-menu-item" href={`/canvas/${f.id}`}>
            <ExternalLink className="h-4 w-4" /> Открыть
          </Link>
          {access.edit ? (
            <>
              {canRename(f) ? (
                <button
                  type="button"
                  role="menuitem"
                  className="cv-menu-item"
                  onClick={() => {
                    setMenu(null);
                    setEditing(f.id);
                    setEditTitle(f.title);
                  }}
                >
                  <Pencil className="h-4 w-4" /> Переименовать
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="cv-menu-item"
                onClick={() =>
                  run(async () => {
                    setMenu(null);
                    await api(`/api/canvas/${f.id}/duplicate`, { method: "POST" });
                    await reload();
                  })
                }
              >
                <Copy className="h-4 w-4" /> Дублировать
              </button>
            </>
          ) : null}
          {canTrash(f) ? (
            <button
              type="button"
              role="menuitem"
              className="cv-menu-item"
              style={{ color: "var(--cv-danger)" }}
              onClick={() =>
                run(async () => {
                  setMenu(null);
                  if (!confirm(`Убрать «${f.title}» в корзину? Восстановить можно из корзины.`)) return;
                  await api(`/api/canvas/${f.id}`, { method: "DELETE" });
                  await reload();
                })
              }
            >
              <Trash2 className="h-4 w-4" /> В корзину
            </button>
          ) : null}
        </>
      )}
    </div>
  );

  const titleOrEdit = (f: CanvasFileDto) =>
    editing === f.id ? (
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api(`/api/canvas/${f.id}`, { method: "PATCH", body: JSON.stringify({ title: editTitle }) });
            setEditing(null);
            await reload();
          });
        }}
      >
        <span className="cv-input min-w-0 flex-1" style={{ height: "var(--cv-h-sm)" }}>
          <input autoFocus value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={200} aria-label="Новое название" />
        </span>
        <button type="submit" className="cv-btn cv-btn-primary cv-btn-sm">
          OK
        </button>
        <button type="button" className="cv-icon-btn cv-icon-btn-sm" aria-label="Отмена" onClick={() => setEditing(null)}>
          <X className="h-4 w-4" />
        </button>
      </form>
    ) : showTrash ? (
      <div className="cv-card-title truncate">{f.title}</div>
    ) : (
      <Link href={`/canvas/${f.id}`} className="cv-card-title block truncate" title={f.title}>
        {f.title}
      </Link>
    );

  const sub = (f: CanvasFileDto) => (
    <span suppressHydrationWarning title={`изм. ${fmtOmsk(new Date(f.updatedAt))} (Омск)`}>
      Изменено {fmtRel(f.updatedAt, now)}
      {f.departmentName ? ` · ${f.departmentName}` : ""}
    </span>
  );

  const thumb = (f: CanvasFileDto, cls = "") => (
    <Link href={showTrash ? "#" : `/canvas/${f.id}`} className={`cv-thumb ${cls}`} tabIndex={-1} aria-hidden>
      {f.hasThumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/canvas/${f.id}/thumb?v=${f.version}`} alt="" loading="lazy" draggable={false} />
      ) : (
        <ImageIcon className="h-8 w-8" />
      )}
    </Link>
  );

  return (
    <div className="cv-root cv-list rounded-[var(--cv-r-4)]" data-testid="canvas-list">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="cv-h1 mr-2">Холст</h1>
        <label className="cv-input w-full max-w-[360px] flex-1">
          <Search className="h-4 w-4" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по названию" aria-label="Поиск по названию" data-testid="canvas-search" />
          {query ? (
            <button type="button" className="cv-icon-btn cv-icon-btn-sm" aria-label="Очистить поиск" onClick={() => setQuery("")}>
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </label>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            className={`cv-btn cv-btn-ghost ${showTrash ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={showTrash}
            onClick={() => setShowTrash((v) => !v)}
            data-testid="canvas-tab-trash"
          >
            <Trash2 className="h-4 w-4" /> Корзина <span className="cv-faint cv-num">{trash.length}</span>
          </button>
          {access.edit ? (
            <div className="relative" ref={createRef}>
              <div className="cv-split">
                <button type="button" className="cv-btn cv-btn-primary" onClick={() => setCreateOpen((v) => !v)} aria-expanded={createOpen} data-testid="canvas-new">
                  <Plus className="h-4 w-4" /> Новый холст
                </button>
                <button type="button" className="cv-btn cv-btn-primary" aria-label="Варианты создания" onClick={() => setCreateOpen((v) => !v)}>
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
              {createOpen ? (
                <div className="cv-pop absolute right-0 top-10 w-80 p-3" role="dialog" aria-label="Новый холст">
                  <button type="button" className="cv-menu-item" disabled={busy} onClick={() => void create("design")} data-testid="canvas-create">
                    <span className="cv-kind cv-kind-design">
                      <Frame className="h-4 w-4" />
                    </span>
                    <span>
                      <b className="block text-[length:var(--cv-fs-13)] font-semibold">Дизайн-файл</b>
                      <span className="cv-muted text-[length:var(--cv-fs-12)]">Фреймы, слои, экспорт</span>
                    </span>
                  </button>
                  <button type="button" className="cv-menu-item mt-1" disabled={busy} onClick={() => void create("board")} data-testid="canvas-create-board">
                    <span className="cv-kind cv-kind-board">
                      <StickyNote className="h-4 w-4" />
                    </span>
                    <span>
                      <b className="block text-[length:var(--cv-fs-13)] font-semibold">Мудборд</b>
                      <span className="cv-muted text-[length:var(--cv-fs-12)]">Стикеры, референсы, заметки</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="cv-menu-item mt-1"
                    disabled={busy}
                    onClick={() => {
                      setCreateOpen(false);
                      setGalleryOpen(true);
                    }}
                    data-testid="canvas-create-template"
                  >
                    <span className="cv-kind">
                      <LayoutTemplate className="h-4 w-4" />
                    </span>
                    <span>
                      <b className="block text-[length:var(--cv-fs-13)] font-semibold">Из шаблона…</b>
                      <span className="cv-muted text-[length:var(--cv-fs-12)]">Ретро, канбан, раскадровка и ещё 5</span>
                    </span>
                  </button>
                  <div className="mt-3 grid gap-2 border-t border-line pt-3">
                    <NewVisibility value={visibility} onChange={setVisibility} departmentName={myDepartmentName} />
                    <label className="cv-input">
                      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название (необязательно)" maxLength={200} aria-label="Название" />
                    </label>
                    <select className="cv-input text-[color:var(--cv-text)]" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Отдел">
                      <option value="">Отдел — не выбран</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <select className="cv-input text-[color:var(--cv-text)]" value={taskId} onChange={(e) => setTaskId(e.target.value)} aria-label="Карточка доски задач">
                      <option value="">Карточка доски задач — нет</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {!nothingAtAll ? (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="cv-seg" role="group" aria-label="Тип">
            {(
              [
                ["all", "Все", counts.all],
                ["design", "Дизайн", counts.design],
                ["board", "Мудборды", counts.board],
              ] as const
            ).map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} data-testid={`canvas-tab-${k}`}>
                {label} <span className="cv-faint cv-num">{n}</span>
              </button>
            ))}
          </div>
          <button type="button" className="cv-chip" aria-pressed={mine} onClick={() => setMine((v) => !v)}>
            Мои
          </button>
          {departments.length ? (
            <select className="cv-chip" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Отдел" aria-pressed={Boolean(dept)}>
              <option value="">Все отделы</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            <button type="button" className="cv-btn cv-btn-ghost cv-btn-sm" onClick={() => setSort((s) => (s === "recent" ? "title" : "recent"))} title="Сортировка">
              {sort === "recent" ? <Clock className="h-4 w-4" /> : <ArrowDownAZ className="h-4 w-4" />}
              {sort === "recent" ? "Недавние" : "По названию"}
            </button>
            <div className="cv-seg" role="group" aria-label="Вид">
              <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")} aria-label="Сетка" title="Сетка">
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button type="button" aria-pressed={view === "rows"} onClick={() => setView("rows")} aria-label="Список" title="Список">
                <ListIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-[length:var(--cv-fs-13)]" style={{ color: "var(--cv-danger)" }}>
          {error}
        </p>
      ) : null}

      {nothingAtAll ? (
        <div className="cv-empty" data-testid="canvas-empty">
          <div className="cv-empty-art" aria-hidden>
            <span className="a" />
            <span className="b">Идеи</span>
            <span className="c">
              <Plus className="h-4 w-4" />
            </span>
          </div>
          <h2 className="text-[length:var(--cv-fs-20)] font-semibold">Здесь появятся ваши холсты</h2>
          <p className="cv-muted mt-2 max-w-md">Дизайн-файл — для макетов с фреймами и слоями. Мудборд — для референсов, стикеров и заметок команды.</p>
          {access.edit ? (
            <div className="mt-5 flex gap-2">
              <button type="button" className="cv-btn cv-btn-primary cv-btn-lg" disabled={busy} onClick={() => void create("design")}>
                <Frame className="h-4 w-4" /> Новый дизайн
              </button>
              <button type="button" className="cv-btn cv-btn-lg" disabled={busy} onClick={() => void create("board")}>
                <StickyNote className="h-4 w-4" /> Новый мудборд
              </button>
              <button type="button" className="cv-btn cv-btn-lg" disabled={busy} onClick={() => setGalleryOpen(true)} data-testid="canvas-empty-template">
                <LayoutTemplate className="h-4 w-4" /> Из шаблона
              </button>
            </div>
          ) : (
            <p className="cv-faint mt-4">Создавать холсты могут сотрудники с правом редактирования.</p>
          )}
        </div>
      ) : (
        <>
          <h2 className="cv-h2">
            {showTrash ? "Корзина" : sort === "recent" ? "Недавние" : "Все холсты"}
            {showTrash ? <span className="cv-muted ml-2 font-normal">Из корзины можно только восстановить. Окончательного удаления нет.</span> : null}
          </h2>
          {list.length === 0 ? (
            <div className="cv-empty py-12">
              <h3 className="text-[length:var(--cv-fs-16)] font-semibold">{showTrash ? "Корзина пуста" : "Ничего не найдено"}</h3>
              {filtered ? (
                <button
                  type="button"
                  className="cv-btn mt-3"
                  onClick={() => {
                    setQuery("");
                    setMine(false);
                    setDept("");
                    setKind("all");
                  }}
                >
                  Сбросить фильтры
                </button>
              ) : null}
            </div>
          ) : view === "grid" ? (
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
              {list.map((f, i) => (
                <div key={f.id} className="cv-card" style={{ animationDelay: `calc(var(--cv-d-fast) * ${Math.min(i, 8)} / 4)` }} data-testid="canvas-card">
                  {thumb(f)}
                  <span className="cv-pill cv-badge cv-badge-glass">{f.kind === "design" ? "Дизайн" : "Мудборд"}</span>
                  <div className="cv-hover-acts" data-menu={f.id}>
                    <button type="button" className="cv-icon-btn" aria-label={`Действия: ${f.title}`} aria-haspopup="menu" aria-expanded={menu === f.id} onClick={() => setMenu(menu === f.id ? null : f.id)}>
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    {menu === f.id ? actions(f) : null}
                  </div>
                  <div className="cv-card-meta">
                    <KindIcon kind={f.kind} />
                    <div className="min-w-0 flex-1">
                      {titleOrEdit(f)}
                      <div className="cv-card-sub truncate">{sub(f)}</div>
                      {showTrash ? null : <ListAccess f={f} />}
                    </div>
                    {f.updatedByName ? (
                      <span className="cv-av" style={{ background: avColor(f.updatedByName) }} title={f.updatedByName}>
                        {initials(f.updatedByName)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[var(--cv-r-4)] border border-line bg-card">
              {list.map((f) => (
                <div key={f.id} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0" data-testid="canvas-row">
                  <div className="w-[72px] shrink-0 overflow-hidden rounded-[var(--cv-r-2)]">{thumb(f)}</div>
                  <KindIcon kind={f.kind} />
                  <div className="min-w-0 flex-1">
                    {titleOrEdit(f)}
                    {showTrash ? null : <ListAccess f={f} />}
                  </div>
                  <div className="cv-muted hidden w-56 truncate text-[length:var(--cv-fs-12)] md:block">{sub(f)}</div>
                  <div className="cv-muted hidden w-40 truncate text-[length:var(--cv-fs-12)] lg:block">{f.updatedByName}</div>
                  <div className="relative" data-menu={f.id}>
                    <button type="button" className="cv-icon-btn" aria-label={`Действия: ${f.title}`} onClick={() => setMenu(menu === f.id ? null : f.id)}>
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    {menu === f.id ? actions(f) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {galleryOpen ? (
        <TemplateGallery mode="create" busy={busy} error={error} onPick={createFromTemplate} onClose={() => setGalleryOpen(false)} />
      ) : null}
    </div>
  );
}
