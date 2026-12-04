import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { fullName } from "@/lib/names";
import { USER_SAFE_SELECT } from "@/lib/user-public";
import {
  SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES, canManageSupport, isCategory, isPriority, isStatus, supportEnabled,
} from "@/lib/support";
import { NewTicket } from "./NewTicket";

export const dynamic = "force-dynamic";

const PRI_ORDER: Record<string, number> = { high: 0, normal: 1, low: 2 };

export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!supportEnabled()) notFound();
  const user = await requireUser();
  const manage = await canManageSupport(user);
  const sp = await searchParams;
  const tab = manage && sp.tab === "queue" ? "queue" : "mine";
  const where: Record<string, unknown> = tab === "queue" ? {} : { createdById: user.id };
  if (isStatus(sp.status)) where.status = sp.status;
  else if (tab === "queue" && sp.status !== "all") where.status = { in: ["open", "in_progress", "waiting"] };
  if (isCategory(sp.category)) where.category = sp.category;
  if (isPriority(sp.priority)) where.priority = sp.priority;
  if (tab === "queue" && sp.assignee === "me") where.assigneeId = user.id;
  const sort = sp.sort === "created" ? "created" : "priority";
  const rows = await prisma.supportTicket.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { createdBy: { select: USER_SAFE_SELECT }, assignee: { select: USER_SAFE_SELECT }, _count: { select: { comments: true } } },
  });
  if (sort === "priority") rows.sort((a, b) => (PRI_ORDER[a.priority] ?? 9) - (PRI_ORDER[b.priority] ?? 9));
  const q = (k: string, v: string) => {
    const p = new URLSearchParams(Object.entries({ ...sp, [k]: v }).filter(([, x]) => x) as [string, string][]);
    return `/support?${p.toString()}`;
  };
  const chip = (href: string, on: boolean, label: string) => (
    <Link key={href + label} href={href} className={`rounded-full border px-3 py-1 text-sm ${on ? "border-gold bg-gold/15 font-semibold text-navy" : "border-line text-muted"}`}>
      {label}
    </Link>
  );
  return (
    <div>
      <PageHeader
        title="IT-заявки"
        subtitle="ПК, серверы, CRM, сайты, сеть — опишите проблему, IT ответит в треде заявки."
        actions={user.suspension ? null : <NewTicket />}
      />
      {manage ? (
        <div className="mb-4 flex gap-2">
          {chip("/support", tab === "mine", "Мои заявки")}
          {chip("/support?tab=queue", tab === "queue", "Очередь")}
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap gap-2">
        {chip(q("status", ""), !sp.status, tab === "queue" ? "Активные" : "Все")}
        {tab === "queue" ? chip(q("status", "all"), sp.status === "all", "Все") : null}
        {Object.entries(SUPPORT_STATUSES).map(([k, v]) => chip(q("status", k), sp.status === k, v.label))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {chip(q("category", ""), !sp.category, "Все категории")}
        {Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => chip(q("category", k), sp.category === k, v))}
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        {chip(q("priority", ""), !sp.priority, "Любой приоритет")}
        {Object.entries(SUPPORT_PRIORITIES).map(([k, v]) => chip(q("priority", k), sp.priority === k, v))}
        {tab === "queue" ? chip(q("assignee", sp.assignee === "me" ? "" : "me"), sp.assignee === "me", "Мне назначено") : null}
        {chip(q("sort", sort === "priority" ? "created" : ""), false, sort === "priority" ? "Сорт.: приоритет" : "Сорт.: дата")}
      </div>
      {rows.length === 0 ? (
        <Empty title="Заявок нет" text={tab === "queue" ? "Под фильтр ничего не попало." : "Если что-то сломалось — создайте заявку."} />
      ) : (
        <div className="space-y-3">
          {rows.map((t) => {
            const st = SUPPORT_STATUSES[t.status as keyof typeof SUPPORT_STATUSES] || SUPPORT_STATUSES.open;
            return (
              <Link key={t.id} href={`/support/${t.id}`} className="block">
                <Card className="hover:border-gold">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-muted">
                        {SUPPORT_CATEGORIES[t.category as keyof typeof SUPPORT_CATEGORIES] || t.category} ·{" "}
                        {SUPPORT_PRIORITIES[t.priority as keyof typeof SUPPORT_PRIORITIES] || t.priority} · {fmtDateTime(t.createdAt)}
                        {tab === "queue" ? ` · ${fullName(t.createdBy)}` : ""}
                        {t.assignee ? ` · исп. ${fullName(t.assignee)}` : ""}
                        {t._count.comments ? ` · 💬 ${t._count.comments}` : ""}
                      </div>
                      <div className="font-serif text-xl text-navy">{t.title}</div>
                      {t.assetHint ? <div className="text-sm text-muted">{t.assetHint}</div> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      {t.priority === "high" ? <Pill tone="bad">Высокий</Pill> : null}
                      <Pill tone={st.tone}>{st.label}</Pill>
                    </div>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
