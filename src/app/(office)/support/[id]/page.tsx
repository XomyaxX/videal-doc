import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Card, PageHeader, Pill } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { fullName } from "@/lib/names";
import { USER_SAFE_SELECT } from "@/lib/user-public";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES, canManageSupport, supportEnabled } from "@/lib/support";
import { TicketControls } from "./TicketControls";

export const dynamic = "force-dynamic";

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  if (!supportEnabled()) notFound();
  const user = await requireUser();
  const { id } = await params;
  const manage = await canManageSupport(user);
  const t = await prisma.supportTicket.findUnique({
    where: { id },
    include: {
      createdBy: { select: USER_SAFE_SELECT },
      assignee: { select: USER_SAFE_SELECT },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: USER_SAFE_SELECT } } },
    },
  });
  if (!t || (!manage && t.createdById !== user.id)) notFound();
  const staff = manage
    ? await prisma.user.findMany({
        where: { deletedAt: null, status: "active" },
        select: { id: true, lastName: true, firstName: true, middleName: true },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      })
    : [];
  const st = SUPPORT_STATUSES[t.status as keyof typeof SUPPORT_STATUSES] || SUPPORT_STATUSES.open;
  return (
    <div className="max-w-3xl">
      <div className="mb-2 text-sm"><Link href="/support" className="text-muted hover:text-navy">← IT-заявки</Link></div>
      <PageHeader title={t.title} subtitle={`${SUPPORT_CATEGORIES[t.category as keyof typeof SUPPORT_CATEGORIES] || t.category} · приоритет ${(SUPPORT_PRIORITIES[t.priority as keyof typeof SUPPORT_PRIORITIES] || t.priority).toLowerCase()}`} actions={<Pill tone={st.tone}>{st.label}</Pill>} />
      <Card className="mb-4">
        <div className="mb-3 grid gap-1 text-sm text-muted sm:grid-cols-2">
          <div>Автор: <b className="text-navy">{fullName(t.createdBy)}</b></div>
          <div>Исполнитель: <b className="text-navy">{t.assignee ? fullName(t.assignee) : "—"}</b></div>
          <div>Создана: {fmtDateTime(t.createdAt)}</div>
          <div>Обновлена: {fmtDateTime(t.updatedAt)}</div>
          {t.closedAt ? <div>Закрыта: {fmtDateTime(t.closedAt)}</div> : null}
          {t.assetHint ? <div className="sm:col-span-2">Где: <b className="text-navy">{t.assetHint}</b></div> : null}
        </div>
        <div className="whitespace-pre-wrap text-[15px]">{t.body}</div>
      </Card>
      <TicketControls
        ticket={{ id: t.id, status: t.status, category: t.category, priority: t.priority, assigneeId: t.assigneeId || "", title: t.title, body: t.body, assetHint: t.assetHint || "" }}
        manage={manage}
        own={t.createdById === user.id}
        readOnly={Boolean(user.suspension)}
        staff={staff.map((s) => ({ id: s.id, name: fullName(s) }))}
      />
      <div className="mt-6 space-y-3">
        <div className="font-serif text-xl text-navy">Обсуждение</div>
        {t.comments.length === 0 ? <div className="text-sm text-muted">Комментариев пока нет.</div> : null}
        {t.comments.map((c) => (
          <div key={c.id} className={c.system ? "px-2 text-sm italic text-muted" : ""}>
            {c.system ? (
              <div className="whitespace-pre-wrap">{fmtDateTime(c.createdAt)} · {fullName(c.author)}: {c.body}</div>
            ) : (
              <Card>
                <div className="mb-1 text-xs text-muted">{fullName(c.author)} · {fmtDateTime(c.createdAt)}</div>
                <div className="whitespace-pre-wrap text-[15px]">{c.body}</div>
              </Card>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
