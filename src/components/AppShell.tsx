"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Bot,
  CalendarCheck,
  CalendarDays,
  Boxes,
  ClipboardCheck,
  Clapperboard,
  Database,
  FileStack,
  FilePenLine,
  FileText,
  GraduationCap,
  Home,
  Inbox,
  Library,
  LifeBuoy,
  Menu,
  MessageCircle,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shapes,
  Users,
  UserRound,
  Video,
  Waypoints,
  X,
} from "lucide-react";
import { AccountSwitcher } from "./AccountSwitcher";
import { ValeraPanel } from "./ValeraPanel";
import { useSidebarCollapsed } from "./useSidebarCollapsed";
import { cn } from "./ui";
import type { SessionUser } from "@/lib/types";
import { dayplanUrl } from "@/lib/dayplan-only";
import { userCan } from "@/lib/types";

const SECTIONS = [
  { id: "day", label: "День" },
  { id: "work", label: "Работа" },
  { id: "papers", label: "Бумаги" },
  { id: "office", label: "Офис" },
  { id: "cabinet", label: "Кабинет" },
] as const;

const NAV = [
  { href: "/", label: "Мне нужно", icon: Home, perm: null, section: "day" },
  { href: "/chat", label: "Чаты", icon: MessageCircle, perm: null, section: "day" },
  { href: "/prod", label: "Производство", icon: Clapperboard, perm: "prod.view" as const, section: "work" },
  { href: "/library", label: "Хранилище", icon: Library, perm: "prod.work" as const, section: "work" },
  { href: "/data", label: "Data", icon: Database, perm: "data.view" as const, section: "work" },
  { href: "/learn", label: "Обучение", icon: GraduationCap, perm: null, section: "work" },
  { href: "/calendar", label: "Календарь", icon: CalendarDays, perm: null, section: "work" },
  { href: "/board", label: "Доска задач", icon: Waypoints, perm: null, section: "work" },
  { href: "/canvas", label: "Холст", icon: Shapes, perm: null, section: "work" },
  { href: "/meet", label: "Совещания", icon: Video, perm: null, section: "work" },
  { href: "/documents", label: "Документы", icon: FileText, perm: null, section: "papers" },
  { href: "/registry", label: "Журнал", icon: Inbox, perm: null, section: "papers" },
  { href: "/requests", label: "Запросы", icon: Package, perm: "requests.create" as const, section: "papers" },
  { href: "/statements", label: "Заявления", icon: FilePenLine, perm: "hrdocs.create" as const, section: "papers" },
  { href: "/finance", label: "Финансы", icon: FileStack, perm: "finance.create" as const, section: "papers" },
  { href: "/employees", label: "Сотрудники", icon: Users, perm: "users.view" as const, section: "office" },
  { href: "/inventory", label: "Инвентарь", icon: Boxes, perm: null, section: "office" },
  { href: "/duty", label: "Графики", icon: CalendarCheck, perm: null, section: "office" },
  { href: "/support", label: "IT-заявки", icon: LifeBuoy, perm: null, section: "office" },
  { href: "/control", label: "Контроль", icon: ClipboardCheck, perm: "presence.review" as const, section: "office" },
  { href: "/profile", label: "Профиль", icon: UserRound, perm: null, section: "cabinet" },
  { href: "/admin", label: "Админка", icon: Settings, perm: "users.manage" as const, section: "cabinet" },
];

function itemActive(rawHref: string, path: string) {
  const href = rawHref.split("?")[0];
  const inFinance = ["/scan", "/advances", "/funds"].some((p) => path.startsWith(p));
  if (href === "/") return path === "/";
  if (href === "/finance") return path.startsWith("/finance") || inFinance;
  if (href === "/prod") return path.startsWith("/prod");
  if (href === "/library") return path.startsWith("/library");
  if (href === "/data") return path === "/data" || path.startsWith("/data/");
  if (href === "/learn") return path === "/learn" || path.startsWith("/learn/");
  if (href === "/documents") return path.startsWith("/documents");
  if (href === "/registry") return path.startsWith("/registry");
  if (href === "/requests") return path.startsWith("/requests");
  if (href === "/statements") return path.startsWith("/statements");
  if (href === "/profile") return path.startsWith("/profile");
  return path.startsWith(href);
}

function NavLink({
  href,
  label,
  icon: Icon,
  path,
  onClick,
  badge,
}: {
  href: string;
  label: string;
  icon: typeof Home;
  path: string;
  onClick?: () => void;
  badge?: number;
}) {
  const active = itemActive(href, path);
  return (
    <Link
      href={href}
      onClick={onClick}
      data-tip={label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "vd-nav-item flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px]",
        active ? "bg-white/15 font-semibold" : "text-white/80 hover:bg-white/10",
      )}
    >
      <Icon size={18} className="shrink-0" aria-hidden />
      <span className="vd-label min-w-0 truncate">{label}</span>
      {badge && badge > 0 ? (
        <span className="vd-badge ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-bold">{badge > 99 ? "99+" : badge}</span>
      ) : null}
    </Link>
  );
}

