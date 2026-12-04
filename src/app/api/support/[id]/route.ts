import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { USER_SAFE_SELECT } from "@/lib/user-public";
import { fullName } from "@/lib/names";
import {
  CLOSED, SUPPORT_STATUSES, actorBlocked, canManageSupport, canTransition, filterRecipients, isCategory, isPriority,
  isStatus, supportEnabled, supportNotify,
} from "@/lib/support";

const NF = () => NextResponse.json({ error: "Не найдено" }, { status: 404 });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!supportEnabled()) return NF();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const manage = await canManageSupport(session.user);
  const t = await prisma.supportTicket.findUnique({
    where: { id },
    include: {
      createdBy: { select: USER_SAFE_SELECT },
      assignee: { select: USER_SAFE_SELECT },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: USER_SAFE_SELECT } } },
    },
  });
  if (!t || (!manage && t.createdById !== session.user.id)) return NF();
  return NextResponse.json({ ticket: t, manage });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!supportEnabled()) return NF();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const user = session.user;
  const { id } = await ctx.params;
  const manage = await canManageSupport(user);
  const t = await prisma.supportTicket.findUnique({ where: { id } });
  if (!t || (!manage && t.createdById !== user.id)) return NF();
  const blocked = actorBlocked(user);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const own = t.createdById === user.id;
  const data: Record<string, unknown> = {};
  const events: string[] = [];

  if (b.title !== undefined || b.body !== undefined || b.assetHint !== undefined) {
    if (!manage && !(own && t.status === "open")) return NextResponse.json({ error: "Редактировать можно только открытую заявку" }, { status: 403 });
    if (b.title !== undefined) {
      const v = String(b.title).trim();
      if (v.length < 3 || v.length > 200) return NextResponse.json({ error: "Заголовок 3–200 символов" }, { status: 400 });
      data.title = v;
    }
    if (b.body !== undefined) {
      const v = String(b.body).trim();
      if (!v || v.length > 10000) return NextResponse.json({ error: "Описание обязательно, до 10 000 символов" }, { status: 400 });
      data.body = v;
    }
    if (b.assetHint !== undefined) data.assetHint = String(b.assetHint || "").trim().slice(0, 500) || null;
  }
  if (b.category !== undefined || b.priority !== undefined || b.assigneeId !== undefined) {
    if (!manage) return NextResponse.json({ error: "Нет права вести очередь" }, { status: 403 });
    if (b.category !== undefined) {
      if (!isCategory(b.category)) return NextResponse.json({ error: "Категория" }, { status: 400 });
      data.category = b.category;
    }
    if (b.priority !== undefined) {
      if (!isPriority(b.priority)) return NextResponse.json({ error: "Приоритет" }, { status: 400 });
      data.priority = b.priority;
    }
  }
  let newAssignee: { id: string; lastName: string; firstName: string; middleName: string } | null = null;
  if (b.assigneeId !== undefined) {
    const aid = b.assigneeId ? String(b.assigneeId) : null;
    if (aid) {
      const a = await prisma.user.findFirst({
        where: { id: aid, deletedAt: null, status: "active" },
        select: { id: true, lastName: true, firstName: true, middleName: true },
      });
      if (!a) return NextResponse.json({ error: "Исполнитель не найден" }, { status: 400 });
      newAssignee = a;
    }
    if ((aid || null) !== t.assigneeId) {
      data.assigneeId = aid;
      events.push(`Исполнитель: ${newAssignee ? fullName(newAssignee) : "—"}`);
    }
  }
  let statusChanged = false;
  if (b.status !== undefined && b.status !== t.status) {
    if (!isStatus(b.status)) return NextResponse.json({ error: "Статус" }, { status: 400 });
    const to = b.status;
    const ownerCancel = own && t.status === "open" && to === "cancelled";
    if (!manage && !ownerCancel) return NextResponse.json({ error: "Нет права менять статус" }, { status: 403 });
    if (!canTransition(t.status, to)) return NextResponse.json({ error: `Переход ${t.status} → ${to} недоступен` }, { status: 400 });
    data.status = to;
    data.closedAt = CLOSED.includes(to) ? new Date() : null;
    statusChanged = true;
    events.push(`Статус: ${SUPPORT_STATUSES[t.status as keyof typeof SUPPORT_STATUSES]?.label || t.status} → ${SUPPORT_STATUSES[to].label}`);
  }
  if (!Object.keys(data).length) return NextResponse.json(t);

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.supportTicket.update({ where: { id }, data });
    if (events.length) {
      await tx.supportTicketComment.create({ data: { ticketId: id, authorId: user.id, body: events.join("\n"), system: true } });
    }
    return u;
  });
  await audit({ userId: user.id, action: "support.update", entity: "SupportTicket", entityId: id, details: events.join("; ") || Object.keys(data).join(",") });

  const link = `/support/${id}`;
  if (statusChanged) {
    const r = await filterRecipients([t.createdById], user.id);
    await supportNotify(r, {
      title: `IT-заявка: ${SUPPORT_STATUSES[updated.status as keyof typeof SUPPORT_STATUSES].label}`,
      body: updated.title,
      link,
      withMail: true,
    });
  }
  if (newAssignee && data.assigneeId) {
    const r = await filterRecipients([newAssignee.id], user.id);
    await supportNotify(r, { title: `Вам назначена IT-заявка: ${updated.title}`, body: user.fullName, link, withMail: true });
  }
  return NextResponse.json(updated);
}
