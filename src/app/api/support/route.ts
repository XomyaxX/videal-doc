import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import {
  SUPPORT_CATEGORIES, actorBlocked, canManageSupport, filterRecipients, isCategory, isPriority, isStatus,
  newTicketRecipients, supportEnabled, defaultAssigneeId, supportNotify,
} from "@/lib/support";

const OFF = () => NextResponse.json({ error: "Не найдено" }, { status: 404 });

export async function GET(req: NextRequest) {
  if (!supportEnabled()) return OFF();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const user = session.user;
  const manage = await canManageSupport(user);
  const sp = req.nextUrl.searchParams;
  const scope = manage && sp.get("scope") === "queue" ? "queue" : "mine";
  const where: Record<string, unknown> = scope === "queue" ? {} : { createdById: user.id };
  const st = sp.get("status");
  if (st && isStatus(st)) where.status = st;
  const cat = sp.get("category");
  if (cat && isCategory(cat)) where.category = cat;
  const pr = sp.get("priority");
  if (pr && isPriority(pr)) where.priority = pr;
  if (scope === "queue" && sp.get("assignee") === "me") where.assigneeId = user.id;
  const rows = await prisma.supportTicket.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    take: 500,
    select: {
      id: true, title: true, category: true, priority: true, status: true, createdAt: true, updatedAt: true, closedAt: true,
      createdById: true, assigneeId: true,
    },
  });
  return NextResponse.json({ scope, manage, tickets: rows });
}

export async function POST(req: NextRequest) {
  if (!supportEnabled()) return OFF();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const user = session.user;
  const blocked = actorBlocked(user);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = String(b.title || "").trim();
  const body = String(b.body || "").trim();
  const assetHint = String(b.assetHint || "").trim().slice(0, 500) || null;
  if (!isCategory(b.category)) return NextResponse.json({ error: "Категория" }, { status: 400 });
  const priority = b.priority === undefined || b.priority === "" ? "normal" : b.priority;
  if (!isPriority(priority)) return NextResponse.json({ error: "Приоритет" }, { status: 400 });
  if (title.length < 3 || title.length > 200) return NextResponse.json({ error: "Заголовок 3–200 символов" }, { status: 400 });
  if (!body || body.length > 10000) return NextResponse.json({ error: "Описание обязательно, до 10 000 символов" }, { status: 400 });
  let assigneeId: string | null = null;
  if (b.assigneeId && (await canManageSupport(user))) {
    const a = await prisma.user.findFirst({ where: { id: String(b.assigneeId), deletedAt: null, status: "active" }, select: { id: true } });
    assigneeId = a?.id || null;
  }
  if (!assigneeId) assigneeId = await defaultAssigneeId();
  const t = await prisma.supportTicket.create({
    data: { createdById: user.id, category: b.category, priority, title, body, assetHint, assigneeId },
  });
  await audit({ userId: user.id, action: "support.create", entity: "SupportTicket", entityId: t.id, details: `${t.category} ${t.title}` });
  const link = `/support/${t.id}`;
  const label = `${SUPPORT_CATEGORIES[t.category as keyof typeof SUPPORT_CATEGORIES]} · ${user.fullName}`;
  const owners = await filterRecipients(await newTicketRecipients(), user.id);
  await supportNotify(owners, { title: `Новая IT-заявка: ${t.title}`, body: label, link, withMail: true, urgent: priority === "high" });
  if (assigneeId) {
    const a = (await filterRecipients([assigneeId], user.id)).filter((id) => !owners.includes(id));
    await supportNotify(a, { title: `Вам назначена IT-заявка: ${t.title}`, body: label, link, withMail: true });
  }
  return NextResponse.json(t, { status: 201 });
}