const EMPLOYEE_PRIMARY = ["/", "/chat", "/prod", "/learn", "/documents", "/finance", "/calendar", "/meet", "/duty"];

function slimEmployeeNav(user: SessionUser) {
  return user.roleCode === "employee" && !userCan(user, "users.manage") && !userCan(user, "prod.manage");
}

export function AppShell({
  user,
  unread,
  chatUnread = 0,
  orgShort = "ООО «Видеаль Медиа»",
  prodTaskCount = 0,
  supportEnabled = false,
  supportCount = 0,
  showWorkBoard = false,
  showCanvas = false,
  children,
}: {
  user: SessionUser;
  unread: number;
  chatUnread?: number;
  orgShort?: string;
  prodTaskCount?: number;
  supportEnabled?: boolean;
  supportCount?: number;
  showWorkBoard?: boolean;
  showCanvas?: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const isChat = path.startsWith("/chat");
  const isBoard = path === "/board" || path.startsWith("/board/") || /^\/canvas\/[^/]+/.test(path);
  const slim = slimEmployeeNav(user);
  // Флаг prod.dayplan_only: «Производство» ведёт сразу в «План дня» отдела, без счётчика задач.
  const only = user.dayplanOnly || null;
  const go = (href: string) => (href === "/prod" && only ? dayplanUrl(only) : href);
  const prodBadge = only ? 0 : prodTaskCount;
  const items = NAV.filter((i) => {
    if (i.href === "/support" && !supportEnabled) return false;
    if (i.href === "/board" && !showWorkBoard) return false;
    if (i.href === "/canvas" && !showCanvas) return false;
    if (user.roleCode === "remote" && (i.href === "/inventory" || i.href === "/duty" || i.href === "/library")) return false;
    return !i.perm || userCan(user, i.perm);
  });
  const primary = slim ? items.filter((i) => EMPLOYEE_PRIMARY.includes(i.href)) : items;
  const extra = slim ? items.filter((i) => !primary.some((p) => p.href === i.href)) : [];
  const [more, setMore] = useState(false);
  const [valera, setValera] = useState(false);
  const { collapsed, toggle: toggleSidebar } = useSidebarCollapsed();
  // Подсказка у иконок свёрнутой панели (наведение и фокус с клавиатуры); position: fixed — не режется прокруткой nav.
  const [tip, setTip] = useState<{ text: string; y: number; path: string } | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const showTip = (t: EventTarget | null) => {
    if (!collapsed) return setTip(null);
    const el = (t as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
    if (!el || !asideRef.current?.contains(el)) return setTip(null);
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip || "", y: r.top + r.height / 2, path });
  };
  useEffect(() => {
    if (!tip) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setTip(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tip]);
  const [liveChat, setLiveChat] = useState(chatUnread);
  useEffect(() => {
    setLiveChat(chatUnread);
  }, [chatUnread]);
  const [liveSupport, setLiveSupport] = useState(supportCount);
  useEffect(() => {
    setLiveSupport(supportCount);
  }, [supportCount]);
  useEffect(() => {
    if (!supportEnabled) return;
    const pull = async () => {
      if (document.visibilityState === "hidden") return;
      const res = await fetch("/api/support/badge", { cache: "no-store" }).catch(() => null);
      if (!res || !res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (typeof data.count === "number") setLiveSupport(data.count);
    };
    void pull();
    const onChange = () => void pull();
    window.addEventListener("vd-support-changed", onChange);
    const t = setInterval(() => void pull(), 15000);
    return () => {
      clearInterval(t);
      window.removeEventListener("vd-support-changed", onChange);
    };
  }, [supportEnabled, path]);
  useEffect(() => {
    let paused = false;
    const onHeavy = (e: Event) => {
      paused = Boolean((e as CustomEvent).detail);
    };
    window.addEventListener("vd-heavy-download", onHeavy);
    const tick = async () => {
      if (paused || document.visibilityState === "hidden") return;
      const res = await fetch("/api/chat/me").catch(() => null);
      if (!res || !res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (typeof data.unread === "number") setLiveChat(data.unread);
    };
    const t = setInterval(() => void tick(), 8000);
    return () => {
      clearInterval(t);
      window.removeEventListener("vd-heavy-download", onHeavy);
    };
  }, []);
  const tabs = [
    items.find((i) => i.href === "/"),
    items.find((i) => i.href === "/chat"),
    items.find((i) => i.href === "/library") || items.find((i) => i.href === "/data"),
  ].filter(Boolean) as typeof NAV;
  const moreActive = more || !tabs.some((t) => itemActive(t.href, path));

  return (
    <div className={cn("flex min-h-full", isChat && "h-dvh overflow-hidden")}>
      <aside
        ref={asideRef}
        id="vd-sidebar"
        aria-label="Главное меню"
        data-collapsed={collapsed ? "1" : "0"}
        onMouseOver={(e) => showTip(e.target)}
        onMouseLeave={() => setTip(null)}
        onFocus={(e) => showTip(e.target)}
        onBlur={() => setTip(null)}
        className="vd-aside sticky top-0 hidden h-screen w-[260px] shrink-0 flex-col bg-navy text-white md:flex"
      >
        <div className="vd-head flex items-start gap-2 pb-4 pl-5 pr-3 pt-6">
          <div className="vd-brand min-w-0 flex-1">
            <div className="stamp truncate text-[11px] text-gold-2">{orgShort}</div>
            <div className="font-serif text-2xl leading-none">Видеал.Док</div>
            <div className="mt-1 truncate text-xs text-white/60">Электронный документооборот</div>
          </div>
          <button
            type="button"
            className="vd-sb-toggle"
            onClick={toggleSidebar}
            aria-controls="vd-sidebar"
            aria-expanded={!collapsed}
            aria-keyshortcuts="Control+Backslash Meta+Backslash"
            aria-label={collapsed ? "Развернуть панель" : "Свернуть панель"}
            title={collapsed ? undefined : "Свернуть панель (Ctrl+\\)"}
            data-tip="Развернуть панель (Ctrl+\\)"
            data-testid="sidebar-toggle"
          >
            <PanelLeftClose size={18} className="vd-when-expanded" aria-hidden />
            <PanelLeftOpen size={18} className="vd-when-collapsed" aria-hidden />
          </button>
        </div>
        <nav className="vd-nav vd-sidenav flex-1 space-y-3 overflow-y-auto px-3" onScroll={() => setTip(null)}>
          {slim ? (
            <>
              <div className="space-y-1">
                {primary.map((item) => (
                  <NavLink
                    key={item.href}
                    href={go(item.href)}
                    label={item.href === "/prod" ? (only ? "План дня" : "Мои задачи") : item.label}
                    icon={item.icon}
                    path={path}
                    badge={item.href === "/chat" ? liveChat : item.href === "/prod" ? prodBadge : item.href === "/support" ? liveSupport : 0}
                  />
                ))}
              </div>
              {extra.length > 0 ? (
                <div>
                  <div className="vd-sec-label stamp px-3 pb-1 text-[10px] text-white/40">Ещё</div>
                  <div className="space-y-1">
                    {extra.map((item) => (
                      <NavLink
                        key={item.href}
                        href={go(item.href)}
                        label={item.label}
                        icon={item.icon}
                        path={path}
                        badge={item.href === "/chat" ? liveChat : item.href === "/support" ? liveSupport : 0}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            SECTIONS.map((sec) => {
              const rows = items.filter((i) => i.section === sec.id);
              if (!rows.length) return null;
              return (
                <div key={sec.id}>
                  <div className="vd-sec-label stamp px-3 pb-1 text-[10px] text-white/40">{sec.label}</div>
                  <div className="space-y-1">
                    {rows.map((item) => (
                      <NavLink
                        key={item.href}
                        href={go(item.href)}
                        label={item.label}
                        icon={item.icon}
                        path={path}
                        badge={item.href === "/chat" ? liveChat : item.href === "/support" ? liveSupport : 0}
                      />
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </nav>
        <div className="vd-foot border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() => setValera(true)}
            data-tip="Валера AI"
            className="vd-nav-item mb-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10"
          >
            <Bot size={16} className="shrink-0" aria-hidden />
            <span className="vd-label">Валера AI</span>
          </button>
          <Link
            href="/notifications"
            data-tip={unread > 0 ? `Уведомления: ${unread}` : "Уведомления"}
            className="vd-nav-item mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-white/10"
          >
            <Bell size={16} className="shrink-0" aria-hidden />
            <span className="vd-label">Уведомления</span>
            {unread > 0 ? (
              <span className="vd-badge ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-bold">{unread}</span>
            ) : null}
          </Link>
          <AccountSwitcher
            currentName={user.fullName}
            currentLogin={user.login}
            roleName={user.roleName}
            photoFileId={user.photoFileId}
            lastName={user.lastName}
            firstName={user.firstName}
          />
        </div>
      </aside>

      <header className="fixed inset-x-0 top-0 z-40 flex items-center gap-3 bg-navy px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white md:hidden">
        <div className="min-w-0 flex-1">
          <div className="stamp text-[10px] text-gold-2">{orgShort}</div>
          <div className="font-serif text-lg leading-none">Видеал.Док</div>
        </div>
        <button type="button" className="rounded-xl px-2 py-2 text-sm font-semibold text-gold-2" onClick={() => setValera(true)}>
          Валера
        </button>
        <Link href="/notifications" className="relative rounded-xl p-2 hover:bg-white/10" aria-label="Уведомления">
          <Bell size={20} />
          {unread > 0 ? (
            <span className="absolute right-1 top-1 min-w-4 rounded-full bg-gold px-1 text-center text-[10px] font-bold leading-4">
              {unread}
            </span>
          ) : null}
        </Link>
      </header>

      <div className={cn("flex min-w-0 flex-1 flex-col pt-[calc(3.5rem+env(safe-area-inset-top))] md:pt-0", isChat && "min-h-0")}>
        {user.login === "lyudmila" ? (
          <div className="bg-gold px-4 py-2 text-center text-sm font-semibold text-white md:px-6">
            Демо-контур Видеал.Док — данные учебные, можно нажимать всё. Боевых документов здесь нет.
          </div>
        ) : null}
        <main
          className={
            isChat
              ? "flex min-h-0 w-full flex-1 flex-col p-0 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0"
              : isBoard
                ? "flex h-[calc(100dvh-3.5rem-4.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full min-w-0 flex-1 flex-col overflow-hidden p-0 md:h-dvh"
                : "vd-main mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 md:px-6 md:py-8 md:pb-8"
          }
        >
          {children}
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-white/10 bg-navy text-white md:hidden pb-[env(safe-area-inset-bottom)]">
        {tabs.map((item) => {
          const active = !more && itemActive(item.href, path);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={go(item.href)}
              onClick={() => setMore(false)}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 py-2 text-[11px]",
                active ? "font-semibold text-white" : "text-white/70",
              )}
            >
              <span className="relative">
                <Icon size={20} />
                {item.href === "/chat" && liveChat > 0 ? (
                  <span className="absolute -right-2 -top-1 min-w-4 rounded-full bg-gold px-1 text-center text-[10px] font-bold leading-4">
                    {liveChat > 99 ? "99+" : liveChat}
                  </span>
                ) : null}
                {item.href === "/prod" && prodBadge > 0 ? (
                  <span className="absolute -right-2 -top-1 min-w-4 rounded-full bg-gold px-1 text-center text-[10px] font-bold leading-4">
                    {prodBadge > 99 ? "99+" : prodBadge}
                  </span>
                ) : null}
              </span>
              {item.href === "/prod" ? (only ? "План дня" : "Задачи") : item.label === "Мне нужно" ? "Мне" : item.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMore((v) => !v)}
          className={cn(
            "flex flex-1 flex-col items-center gap-1 py-2 text-[11px]",
            moreActive ? "font-semibold text-white" : "text-white/70",
          )}
        >
          <Menu size={20} />
          Ещё
        </button>
      </nav>

      {more ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" className="absolute inset-0 bg-navy/50" aria-label="Закрыть" onClick={() => setMore(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl bg-navy pb-[env(safe-area-inset-bottom)] text-white">
            <div className="flex items-center justify-between px-5 pt-4">
              <p className="font-serif text-xl">Ещё</p>
              <button type="button" className="rounded-xl p-2 hover:bg-white/10" onClick={() => setMore(false)} aria-label="Закрыть">
                <X size={20} />
              </button>
            </div>
            <nav className="space-y-3 px-3 py-3">
              {SECTIONS.map((sec) => {
                const rows = items.filter((i) => i.section === sec.id);
                if (!rows.length) return null;
                return (
                  <div key={sec.id}>
                    <div className="stamp px-3 pb-1 text-[10px] text-white/40">{sec.label}</div>
                    <div className="space-y-1">
                      {rows.map((item) => (
                        <NavLink
                          key={item.href}
                          href={go(item.href)}
                          label={item.label}
                          icon={item.icon}
                          path={path}
                          onClick={() => setMore(false)}
                          badge={item.href === "/chat" ? liveChat : item.href === "/support" ? liveSupport : 0}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-3">
              <AccountSwitcher
            currentName={user.fullName}
            currentLogin={user.login}
            roleName={user.roleName}
            photoFileId={user.photoFileId}
            lastName={user.lastName}
            firstName={user.firstName}
          />
            </div>
          </div>
        </div>
      ) : null}
      {collapsed && tip && tip.path === path ? (
        <div className="vd-sb-tip" role="tooltip" aria-hidden="true" data-testid="sidebar-tip" style={{ top: tip.y }}>
          {tip.text}
        </div>
      ) : null}
      <ValeraPanel open={valera} onClose={() => setValera(false)} />
    </div>
  );
}
